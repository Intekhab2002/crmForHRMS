import { classifyRun } from "../calculators/slaRunClassification.js";
import { percentage } from "../utils/statistics.js";

/** Pure aggregation (no database access): monthly met/breached counts. */
export function buildMonthlyTrend(runs, timezone = "Asia/Kolkata") {
  // One formatter for the whole report instead of one per run.
  const monthFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
  });

  const groups = new Map();

  for (const run of runs) {
    const month = monthFormatter.format(new Date(run.activated_at));
    let row = groups.get(month);

    if (!row) {
      row = { month, met: 0, breached: 0 };
      groups.set(month, row);
    }

    const { met, breached } = classifyRun(run);
    if (met) row.met += 1;
    if (breached) row.breached += 1;
  }

  return [...groups.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((row) => {
      const eligible = row.met + row.breached;
      return { ...row, eligible, compliance: percentage(row.met, eligible) };
    });
}

export default Object.freeze({ buildMonthlyTrend });
