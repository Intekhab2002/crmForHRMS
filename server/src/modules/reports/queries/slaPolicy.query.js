import { classifyRun } from "../calculators/slaRunClassification.js";
import { average, median, percentage } from "../utils/statistics.js";

/** Pure aggregation (no database access): compliance per SLA policy. */
export function buildPolicyPerformance(runs) {
  const groups = new Map();

  for (const run of runs) {
    const key = run.sla_policy_id || "UNASSIGNED";
    let group = groups.get(key);

    if (!group) {
      group = {
        policyId: run.sla_policy_id,
        policyCode: run.policy_code || "UNKNOWN",
        policyName: run.policy_name || "Unknown Policy",
        totalRuns: 0,
        eligibleRuns: 0,
        metRuns: 0,
        breachedRuns: 0,
        resolutions: [],
        targets: [],
      };
      groups.set(key, group);
    }

    const { met, breached, eligible, elapsed, target } = classifyRun(run);

    group.totalRuns += 1;
    if (eligible) {
      group.eligibleRuns += 1;
      group.resolutions.push(elapsed);
    }
    if (met) group.metRuns += 1;
    if (breached) group.breachedRuns += 1;
    if (target > 0) group.targets.push(target);
  }

  return [...groups.values()].map((row) => ({
    ...row,
    complianceRate: percentage(row.metRuns, row.eligibleRuns),
    averageResolution: average(row.resolutions),
    medianResolution: median(row.resolutions),
    averageTarget: average(row.targets),
  }));
}

export default Object.freeze({ buildPolicyPerformance });
