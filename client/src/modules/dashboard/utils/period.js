/**
 * Reporting-period presets and conversions for the filter bar.
 * Periods are half-open: [periodStart, periodEnd).
 */
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const PERIOD_PRESETS = Object.freeze([
  { id: "all", label: "All time", range: () => null },
  { id: "today", label: "Today", range: (now) => [startOfDay(now), addDays(now, 1)] },
  { id: "7d", label: "Last 7 days", range: (now) => [addDays(now, -6), addDays(now, 1)] },
  { id: "30d", label: "Last 30 days", range: (now) => [addDays(now, -29), addDays(now, 1)] },
  { id: "90d", label: "Last 90 days", range: (now) => [addDays(now, -89), addDays(now, 1)] },
  {
    id: "month",
    label: "This month",
    range: (now) => [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1)],
  },
  {
    id: "year",
    label: "This year",
    range: (now) => [new Date(now.getFullYear(), 0, 1), new Date(now.getFullYear() + 1, 0, 1)],
  },
]);

/** Filter values for a preset. */
export function presetPeriod(presetId, now = new Date()) {
  const range = PERIOD_PRESETS.find((preset) => preset.id === presetId)?.range(now);
  if (!range) return { periodStart: undefined, periodEnd: undefined };
  return { periodStart: range[0].toISOString(), periodEnd: range[1].toISOString() };
}

/** The preset matching the current filters, or "custom". */
export function matchPreset({ periodStart, periodEnd }, now = new Date()) {
  if (!periodStart && !periodEnd) return "all";
  const match = PERIOD_PRESETS.find((preset) => {
    const period = presetPeriod(preset.id, now);
    return period.periodStart === periodStart && period.periodEnd === periodEnd;
  });
  return match?.id ?? "custom";
}

/** ISO string -> value for <input type="datetime-local"> in LOCAL time. */
export function toLocalInput(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/** <input type="datetime-local"> value (local time) -> ISO string. */
export function fromLocalInput(value) {
  return value ? new Date(value).toISOString() : undefined;
}

const DATE_LABEL = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

/** "Last 30 days", or "1 Nov 2026 – 10 Dec 2026" for a custom period (end is exclusive). */
export function describePeriod(filters, now = new Date()) {
  const preset = matchPreset(filters, now);
  if (preset !== "custom") return PERIOD_PRESETS.find((item) => item.id === preset).label;

  const start = filters.periodStart ? DATE_LABEL.format(new Date(filters.periodStart)) : "the beginning";
  const end = filters.periodEnd ? DATE_LABEL.format(new Date(new Date(filters.periodEnd).getTime() - 1)) : "now";
  return `${start} – ${end}`;
}
