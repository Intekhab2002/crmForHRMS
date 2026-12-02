import { classifyRun } from "./slaRunClassification.js";
import { percentage } from "../utils/statistics.js";

const STATUS_COUNTERS = Object.freeze({
  RUNNING: "runningRuns",
  PAUSED: "pausedRuns",
  STOPPED: "stoppedRuns",
  NOT_TRACKED: "notTrackedRuns",
});

export function calculateCompliance(runs) {
  const totals = {
    metRuns: 0,
    breachedRuns: 0,
    runningRuns: 0,
    pausedRuns: 0,
    stoppedRuns: 0,
    notTrackedRuns: 0,
  };

  for (const run of runs) {
    const counter = STATUS_COUNTERS[run.status];
    if (counter) totals[counter] += 1;

    const { met, breached } = classifyRun(run);
    if (met) totals.metRuns += 1;
    if (breached) totals.breachedRuns += 1;
  }

  const eligibleRuns = totals.metRuns + totals.breachedRuns;

  return {
    totalRuns: runs.length,
    eligibleRuns,
    ...totals,
    complianceRate: percentage(totals.metRuns, eligibleRuns),
  };
}

export default Object.freeze({ calculateCompliance });
