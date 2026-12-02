/**
 * Report run processor: claim -> dataset -> render -> store -> persist.
 *
 * Every collaborator is a fake, so database, disk and renderer failures can
 * be simulated precisely. No database or file system is used.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { createReportRunProcessor } from "../../src/modules/reports/services/reportRunProcessor.js";
import AppError from "../../src/helpers/AppError.js";

const RUN = Object.freeze({
  id: "11111111-1111-4111-8111-111111111111",
  report_id: "SLA-RPT-2026-11-000042",
  report_code: "SLA_COMPLIANCE",
  requested_by_user_id: "22222222-2222-4222-8222-222222222222",
  period_start: new Date("2026-11-01T00:00:00.000Z"),
  period_end: new Date("2026-12-01T00:00:00.000Z"),
  // CURRENT_MONTH run queued mid-month: its cut-off is NOT the month end.
  data_cutoff: new Date("2026-11-17T07:36:00.000Z"),
  timezone: "UTC",
  filters: { policyIds: ["p1"], severityKeys: [], statuses: ["BREACHED"] },
  parameters: { period: "CURRENT_MONTH" },
});

const DEFINITION = Object.freeze({
  code: "SLA_COMPLIANCE",
  name: "SLA Compliance & Performance",
  version: "1.1",
  calculationVersion: "SLA-CALC-2.0",
});

function createHarness(overrides = {}) {
  const calls = {
    buildDataset: [],
    written: [],
    removed: [],
    artifacts: [],
    completed: [],
    failed: [],
    transactions: 0,
    logs: [],
  };

  const dataset = { runs: [{}, {}, {}], reconciliation: { status: "PASS" } };

  const handler = {
    definition: DEFINITION,
    async buildDataset(input) {
      calls.buildDataset.push(input);
      return dataset;
    },
    getRecordCount: (data) => data.runs.length,
    getGenerationEligibility: () => ({ canGenerate: true, reason: null, errorCode: null }),
    ...overrides.handler,
  };

  const repository = {
    async claimRun(id) {
      return id === RUN.id ? { ...RUN } : null;
    },
    async findRequesterDisplayName() {
      return "Asha Rao";
    },
    async createArtifact(data, tx) {
      assert.ok(tx, "artifacts must be written inside the completion transaction");
      calls.artifacts.push(data);
      return { id: `artifact-${calls.artifacts.length}`, ...data };
    },
    async completeRun(id, data, tx) {
      assert.ok(tx, "completion must be written inside the transaction");
      calls.completed.push({ id, ...data });
      return { id, status: "COMPLETED" };
    },
    async failRun(id, data) {
      calls.failed.push({ id, ...data });
      return { id, status: "FAILED" };
    },
    ...overrides.repository,
  };

  const storage = {
    async write({ reportId, fileName, buffer }) {
      const storageKey = `${reportId}/${fileName}`;
      calls.written.push({ storageKey, size: buffer.length });
      return { storageKey };
    },
    async remove(storageKey) {
      calls.removed.push(storageKey);
    },
    ...overrides.storage,
  };

  const renderers = {
    PDF: async () => Buffer.from("%PDF-fake"),
    XLSX: async () => Buffer.from("PK-fake-xlsx"),
    ...overrides.renderers,
  };

  // Simulates a transaction: on error the writes made inside it are undone.
  const runInTransaction = async (work) => {
    calls.transactions += 1;
    const artifactsBefore = calls.artifacts.length;
    const completedBefore = calls.completed.length;
    try {
      return await work({ client: "tx" });
    } catch (error) {
      calls.artifacts.length = artifactsBefore;
      calls.completed.length = completedBefore;
      throw error;
    }
  };

  const logger = {
    info: (event, data) => calls.logs.push({ level: "info", event, data }),
    warn: (event, data) => calls.logs.push({ level: "warn", event, data }),
    error: (event, data) => calls.logs.push({ level: "error", event, data }),
  };

  const processor = createReportRunProcessor({
    repository,
    storage,
    resolveHandler: overrides.resolveHandler ?? (() => handler),
    renderers,
    runInTransaction: overrides.runInTransaction ?? runInTransaction,
    logger,
    company: { name: "Test Co" },
    clock: () => new Date("2026-11-17T08:00:00.000Z"),
  });

  return { processor, calls };
}

describe("report run processor - happy path", () => {
  it("stores both artifacts and completes the run in one transaction", async () => {
    const { processor, calls } = createHarness();

    const result = await processor.processRun(RUN.id);

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.artifacts.length, 2);
    assert.equal(calls.transactions, 1);
    assert.deepEqual(
      calls.artifacts.map((artifact) => artifact.artifactType),
      ["PDF", "XLSX"],
    );
    assert.deepEqual(calls.completed, [
      { id: RUN.id, recordCount: 3, generatedByUserId: RUN.requested_by_user_id },
    ]);
    assert.equal(calls.failed.length, 0);
    assert.equal(calls.removed.length, 0);
  });

  it("records the SHA-256, size, file name and MIME type of each artifact", async () => {
    const { processor, calls } = createHarness();
    await processor.processRun(RUN.id);

    const [pdf, xlsx] = calls.artifacts;
    assert.equal(pdf.sha256, crypto.createHash("sha256").update("%PDF-fake").digest("hex"));
    assert.equal(pdf.fileSizeBytes, Buffer.byteLength("%PDF-fake"));
    assert.equal(pdf.fileName, `${RUN.report_id}.pdf`);
    assert.equal(pdf.mimeType, "application/pdf");
    assert.equal(xlsx.fileName, `${RUN.report_id}.xlsx`);
    assert.match(xlsx.mimeType, /spreadsheetml/);
  });

  it("builds the dataset from the STORED window, not a re-resolved CURRENT_MONTH", async () => {
    const { processor, calls } = createHarness();
    await processor.processRun(RUN.id);

    assert.deepEqual(calls.buildDataset, [
      {
        period: "CURRENT_MONTH",
        timezone: "UTC",
        periodStart: "2026-11-01T00:00:00.000Z",
        periodEnd: "2026-12-01T00:00:00.000Z",
        dataCutoff: "2026-11-17T07:36:00.000Z",
        policyIds: ["p1"],
        severityKeys: [],
        statuses: ["BREACHED"],
      },
    ]);
  });

  it("puts document control and requester name on the rendered data", async () => {
    let rendered;
    const { processor } = createHarness({
      renderers: {
        PDF: async (data) => {
          rendered = data;
          return Buffer.from("pdf");
        },
      },
    });

    await processor.processRun(RUN.id);

    assert.equal(rendered.documentControl.reportId, RUN.report_id);
    assert.equal(rendered.documentControl.generatedByName, "Asha Rao");
    assert.equal(rendered.documentControl.generatedAt, "2026-11-17T08:00:00.000Z");
    assert.equal(rendered.documentControl.recordCount, 3);
    assert.equal(rendered.company.name, "Test Co");
  });

  it("prints 'System' when the requester has no visible name", async () => {
    let rendered;
    const { processor } = createHarness({
      repository: { findRequesterDisplayName: async () => null },
      renderers: {
        PDF: async (data) => {
          rendered = data;
          return Buffer.from("pdf");
        },
      },
    });

    await processor.processRun(RUN.id);
    assert.equal(rendered.documentControl.generatedByName, "System");
  });

  it("returns null and does nothing when the run cannot be claimed", async () => {
    const { processor, calls } = createHarness();

    assert.equal(await processor.processRun("33333333-3333-4333-8333-333333333333"), null);
    assert.equal(calls.buildDataset.length, 0);
    assert.equal(calls.failed.length, 0);
  });
});

describe("report run processor - failures", () => {
  it("fails an ineligible report without rendering or storing anything", async () => {
    let rendered = false;
    const { processor, calls } = createHarness({
      handler: {
        getGenerationEligibility: () => ({
          canGenerate: false,
          reason: "Report reconciliation failed. The report cannot be finalized.",
          errorCode: "REPORT_RECONCILIATION_FAILED",
        }),
      },
      renderers: {
        PDF: async () => {
          rendered = true;
          return Buffer.from("x");
        },
      },
    });

    await assert.rejects(processor.processRun(RUN.id), { code: "REPORT_RECONCILIATION_FAILED" });

    assert.equal(rendered, false);
    assert.equal(calls.written.length, 0);
    assert.deepEqual(calls.failed, [
      {
        id: RUN.id,
        errorCode: "REPORT_RECONCILIATION_FAILED",
        errorMessage: "Report reconciliation failed. The report cannot be finalized.",
      },
    ]);
  });

  it("hides internal error details from the persisted message", async () => {
    const { processor, calls } = createHarness({
      handler: {
        buildDataset: async () => {
          throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
        },
      },
    });

    await assert.rejects(processor.processRun(RUN.id), /ECONNREFUSED/);

    assert.equal(calls.failed[0].errorCode, "REPORT_GENERATION_FAILED");
    assert.equal(calls.failed[0].errorMessage, "Unable to generate report artifact.");
  });

  it("removes the first stored file when storing the second one fails", async () => {
    let writes = 0;
    const { processor, calls } = createHarness({
      storage: {
        async write({ reportId, fileName }) {
          writes += 1;
          if (writes === 2) throw new Error("ENOSPC: no space left on device");
          return { storageKey: `${reportId}/${fileName}` };
        },
      },
    });

    await assert.rejects(processor.processRun(RUN.id), /ENOSPC/);

    assert.deepEqual(calls.removed, [`${RUN.report_id}/${RUN.report_id}.pdf`]);
    assert.equal(calls.artifacts.length, 0);
    assert.equal(calls.failed.length, 1);
  });

  it("rolls back artifact rows and removes files when the database write fails", async () => {
    const { processor, calls } = createHarness({
      repository: {
        async completeRun() {
          const error = new Error("terminating connection due to administrator command");
          error.code = "57P01";
          throw error;
        },
      },
    });

    await assert.rejects(processor.processRun(RUN.id), /terminating connection/);

    assert.equal(calls.artifacts.length, 0, "artifact rows must be rolled back");
    assert.deepEqual(calls.removed.sort(), [
      `${RUN.report_id}/${RUN.report_id}.pdf`,
      `${RUN.report_id}/${RUN.report_id}.xlsx`,
    ]);
    assert.equal(calls.failed[0].errorCode, "57P01");
  });

  it("treats a run that left PROCESSING meanwhile as superseded", async () => {
    const { processor, calls } = createHarness({
      repository: { completeRun: async () => null },
    });

    await assert.rejects(processor.processRun(RUN.id), { code: "REPORT_RUN_SUPERSEDED" });

    assert.equal(calls.artifacts.length, 0);
    assert.equal(calls.removed.length, 2);
  });

  it("cleans up after a renderer timeout", async () => {
    const { processor, calls } = createHarness({
      renderers: {
        XLSX: () =>
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("Rendering timed out.")), 5),
          ),
      },
    });

    await assert.rejects(processor.processRun(RUN.id), /timed out/);

    assert.equal(calls.written.length, 0, "nothing is stored until both renders succeed");
    assert.equal(calls.failed.length, 1);
  });

  it("keeps the original error when marking the run FAILED also fails", async () => {
    const { processor, calls } = createHarness({
      handler: {
        buildDataset: async () => {
          throw AppError.badRequest("Too many rows.", { code: "REPORT_ROW_LIMIT_EXCEEDED" });
        },
      },
      repository: {
        async failRun() {
          throw new Error("database is down");
        },
      },
    });

    await assert.rejects(processor.processRun(RUN.id), { code: "REPORT_ROW_LIMIT_EXCEEDED" });

    assert.ok(calls.logs.some((log) => log.event === "report_fail_status_not_saved"));
  });

  it("still fails the run when a stored file cannot be removed", async () => {
    const { processor, calls } = createHarness({
      repository: { completeRun: async () => null },
      storage: {
        async remove() {
          throw new Error("EPERM");
        },
      },
    });

    await assert.rejects(processor.processRun(RUN.id), { code: "REPORT_RUN_SUPERSEDED" });

    assert.equal(calls.failed.length, 1);
    assert.equal(
      calls.logs.filter((log) => log.event === "report_artifact_cleanup_failed").length,
      2,
    );
  });

  it("fails the run when its report code has no handler", async () => {
    const { processor, calls } = createHarness({
      resolveHandler: () => {
        throw AppError.notFound("Report definition 'GONE' was not found.");
      },
    });

    await assert.rejects(processor.processRun(RUN.id), /was not found/);
    assert.equal(calls.failed[0].errorCode, "NOT_FOUND");
  });
});
