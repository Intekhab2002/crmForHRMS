/**
 * Conversions between ISO timestamps and `<input type="datetime-local">`
 * values. A datetime-local value is wall-clock time in the browser's
 * timezone, so it must never be produced with toISOString().slice(0, 16),
 * which yields UTC wall-clock time.
 */

const pad = (value) => String(value).padStart(2, "0");

/** Converts a Date or ISO string into a local "YYYY-MM-DDTHH:mm" value. */
export function toDateTimeLocalValue(value) {
  if (!value) return "";

  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Converts a local "YYYY-MM-DDTHH:mm" value into an ISO string, or null. */
export function fromDateTimeLocalValue(value) {
  if (!value) return null;

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** ISO timestamp of the current minute (seconds dropped). */
export function currentMinuteIso() {
  const now = new Date();
  now.setSeconds(0, 0);
  return now.toISOString();
}
