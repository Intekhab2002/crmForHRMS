import crypto from "node:crypto";

import AppError from "../../../helpers/AppError.js";
import { ARTIFACT_FORMATS, REPORT_ERROR_CODES } from "../reports.constants.js";
import { restoreReportInput } from "./reportPeriod.js";

const sha256 = (buffer) => crypto.createHash("sha256").update(buffer).digest("hex");

function buildDocumentControl(run, definition, generatedAt, generatedByName, recordCount) {
  return {
    reportId: run.report_id,
    reportType: definition.name,
    reportCode: run.report_code,
    reportVersion: definition.version,
    calculationVersion: definition.calculationVersion,
    periodStart: run.period_start,
    periodEnd: run.period_end,
    dataCutoff: run.data_cutoff,
    generatedAt: generatedAt.toISOString(),
    generatedByUserId: run.requested_by_user_id,
    generatedByName: generatedByName || "System",
    timezone: run.timezone,
    status: "FINAL",
    recordCount,
  };
}

/**
 * Processes one queued report run: claim -> dataset -> render -> store ->
 * persist -> complete. Dependencies are injected so every failure path can be
 * tested without a database or a file system.
 *
 * Guarantees
 * - The dataset uses the run's STORED window, never a re-resolved period.
 * - Artifact rows and the COMPLETED status are written in ONE transaction:
 *   a run is either completed with all its artifacts or has none.
 * - On any failure stored files are removed, the run is marked FAILED, and
 *   a failure while cleaning up never hides the original error or leaves the
 *   run stuck in PROCESSING.
 */
export function createReportRunProcessor({
  repository,
  storage,
  resolveHandler,
  renderers,
  runInTransaction,
  logger,
  company,
  clock = () => new Date(),
}) {
  async function renderArtifacts(reportData) {
    const rendered = [];

    // Sequential on purpose: both renderers hold the whole document in
    // memory, so rendering them one at a time halves the peak footprint.
    for (const format of ARTIFACT_FORMATS) {
      const render = renderers[format.type];
      if (!render) throw new Error(`No renderer registered for ${format.type}.`);
      rendered.push({ ...format, buffer: await render(reportData) });
    }

    return rendered;
  }

  async function storeArtifacts(run, rendered, storedKeys) {
    const stored = [];

    for (const artifact of rendered) {
      const fileName = `${run.report_id}.${artifact.extension}`;
      const { storageKey } = await storage.write({
        reportId: run.report_id,
        fileName,
        buffer: artifact.buffer,
      });

      storedKeys.push(storageKey);
      stored.push({
        artifactType: artifact.type,
        fileName,
        mimeType: artifact.mimeType,
        storageKey,
        fileSizeBytes: artifact.buffer.length,
        sha256: sha256(artifact.buffer),
      });
    }

    return stored;
  }

  async function persistCompletion(run, stored, recordCount) {
    return runInTransaction(async (tx) => {
      const artifacts = [];
      for (const artifact of stored) {
        artifacts.push(
          await repository.createArtifact({ reportRunId: run.id, ...artifact }, tx),
        );
      }

      const completed = await repository.completeRun(
        run.id,
        { recordCount, generatedByUserId: run.requested_by_user_id },
        tx,
      );

      if (!completed) {
        // The run left PROCESSING meanwhile (e.g. failed as stale). Roll back
        // so no artifacts are attached to a run that is not completed.
        throw AppError.conflict("Report run is no longer processing.", {
          code: REPORT_ERROR_CODES.RUN_SUPERSEDED,
        });
      }

      return { completed, artifacts };
    });
  }

  async function discardFiles(run, storedKeys) {
    const results = await Promise.allSettled(storedKeys.map((key) => storage.remove(key)));

    results.forEach((result, index) => {
      if (result.status === "rejected") {
        logger.warn("report_artifact_cleanup_failed", {
          reportRunId: run.id,
          storageKey: storedKeys[index],
          error: result.reason?.message,
        });
      }
    });
  }

  async function markFailed(run, error) {
    const errorCode = error.code || REPORT_ERROR_CODES.GENERATION_FAILED;

    try {
      await repository.failRun(run.id, {
        errorCode: String(errorCode).slice(0, 100),
        errorMessage: error.isOperational
          ? error.message
          : "Unable to generate report artifact.",
      });
    } catch (failError) {
      // The stale-run sweep will fail this run later; never mask the cause.
      logger.error("report_fail_status_not_saved", {
        reportRunId: run.id,
        error: failError.message,
      });
    }

    return errorCode;
  }

  async function processRun(runId) {
    const run = await repository.claimRun(runId);
    if (!run) return null;

    const startedAt = Date.now();
    const storedKeys = [];

    try {
      const handler = resolveHandler(run.report_code);
      const { definition } = handler;

      const input = restoreReportInput(run);
      const [dataset, generatedByName] = await Promise.all([
        handler.buildDataset(input),
        repository.findRequesterDisplayName(run.requested_by_user_id),
      ]);
      const recordCount = handler.getRecordCount(dataset);

      const eligibility = handler.getGenerationEligibility(dataset);
      if (!eligibility.canGenerate) {
        throw AppError.conflict(
          eligibility.reason || "The report cannot be finalized.",
          { code: eligibility.errorCode || REPORT_ERROR_CODES.GENERATION_NOT_ALLOWED },
        );
      }

      const reportData = {
        ...dataset,
        documentControl: buildDocumentControl(
          run,
          definition,
          clock(),
          generatedByName,
          recordCount,
        ),
        company,
      };

      const rendered = await renderArtifacts(reportData);
      const stored = await storeArtifacts(run, rendered, storedKeys);
      const { completed, artifacts } = await persistCompletion(run, stored, recordCount);

      logger.info("report_generated", {
        reportCode: run.report_code,
        reportRunId: run.id,
        reportId: run.report_id,
        recordCount,
        durationMs: Date.now() - startedAt,
        artifactSize: stored.reduce((sum, artifact) => sum + artifact.fileSizeBytes, 0),
      });

      return { ...completed, artifacts };
    } catch (error) {
      await discardFiles(run, storedKeys);
      const errorCode = await markFailed(run, error);

      logger.error("report_failed", {
        reportCode: run.report_code,
        reportRunId: run.id,
        reportId: run.report_id,
        errorCode,
        error: error.message,
        stack: error.stack,
        durationMs: Date.now() - startedAt,
      });

      throw error;
    }
  }

  return Object.freeze({ processRun });
}

export default createReportRunProcessor;
