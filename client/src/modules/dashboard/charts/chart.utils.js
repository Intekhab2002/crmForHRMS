import { parseDay } from "../utils/metricFormat";
import { canDrillIntoRow } from "../utils/drillDown";

/**
 * Click handling for charts whose buckets drill into the ticket list.
 * Returns null when the chart is not interactive.
 */
export function getRowSelection(metric, onSelectRow) {
  if (!onSelectRow || !metric?.drillDown?.bucket) return null;

  const isSelectable = (row) => canDrillIntoRow(metric, row);
  return {
    isSelectable,
    select: (row) => {
      if (row && isSelectable(row)) onSelectRow(row);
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

/** "period" axes are monthly ("Sep 2026"); "date" axes are daily ("Sep 1"). */
export function chartDateFormatter(xAxisKey) {
  const format = xAxisKey === "period" ? MONTH_FORMAT : DAY_FORMAT;
  return (value) => {
    if (!value) return "";
    const date = parseDay(value);
    return Number.isNaN(date.getTime()) ? String(value) : format.format(date);
  };
}

export const formatCount = (value) =>
  Number.isFinite(Number(value)) ? new Intl.NumberFormat().format(Number(value)) : value;

export function truncateLabel(value, maxLength = 22) {
  const label = String(value ?? "");
  return label.length > maxLength ? `${label.slice(0, maxLength - 1)}…` : label;
}
