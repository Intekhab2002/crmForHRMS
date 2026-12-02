import { DateTime } from "luxon";

import AppError from "../../../helpers/AppError.js";
import reportsConfig from "../reports.config.js";
import { REPORT_ERROR_CODES, REPORT_PERIOD } from "../reports.constants.js";

/** Tolerated client clock drift when a cut-off of "now" is requested. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

function parseDateTime(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? DateTime.invalid("Invalid JavaScript Date")
      : DateTime.fromJSDate(value, { zone: "utc" });
  }

  if (typeof value === "string" && value.trim() !== "") {
    return DateTime.fromISO(value, { setZone: true });
  }

  return DateTime.invalid("Expected an ISO timestamp string or Date");
}

const toUtcIso = (dateTime) => dateTime.toUTC().toISO();

function toWindow(timezone, start, end, cutoff) {
  return {
    timezone,
    periodStart: toUtcIso(start),
    periodEnd: toUtcIso(end),
    dataCutoff: toUtcIso(cutoff),
  };
}

function resolveCustomWindow(input, timezone, now, maxPeriodDays) {
  if (!input.periodStart || !input.periodEnd) {
    throw AppError.validation(
      "Custom reporting period requires periodStart and periodEnd.",
    );
  }

  const start = parseDateTime(input.periodStart);
  const end = parseDateTime(input.periodEnd);

  if (!start.isValid || !end.isValid || end <= start) {
    throw AppError.validation("Reporting period is invalid.");
  }

  if (start > now) {
    throw AppError.validation("Reporting period cannot start in the future.");
  }

  if (end.diff(start, "days").days > maxPeriodDays) {
    throw AppError.validation(
      `Reporting period cannot be longer than ${maxPeriodDays} days.`,
      [],
      { code: REPORT_ERROR_CODES.PERIOD_TOO_LONG },
    );
  }

  // Data cannot be reported beyond "now": a cut-off in the future would
  // count business time that has not elapsed yet and flag runs as breached
  // early. A period that is still in progress is reported up to now.
  const latestCutoff = DateTime.min(end, now);

  if (!input.dataCutoff) {
    return toWindow(timezone, start, end, latestCutoff);
  }

  const requested = parseDateTime(input.dataCutoff);

  if (!requested.isValid) {
    throw AppError.validation("dataCutoff is invalid.");
  }

  if (requested.toMillis() > now.toMillis() + CLOCK_SKEW_MS) {
    throw AppError.validation("dataCutoff cannot be in the future.");
  }

  const cutoff = DateTime.min(requested, now);

  if (cutoff < latestCutoff) {
    throw AppError.validation("dataCutoff must be on or after periodEnd.");
  }

  return toWindow(timezone, start, end, cutoff);
}

/**
 * Resolves the requested period into a UTC window and a data cut-off.
 *
 * @param {object} input  validated request body
 * @param {object} [options]
 * @param {DateTime} [options.now]  injectable clock (tests)
 */
export function resolveReportingWindow(
  input,
  { now = DateTime.now(), maxPeriodDays = reportsConfig.maxPeriodDays } = {},
) {
  const timezone = input.timezone || reportsConfig.timezone;
  const zonedNow = now.setZone(timezone);

  if (!zonedNow.isValid) {
    throw AppError.validation("Reporting timezone is invalid.");
  }

  if (input.period === REPORT_PERIOD.CURRENT_MONTH) {
    const start = zonedNow.startOf("month");
    const end = start.plus({ months: 1 });
    return toWindow(timezone, start, end, DateTime.min(zonedNow, end));
  }

  if (input.period === REPORT_PERIOD.PREVIOUS_MONTH) {
    const end = zonedNow.startOf("month");
    return toWindow(timezone, end.minus({ months: 1 }), end, end);
  }

  return resolveCustomWindow(input, timezone, zonedNow, maxPeriodDays);
}

function toFilters(source = {}) {
  return {
    policyIds: source.policyIds || [],
    severityKeys: source.severityKeys || [],
    statuses: source.statuses || [],
  };
}

/** Request body -> normalized report input (window resolved now). */
export function normalizeReportInput(input, options) {
  return {
    period: input.period,
    ...resolveReportingWindow(input, options),
    ...toFilters(input),
  };
}

const toIso = (value) =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

/**
 * Persisted report run -> normalized report input.
 *
 * The worker must report exactly the window that was requested and stored.
 * Re-resolving "CURRENT_MONTH" when the queued run is processed would move
 * the cut-off (and, across a month boundary, the whole period), so the
 * artifact would not match the run's recorded metadata.
 */
export function restoreReportInput(run) {
  return {
    period: run.parameters?.period ?? REPORT_PERIOD.CUSTOM,
    timezone: run.timezone,
    periodStart: toIso(run.period_start),
    periodEnd: toIso(run.period_end),
    dataCutoff: toIso(run.data_cutoff),
    ...toFilters(run.filters),
  };
}

export default Object.freeze({
  resolveReportingWindow,
  normalizeReportInput,
  restoreReportInput,
});
