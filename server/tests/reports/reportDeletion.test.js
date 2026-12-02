import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { createReportDeletion } from "../../src/modules/reports/services/reportDeletion.js";

const RUN_ID = "11111111-1111-4111-8111-111111111111";

function createHarness({ status = "COMPLETED", run = true, overrides = {} } = {}) {
  const calls = { committed: false, deleted: [], removed: [], removedReports: [], logs: [] };

  const repository = {
    async lockRunForDelete(id, tx) {
      assert.ok(tx, "the run must be locked inside the transaction");
      return run
        ? { id, report_id: "SLA-RPT-2026-11-000007", report_code: "SLA_COMPLIANCE", status }
        : null;
    },
    async deleteRunWithArtifacts(id, tx) {
      assert.ok(tx);
      calls.deleted.push(id);
      return {
        deleted: true,
        storageKeys: ["SLA-RPT-2026-11-000007/SLA-RPT-2026-11-000007.pdf", "SLA-RPT-2026-11-000007/SLA-RPT-2026-11-000007.xlsx"],
      };
    },
    ...overrides.repository,
  };

  const storage = {
    async remove(key) {
      assert.ok(calls.committed, "files are removed only after commit");
      calls.removed.push(key);
    },
    async removeReport(reportId) {
      calls.removedReports.push(reportId);
    },
    ...overrides.storage,
  };

  const runInTransaction = async (work) => {
    const result = await work({ client: "tx" });
    calls.committed = true;
    return result;
  };

  const logger = {
    info: (event, data) => calls.logs.push({ event, data }),
    warn: (event, data) => calls.logs.push({ event, data }),
  };

  return {
    calls,
    deletion: createReportDeletion({ repository, storage, runInTransaction, logger }),
  };
}

describe("report deletion", () => {
  for (const status of ["COMPLETED", "FAILED", "CANCELLED"]) {
    it(`deletes a ${status} report, its records and its files`, async () => {
      const { deletion, calls } = createHarness({ status });

      const result = await deletion.deleteRun(RUN_ID, "user-1");

      assert.deepEqual(result, { id: RUN_ID, reportId: "SLA-RPT-2026-11-000007" });
      assert.deepEqual(calls.deleted, [RUN_ID]);
      assert.equal(calls.removed.length, 2);
      assert.deepEqual(calls.removedReports, ["SLA-RPT-2026-11-000007"]);

      const audit = calls.logs.find((log) => log.event === "report_deleted");
      assert.equal(audit.data.userId, "user-1");
      assert.equal(audit.data.artifactCount, 2);
    });
  }

  for (const status of ["QUEUED", "PROCESSING"]) {
    it(`refuses to delete a ${status} report`, async () => {
      const { deletion, calls } = createHarness({ status });

      await assert.rejects(deletion.deleteRun(RUN_ID, "user-1"), {
        statusCode: 409,
        code: "REPORT_RUN_IN_PROGRESS",
      });
      assert.deepEqual(calls.deleted, []);
      assert.deepEqual(calls.removed, []);
    });
  }

  it("returns 404 for an unknown report", async () => {
    const { deletion, calls } = createHarness({ run: false });

    await assert.rejects(deletion.deleteRun(RUN_ID, "user-1"), { statusCode: 404 });
    assert.deepEqual(calls.removedReports, []);
  });

  it("keeps the files when the database delete fails", async () => {
    const { deletion, calls } = createHarness({
      overrides: {
        repository: {
          async deleteRunWithArtifacts() {
            throw new Error("deadlock detected");
          },
        },
      },
    });

    await assert.rejects(deletion.deleteRun(RUN_ID, "user-1"), /deadlock/);
    assert.deepEqual(calls.removed, []);
    assert.deepEqual(calls.removedReports, []);
  });

  it("still succeeds and logs when a file cannot be removed", async () => {
    const { deletion, calls } = createHarness({
      overrides: {
        storage: {
          async remove() {
            throw new Error("EBUSY");
          },
        },
      },
    });

    const result = await deletion.deleteRun(RUN_ID, "user-1");

    assert.equal(result.id, RUN_ID);
    assert.equal(
      calls.logs.filter((log) => log.event === "report_delete_file_cleanup_failed").length,
      2,
    );
    assert.ok(calls.logs.some((log) => log.event === "report_deleted"));
  });
});
