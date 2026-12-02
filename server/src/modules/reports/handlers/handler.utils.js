import AppError from "../../../helpers/AppError.js";
import reportsConfig from "../reports.config.js";
import { REPORT_ERROR_CODES } from "../reports.constants.js";

/**
 * Rejects oversized reports right after the run list is loaded, before
 * segments and episodes are fetched or anything is rendered. Applies to
 * previews too, which run inside the HTTP request.
 */
export function assertWithinRowLimit(rowCount, limit = reportsConfig.maxGenerationRows) {
  if (rowCount > limit) {
    throw AppError.badRequest(
      `Report contains ${rowCount} rows, exceeding the configured limit of ${limit}. Narrow the period or filters.`,
      { code: REPORT_ERROR_CODES.ROW_LIMIT_EXCEEDED },
    );
  }
}

/** Fields every preview starts with. */
export function previewHeader(definition, input, recordCount) {
  return {
    reportCode: definition.code,
    reportName: definition.name,
    reportVersion: definition.version,
    calculationVersion: definition.calculationVersion,
    reportingPeriod: { start: input.periodStart, end: input.periodEnd },
    dataCutoff: input.dataCutoff,
    timezone: input.timezone,
    recordCount,
  };
}

export const ALWAYS_ELIGIBLE = Object.freeze({
  canGenerate: true,
  reason: null,
  errorCode: null,
});

export function countTickets(rows, keyOf) {
  return new Set(rows.map(keyOf)).size;
}

export default Object.freeze({
  assertWithinRowLimit,
  previewHeader,
  ALWAYS_ELIGIBLE,
  countTickets,
});
