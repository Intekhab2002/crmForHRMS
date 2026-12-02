import { classifyRun } from "./slaRunClassification.js";
import { average, maximum, median } from "../utils/statistics.js";

export function calculateMetrics(runs) {
  const resolutions = [];
  const targets = [];

  for (const run of runs) {
    const { eligible, elapsed, target } = classifyRun(run);
    if (!eligible) continue;

    resolutions.push(elapsed);
    if (target > 0) targets.push(target);
  }

  return {
    averageBusinessResolution: average(resolutions),
    medianBusinessResolution: median(resolutions),
    maximumBusinessResolution: maximum(resolutions),
    averageTarget: average(targets),
  };
}

export default Object.freeze({ calculateMetrics });
