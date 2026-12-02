import {
  compileCalendar,
  getBusinessWindow,
  isBusinessDay,
  nextBusinessInstant,
  toDateTime,
  toHolidaySet,
} from "./businessCalendar.service.js";

const MAX_DAYS_SCANNED = 10_000;

export function calculateBusinessSeconds({
  startAt,
  endAt,
  calendar,
  holidays = [],
}) {
  const { timezone } = compileCalendar(calendar);
  const holidaySet = toHolidaySet(holidays);
  const start = toDateTime(startAt, timezone);
  const end = toDateTime(endAt, timezone);

  if (end <= start) {
    return 0;
  }

  let day = start.startOf("day");
  let totalSeconds = 0;

  while (day < end) {
    if (isBusinessDay(day, calendar, holidaySet)) {
      const { start: windowStart, end: windowEnd } = getBusinessWindow(
        day,
        calendar,
      );

      const effectiveStart = start > windowStart ? start : windowStart;
      const effectiveEnd = end < windowEnd ? end : windowEnd;

      if (effectiveEnd > effectiveStart) {
        totalSeconds += effectiveEnd.diff(effectiveStart, "seconds").seconds;
      }
    }

    day = day.plus({ days: 1 }).startOf("day");
  }

  return Math.max(0, Math.floor(totalSeconds));
}

export function calculateBusinessMinutes(options) {
  return Math.floor(calculateBusinessSeconds(options) / 60);
}

export function addBusinessSeconds({
  startAt,
  businessSeconds,
  calendar,
  holidays = [],
}) {
  if (!Number.isSafeInteger(businessSeconds) || businessSeconds < 0) {
    throw new TypeError("businessSeconds must be a non-negative safe integer.");
  }

  const holidaySet = toHolidaySet(holidays);
  let current = nextBusinessInstant(startAt, calendar, holidaySet);
  let remainingSeconds = businessSeconds;

  if (remainingSeconds === 0) {
    return current.toJSDate();
  }

  for (let guard = 0; guard < MAX_DAYS_SCANNED; guard += 1) {
    const { end: businessWindowEnd } = getBusinessWindow(current, calendar);

    const availableSeconds = Math.max(
      0,
      Math.floor(businessWindowEnd.diff(current, "seconds").seconds),
    );

    if (remainingSeconds <= availableSeconds) {
      return current.plus({ seconds: remainingSeconds }).toJSDate();
    }

    remainingSeconds -= availableSeconds;

    current = nextBusinessInstant(
      current.plus({ days: 1 }).startOf("day"),
      calendar,
      holidaySet,
    );
  }

  throw new Error(
    "Unable to calculate business timestamp within the supported calculation window.",
  );
}

export function addBusinessMinutes({
  startAt,
  businessMinutes,
  calendar,
  holidays = [],
}) {
  if (!Number.isInteger(businessMinutes) || businessMinutes < 0) {
    throw new TypeError("businessMinutes must be a non-negative integer.");
  }

  return addBusinessSeconds({
    startAt,
    businessSeconds: businessMinutes * 60,
    calendar,
    holidays,
  });
}

export default Object.freeze({
  calculateBusinessMinutes,
  calculateBusinessSeconds,
  addBusinessMinutes,
  addBusinessSeconds,
});
