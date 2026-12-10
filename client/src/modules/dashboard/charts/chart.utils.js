import { parseDay } from "../utils/metricFormat";
import { canDrillIntoRow } from "../utils/drillDown";

/**
 * Click handling for charts whose buckets drill into the ticket list.
 * `seriesKey` names the clicked series of a multi-series chart.
 * Returns null when the chart is not interactive.
 */
export function getRowSelection(metric, onSelectRow) {
  if (!onSelectRow || !metric?.drillDown?.bucket) return null;

  const isSelectable = (row, seriesKey = null) => canDrillIntoRow(metric, row, seriesKey);
  return {
    isSelectable,
    select: (row, seriesKey = null) => {
      if (row && isSelectable(row, seriesKey)) onSelectRow(row, seriesKey);
    },
  };
}

export function getChartData(metric) {
  return Array.isArray(metric?.data) ? metric.data : [];
}

/** X-axis field: configured on the metric, else the first common key present. */
export function getXAxisKey(metric, data, candidates = ["label", "period", "date"]) {
  const configured = metric?.metadata?.chart?.xAxisKey;
  if (configured) return configured;
  return candidates.find((key) => data.some((row) => row?.[key] != null)) ?? candidates[0];
}

/**
 * Series to plot: configured on the metric (`metadata.chart.series`), else
 * every numeric field except the axis and identifier fields.
 */
export function getSeries(metric, data, xAxisKey) {
  const configured = metric?.metadata?.chart?.series;
  if (Array.isArray(configured) && configured.length) return configured;

  const excluded = new Set([xAxisKey, "key", "label", "date", "period"]);
  return Object.keys(data[0] ?? {})
    .filter((key) => !excluded.has(key))
    .filter((key) => data.some((row) => typeof row?.[key] === "number" && Number.isFinite(row[key])))
    .map((dataKey) => ({ dataKey, name: dataKey }));
}

const MONTH_FORMAT = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });
const DAY_FORMAT = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** Bucket size of a time series, sent by the server as `metadata.granularity`. */
const DATE_FORMATS = Object.freeze({
  day: (date) => DAY_FORMAT.format(date),
  week: (date) => `Wk of ${DAY_FORMAT.format(date)}`,
  month: (date) => MONTH_FORMAT.format(date),
});

/**
 * Formatter for a time axis: by the metric's granularity ("Sep 1",
 * "Wk of Sep 1", "Sep 2026"); without one, "period" axes are monthly.
 */
export function chartDateFormatter(metric, xAxisKey) {
  const granularity = metric?.metadata?.granularity ?? (xAxisKey === "period" ? "month" : "day");
  const format = DATE_FORMATS[granularity] ?? DATE_FORMATS.day;
  return (value) => {
    if (!value) return "";
    const date = parseDay(value);
    return Number.isNaN(date.getTime()) ? String(value) : format(date);
  };
}

/** Fields that hold a time bucket rather than a category. */
export const TIME_AXIS_KEYS = Object.freeze(["period", "date"]);

/**
 * Rates zoom to the data (an 88-96% trend must not look flat), on clean
 * 5- or 10-point ticks within 0-100%; `extra` values (e.g. a target line)
 * stay in view.
 */
export function percentAxis(data, series, extra = []) {
  const values = [
    ...data.flatMap((row) => series.map((item) => Number(row[item.dataKey]))),
    ...extra,
  ].filter(Number.isFinite);
  if (!values.length) return { domain: [0, 100] };

  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = max - min > 30 ? 10 : 5;
  const low = Math.max(0, Math.floor((min - 1) / step) * step);
  const high = Math.min(100, Math.ceil((max + 1) / step) * step);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);

  return { domain: [low, high], ticks };
}

export const formatCount = (value) =>
  Number.isFinite(Number(value)) ? new Intl.NumberFormat().format(Number(value)) : value;

export function truncateLabel(value, maxLength = 22) {
  const label = String(value ?? "");
  return label.length > maxLength ? `${label.slice(0, maxLength - 1)}…` : label;
}
