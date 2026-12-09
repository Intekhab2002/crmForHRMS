import { STATUS } from "../charts/chartColors";

/**
 * KPI status from the thresholds the server sends with each metric
 * (`metadata.thresholds`). No thresholds are defined on the client: a
 * metric without a configured rule is always "neutral".
 */
export function getMetricStatus(metric) {
  const value = Number(metric?.value);
  const rule = metric?.metadata?.thresholds;

  if (metric?.value == null || !Number.isFinite(value) || !rule) {
    return "neutral";
  }

  const { direction, good, warning = good } = rule;

  if (direction === "higher") {
    if (value >= good) return "good";
    if (value >= warning) return "warning";
    return "critical";
  }

  if (value <= good) return "good";
  if (value <= warning) return "warning";
  return "critical";
}

export const STATUS_LABEL = Object.freeze({
  good: "Healthy",
  warning: "Needs attention",
  critical: "Critical",
  neutral: "No status threshold configured",
});

/** `{ mark, text, soft }` colors for a status (see charts/chartColors.js). */
export function getMetricStatusTone(status) {
  return STATUS[status] ?? STATUS.neutral;
}
