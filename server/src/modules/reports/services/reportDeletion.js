import AppError from "../../../helpers/AppError.js";
import { ACTIVE_REPORT_STATUSES, REPORT_ERROR_CODES } from "../reports.constants.js";

/**
 * Permanently deletes a generated report: its run record, artifact records
 * and stored files.
 *
 * - Database rows are removed in one transaction, with the run row locked so
 *   the worker cannot pick it up meanwhile.
 * - Queued or processing runs are refused: the worker may be writing them.
 * - Files are removed only after the transaction commits, so a rollback never
 *   leaves a report whose files are gone. A file that cannot be removed is
 *   logged; the report is already deleted from the user's point of view.
 */
export function createReportDeletion({ repository, storage, runInTransaction, logger }) {
  async function removeFiles(run, storageKeys) {
    const results = await Promise.allSettled([
      ...storageKeys.map((key) => storage.remove(key)),
      storage.removeReport(run.report_id),
    ]);

    for (const result of results) {
      if (result.status === "rejected") {
        logger.warn("report_delete_file_cleanup_failed", {
          reportRunId: run.id,
          reportId: run.report_id,
          error: result.reason?.message,
        });
      }
    }
  }

  async function deleteRun(runId, userId) {
    const { run, storageKeys } = await runInTransaction(async (tx) => {
      const locked = await repository.lockRunForDelete(runId, tx);

      if (!locked) {
        throw AppError.notFound("Report run not found.");
      }

      if (ACTIVE_REPORT_STATUSES.includes(locked.status)) {
        throw AppError.conflict(
          "This report is still being generated. Delete it once generation has finished.",
          { code: REPORT_ERROR_CODES.RUN_IN_PROGRESS },
        );
      }

      const result = await repository.deleteRunWithArtifacts(runId, tx);
      return { run: locked, storageKeys: result.storageKeys };
    });

    await removeFiles(run, storageKeys);

    logger.info("report_deleted", {
      reportRunId: run.id,
      reportId: run.report_id,
      reportCode: run.report_code,
      status: run.status,
      artifactCount: storageKeys.length,
      userId,
    });

    return { id: run.id, reportId: run.report_id };
  }

  return Object.freeze({ deleteRun });
}

export default createReportDeletion;
