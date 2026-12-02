/** Small numeric helpers shared by every report calculator. */

export function average(values) {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null;
}

export function median(values) {
  if (!values.length) return null;

  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Math.max without spreading (safe for very large arrays). */
export function maximum(values) {
  if (!values.length) return null;

  let result = -Infinity;
  for (const value of values) {
    if (value > result) result = value;
  }
  return result;
}

export function percentage(part, whole) {
  return whole > 0 ? (part / whole) * 100 : null;
}

export function toFiniteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export default Object.freeze({
  average,
  median,
  maximum,
  percentage,
  toFiniteNumber,
});
