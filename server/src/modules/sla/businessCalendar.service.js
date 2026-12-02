import { DateTime } from "luxon";

/**
 * Business calendar primitives.
 *
 * Parsed calendar windows and holiday sets are memoized per input object so
 * that day-by-day loops (calculateBusinessSeconds/addBusinessSeconds) do not
 * re-parse times or rebuild holiday sets on every iteration.
 */

const compiledCalendars = new WeakMap();
const compiledHolidays = new WeakMap();

const MINUTES_PER_DAY = 24 * 60;

/**
 * Converts a Date, Luxon DateTime, ISO string or SQL timestamp string into a
 * DateTime in the requested timezone. This is the single date parser used by
 * every SLA business-time calculation.
 */
export function toDateTime(value, timezone) {
  let result;

  if (DateTime.isDateTime(value)) {
    result = value;
  } else if (value instanceof Date) {
    result = DateTime.fromJSDate(value);
  } else if (typeof value === "string") {
    result = DateTime.fromISO(value, { setZone: true });

    if (!result.isValid) {
      result = DateTime.fromJSDate(new Date(value));
    }
  } else {
    result = DateTime.fromJSDate(new Date(value));
  }

  result = result.setZone(timezone);

  if (!result.isValid) {
    throw new TypeError(`Invalid date/time: ${String(value)}`);
  }

  return result;
}

/**
 * Parses "HH:MM" or "HH:MM:SS" into minutes after midnight. "24:00" is
 * accepted as the end of the day.
 */
export function parseTimeOfDay(value, label) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? ""));

  if (!match) {
    throw new TypeError(`${label} must use HH:MM format.`);
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const total = hours * 60 + minutes;

  if (minutes > 59 || total > MINUTES_PER_DAY) {
    throw new TypeError(`${label} is not a valid time of day.`);
  }

  return total;
}

/**
 * Returns the effective business window, in minutes after midnight.
 *
 * The configured business hours per day limit the window when they are
 * shorter than the start/end span. A missing or invalid value keeps the full
 * configured span.
 */
export function compileCalendar(calendar) {
  const cached = compiledCalendars.get(calendar);

  if (cached) {
    return cached;
  }

  const startMinutes = parseTimeOfDay(
    calendar.workday_start_time,
    "workday_start_time",
  );
  const configuredEndMinutes = parseTimeOfDay(
    calendar.workday_end_time,
    "workday_end_time",
  );

  if (configuredEndMinutes <= startMinutes) {
    throw new TypeError(
      "workday_end_time must be later than workday_start_time.",
    );
  }

  const hoursPerDay = Number(calendar.business_hours_per_day);
  const limitMinutes =
    Number.isFinite(hoursPerDay) && hoursPerDay > 0
      ? Math.round(hoursPerDay * 60)
      : Infinity;

  const compiled = Object.freeze({
    timezone: calendar.timezone,
    startMinutes,
    endMinutes: Math.min(configuredEndMinutes, startMinutes + limitMinutes),
    includeSaturday: Boolean(calendar.include_saturday),
    includeSunday: Boolean(calendar.include_sunday),
  });

  if (calendar && typeof calendar === "object") {
    compiledCalendars.set(calendar, compiled);
  }

  return compiled;
}

/**
 * Normalizes holiday input (Set, string[], or rows with holiday_date /
 * holidayDate) into a Set of YYYY-MM-DD keys.
 */
export function toHolidaySet(holidays = []) {
  if (holidays instanceof Set) {
    return holidays;
  }

  const cached = compiledHolidays.get(holidays);

  if (cached) {
    return cached;
  }

  const set = new Set(
    (holidays ?? [])
      .map((holiday) =>
        typeof holiday === "string"
          ? holiday
          : (holiday?.holiday_date ?? holiday?.holidayDate),
      )
      .filter(Boolean)
      .map((value) => String(value).slice(0, 10)),
  );

  if (Array.isArray(holidays)) {
    compiledHolidays.set(holidays, set);
  }

  return set;
}

function atMinutes(dayStart, minutes) {
  if (minutes >= MINUTES_PER_DAY) {
    return dayStart.plus({ days: 1 }).startOf("day");
  }

  return dayStart.set({
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
    second: 0,
    millisecond: 0,
  });
}

export function isBusinessDay(value, calendar, holidays = []) {
  const { timezone, includeSaturday, includeSunday } =
    compileCalendar(calendar);
  const valueDt = toDateTime(value, timezone);

  if (valueDt.weekday === 6 && !includeSaturday) return false;
  if (valueDt.weekday === 7 && !includeSunday) return false;

  return !toHolidaySet(holidays).has(valueDt.toISODate());
}

export function getBusinessWindow(value, calendar) {
  const { timezone, startMinutes, endMinutes } = compileCalendar(calendar);
  const dayStart = toDateTime(value, timezone).startOf("day");

  return {
    start: atMinutes(dayStart, startMinutes),
    end: atMinutes(dayStart, endMinutes),
  };
}

export function isBusinessInstant(value, calendar, holidays = []) {
  if (!isBusinessDay(value, calendar, holidays)) return false;

  const valueDt = toDateTime(value, compileCalendar(calendar).timezone);
  const { start, end } = getBusinessWindow(valueDt, calendar);

  return valueDt >= start && valueDt < end;
}

export function nextBusinessInstant(value, calendar, holidays = []) {
  let current = toDateTime(value, compileCalendar(calendar).timezone);

  for (let guard = 0; guard < 370; guard += 1) {
    if (isBusinessDay(current, calendar, holidays)) {
      const { start, end } = getBusinessWindow(current, calendar);

      if (current < start) return start;
      if (current < end) return current;
    }

    current = current.plus({ days: 1 }).startOf("day");
  }

  throw new Error("Unable to find next business instant.");
}

export function nextBusinessTransition(value, calendar, holidays = []) {
  const current = toDateTime(value, compileCalendar(calendar).timezone);

  if (!isBusinessDay(current, calendar, holidays)) {
    return nextBusinessInstant(current, calendar, holidays).toJSDate();
  }

  const { start, end } = getBusinessWindow(current, calendar);

  if (current < start) {
    return start.toJSDate();
  }

  if (current < end) {
    return end.toJSDate();
  }

  return nextBusinessInstant(
    current.plus({ seconds: 1 }),
    calendar,
    holidays,
  ).toJSDate();
}

export default Object.freeze({
  toDateTime,
  parseTimeOfDay,
  compileCalendar,
  toHolidaySet,
  isBusinessDay,
  getBusinessWindow,
  isBusinessInstant,
  nextBusinessInstant,
  nextBusinessTransition,
});
