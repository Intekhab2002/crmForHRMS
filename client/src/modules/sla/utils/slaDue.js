import { describeDue, formatClock } from "./slaFormatters";

const TERMINAL_STATUSES = new Set(["COMPLETED", "STOPPED"]);

/**
 * Label/value describing the due time (total elapsed − target) of a live SLA
 * from computeLiveSla(): "Due in" / "Overdue by" while open, and how the run
 * finished once it is completed or stopped.
 */
export function describeSlaDue(live) {
  if (!live || live.dueSeconds == null) {
    return { label: "Due", value: "—", overdue: false };
  }

  if (TERMINAL_STATUSES.has(live.status)) {
    return live.dueSeconds >= 0
      ? { label: "Finished overdue by", value: formatClock(live.dueSeconds), overdue: true }
      : { label: "Finished with", value: `${formatClock(-live.dueSeconds)} to spare`, overdue: false };
  }

  return describeDue(live.dueSeconds);
}

export default describeSlaDue;
