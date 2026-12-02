export function formatDurationMinutes(minutes) {
  if (minutes == null || !Number.isFinite(Number(minutes))) return "Not configured";
  const total = Math.max(0, Math.round(Number(minutes)));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (!hours) return `${mins} min`;
  if (!mins) return `${hours} hr`;
  return `${hours} hr ${mins} min`;
}

/** Formats a number of seconds as an exact HH:MM:SS clock (hours not capped). */
export function formatClock(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds))) return "—";
  const totalSeconds = Math.max(0, Math.floor(Number(seconds)));
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Formats a minutes value as an exact HH:MM:SS clock. */
export function formatRemaining(minutes) {
  if (minutes == null || !Number.isFinite(Number(minutes))) return "—";
  return formatClock(Math.round(Number(minutes) * 60));
}

/**
 * Describes due time (elapsed − target, in seconds): "Due in HH:MM:SS" while
 * time remains, "Overdue by HH:MM:SS" once the target is exceeded.
 */
export function describeDue(dueSeconds) {
  if (dueSeconds == null || !Number.isFinite(Number(dueSeconds))) {
    return { label: "Due", value: "—", overdue: false };
  }

  const overdue = Number(dueSeconds) >= 0;

  return {
    label: overdue ? "Overdue by" : "Due in",
    value: formatClock(Math.abs(Number(dueSeconds))),
    overdue,
  };
}

export function formatDateTime(value, locale = undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
