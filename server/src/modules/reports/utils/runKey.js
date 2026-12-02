/**
 * Helpers for identifying an SLA run (ticket + run number) and for comparing
 * timestamps against the report cut-off.
 */

export function runKey(ticketId, runNumber) {
  return `${ticketId}:${Number(runNumber)}`;
}

export const runKeyOf = (row) => runKey(row.ticket_id, row.run_number);

/** Groups items into a Map of arrays, preserving input order. */
export function groupBy(items, keyOf) {
  const groups = new Map();

  for (const item of items) {
    const key = keyOf(item);
    const list = groups.get(key);

    if (list) list.push(item);
    else groups.set(key, [item]);
  }

  return groups;
}

/** Epoch milliseconds, or NaN when the value is missing or not a date. */
export function toTime(value) {
  if (value == null || value === "") return Number.NaN;
  return new Date(value).getTime();
}

export function isAtOrBefore(value, cutoffTime) {
  const time = toTime(value);
  return Number.isFinite(time) && time <= cutoffTime;
}

export function requireCutoffTime(dataCutoff) {
  const cutoffTime = toTime(dataCutoff);

  if (!Number.isFinite(cutoffTime)) {
    throw new TypeError("Invalid report dataCutoff.");
  }

  return cutoffTime;
}

export default Object.freeze({
  runKey,
  runKeyOf,
  groupBy,
  toTime,
  isAtOrBefore,
  requireCutoffTime,
});
