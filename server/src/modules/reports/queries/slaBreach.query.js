import { classifyRun } from "../calculators/slaRunClassification.js";
import {
  average,
  maximum,
  median,
  percentage,
  toFiniteNumber,
} from "../utils/statistics.js";
import { isAtOrBefore, requireCutoffTime } from "../utils/runKey.js";

function secondsToMinutes(seconds) {
  return seconds == null ? null : toFiniteNumber(seconds) / 60;
}

/** Episodes that began by the cut-off, with their state as at the cut-off. */
export function normalizeEpisodes(episodes, cutoffTime) {
  const normalized = [];

  for (const episode of episodes) {
    if (!isAtOrBefore(episode.breached_at, cutoffTime)) continue;

    const clearedAtCutoff = isAtOrBefore(episode.cleared_at, cutoffTime);

    normalized.push({
      ...episode,
      isActiveAtCutoff: !clearedAtCutoff,
      elapsedBusinessMinutesAtBreach: secondsToMinutes(
        episode.elapsed_business_seconds_at_breach,
      ),
      elapsedBusinessMinutesAtClearance: clearedAtCutoff
        ? secondsToMinutes(episode.elapsed_business_seconds_at_clear)
        : null,
      clearedAtCutoff: clearedAtCutoff ? episode.cleared_at : null,
    });
  }

  return normalized;
}

/** Pure aggregation (no database access): run- and episode-level breaches. */
export function buildBreachAnalysis(
  runs,
  breachEpisodes = [],
  dataCutoff = new Date().toISOString(),
) {
  const cutoffTime = requireCutoffTime(dataCutoff);

  const rows = [];
  for (const run of runs) {
    if (!classifyRun(run).breached) continue;

    rows.push({
      ...run,
      breachMinutes: Math.max(
        toFiniteNumber(run.elapsed_business_minutes) -
          toFiniteNumber(run.target_resolution_minutes),
        0,
      ),
    });
  }

  const episodes = normalizeEpisodes(breachEpisodes, cutoffTime);
  const breachDurations = rows.map((row) => row.breachMinutes);

  let activeBreachEpisodes = 0;
  const elapsedAtBreach = [];
  const elapsedAtClearance = [];

  for (const episode of episodes) {
    if (episode.isActiveAtCutoff) activeBreachEpisodes += 1;

    if (episode.elapsedBusinessMinutesAtBreach != null) {
      elapsedAtBreach.push(episode.elapsedBusinessMinutesAtBreach);
    }
    if (!episode.isActiveAtCutoff && episode.elapsedBusinessMinutesAtClearance != null) {
      elapsedAtClearance.push(episode.elapsedBusinessMinutesAtClearance);
    }
  }

  return {
    // Run-level contract.
    totalBreaches: rows.length,
    breachRate: percentage(rows.length, runs.length),
    averageBreachDuration: average(breachDurations),
    medianBreachDuration: median(breachDurations),
    maximumBreachDuration: maximum(breachDurations),
    rows,

    // Episode-level contract.
    totalBreachedRuns: rows.length,
    totalBreachEpisodes: episodes.length,
    activeBreachEpisodes,
    clearedBreachEpisodes: episodes.length - activeBreachEpisodes,
    averageElapsedAtBreach: average(elapsedAtBreach),
    averageElapsedAtClearance: average(elapsedAtClearance),
    episodes,
  };
}

export default Object.freeze({ buildBreachAnalysis, normalizeEpisodes });
