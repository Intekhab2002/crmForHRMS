import path from "node:path";

const parsePositiveInt = (value, fallback) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * Report module configuration. Report definitions live in ./definitions;
 * this file only holds environment-driven settings.
 */
export const reportsConfig = Object.freeze({
  timezone: process.env.REPORT_DEFAULT_TIMEZONE || "Asia/Kolkata",
  storageRoot: path.resolve(
    process.env.REPORT_STORAGE_PATH ||
      path.join(process.cwd(), "storage", "reports"),
  ),
  workerPollMs: parsePositiveInt(process.env.REPORT_WORKER_POLL_MS, 2000),
  /** A PROCESSING run older than this is treated as abandoned by a crashed worker. */
  processingTimeoutMs: parsePositiveInt(
    process.env.REPORT_PROCESSING_TIMEOUT_MS,
    30 * 60 * 1000,
  ),
  historyDefaultLimit: parsePositiveInt(
    process.env.REPORT_HISTORY_DEFAULT_LIMIT,
    20,
  ),
  historyMaxLimit: parsePositiveInt(process.env.REPORT_HISTORY_MAX_LIMIT, 100),
  /** Applies to previews as well as generation, before any heavy work. */
  maxGenerationRows: parsePositiveInt(
    process.env.REPORT_MAX_GENERATION_ROWS,
    250000,
  ),
  /** Longest custom reporting period, in days. */
  maxPeriodDays: parsePositiveInt(process.env.REPORT_MAX_PERIOD_DAYS, 366),
  /** Rows per PDF appendix table; the Excel workbook always has every row. */
  pdfAppendixRowLimit: parsePositiveInt(
    process.env.REPORT_PDF_APPENDIX_ROW_LIMIT,
    5000,
  ),
  company: Object.freeze({
    name: process.env.REPORT_COMPANY_NAME || "CRM for HRMS",
    address: process.env.REPORT_COMPANY_ADDRESS || "",
    contact: process.env.REPORT_COMPANY_CONTACT || "",
    classification:
      process.env.REPORT_CLASSIFICATION || "Confidential — Internal Use",
    footer: process.env.REPORT_FOOTER || "CRM for HRMS",
  }),
});

export default reportsConfig;
