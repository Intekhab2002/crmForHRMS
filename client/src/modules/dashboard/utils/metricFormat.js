import {
  formatMetricNumber,
  formatMetricPercentage,
} from "../../../utils/metricFormatters.js";

/** Business minutes as "45m" or "34h 37m". */
export function formatDuration(minutes) {
  if (minutes === null || minutes === undefined || minutes === "") return "—";
  const total = Math.round(Number(minutes));
  if (!Number.isFinite(total)) return "—";
  if (total < 60) return `${total}m`;

  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${formatMetricNumber(hours)}h ${rest}m` : `${formatMetricNumber(hours)}h`;
}

/**
 * Parse "YYYY-MM-DD" as a LOCAL date (not UTC midnight), so the calendar
 * day never shifts with the viewer's timezone.
 */
export function parseDay(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day);
  }
  return new Date(value);
}

/** Format any metric value by its unit. */
export function formatValue(value, unit) {
  if (value === null || value === undefined || value === "") return "—";

  switch (unit) {
    case "percent":
      return formatMetricPercentage(value);
    case "minutes":
      return formatDuration(value);
    case "datetime": {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
    }
    case "count":
    case "score":
      return formatMetricNumber(value);
    default:
      return typeof value === "number" ? formatMetricNumber(value) : String(value);
  }
}

/** "avgResolutionMinutes" / "status_name" -> "Avg Resolution Minutes" / "Status Name". */
export function humanize(field) {
  return String(field)
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
