import { classifyRun } from "../calculators/slaRunClassification.js";
import { average, percentage } from "../utils/statistics.js";
import { groupBy, isAtOrBefore, requireCutoffTime, runKeyOf } from "../utils/runKey.js";
import {
  effectiveSegmentAtCutoff,
  groupSegmentsByRun,
  segmentConsumedSeconds,
} from "../utils/segments.js";

const UNKNOWN_SEVERITY = "UNKNOWN";

function createGroup(severity) {
  return {
    severity,
    runs: 0,
    met: 0,
    breached: 0,
    breachEpisodes: 0,
    activeBreachEpisodes: 0,
    clearedBreachEpisodes: 0,
    targets: [],
    consumed: [],
  };
}

/**
 * Pure aggregation (no database access): SLA performance per severity.
 *
 * Run-level figures (runs, met, breached, compliance) attribute each run to
 * its effective severity at the cut-off and use the same met/breached rule as
 * the headline compliance, so the severity table adds up to the summary.
 *
 * Episode-level figures attribute each breach episode to the severity of the
 * segment that was running when it breached.
 */
export function buildSeverityPerformance({
  runs,
  segments,
  breachEpisodes = [],
  dataCutoff,
}) {
  if (!runs.length) return [];

  const cutoffTime = requireCutoffTime(dataCutoff);
  const segmentsByRun = groupSegmentsByRun(segments);
  const episodesBySegment = groupBy(
    breachEpisodes.filter(
      (episode) => episode.segment_id && isAtOrBefore(episode.breached_at, cutoffTime),
    ),
    (episode) => String(episode.segment_id),
  );

  const groups = new Map();
  const groupFor = (severity) => {
    let group = groups.get(severity);
    if (!group) {
      group = createGroup(severity);
      groups.set(severity, group);
    }
    return group;
  };

  for (const run of runs) {
    const runSegments = segmentsByRun.get(runKeyOf(run)) || [];
    const effectiveSegment = effectiveSegmentAtCutoff(runSegments, cutoffTime);

    // Runs without execution evidence have no severity to report under.
    if (!effectiveSegment) continue;

    const runGroup = groupFor(effectiveSegment.duration_value_key || UNKNOWN_SEVERITY);
    runGroup.runs += 1;

    const target = Number(effectiveSegment.target_minutes);
    if (Number.isFinite(target) && target > 0) runGroup.targets.push(target);

    const consumedSeconds = segmentConsumedSeconds(effectiveSegment);
    if (Number.isFinite(consumedSeconds)) runGroup.consumed.push(consumedSeconds / 60);

    const { met, breached } = classifyRun(run);
    if (breached) runGroup.breached += 1;
    else if (met) runGroup.met += 1;

    for (const segment of runSegments) {
      if (!isAtOrBefore(segment.started_at, cutoffTime)) continue;

      const segmentEpisodes = episodesBySegment.get(String(segment.segment_id));
      if (!segmentEpisodes) continue;

      const episodeGroup = groupFor(segment.duration_value_key || UNKNOWN_SEVERITY);

      for (const episode of segmentEpisodes) {
        episodeGroup.breachEpisodes += 1;

        if (isAtOrBefore(episode.cleared_at, cutoffTime)) {
          episodeGroup.clearedBreachEpisodes += 1;
        } else {
          episodeGroup.activeBreachEpisodes += 1;
        }
      }
    }
  }

  return [...groups.values()].map((group) => ({
    severity: group.severity,
    runs: group.runs,
    met: group.met,
    breached: group.breached,
    metRuns: group.met,
    breachedRuns: group.breached,
    compliance: percentage(group.met, group.met + group.breached),
    averageTarget: average(group.targets),
    averageConsumed: average(group.consumed),
    breachEpisodes: group.breachEpisodes,
    activeBreachEpisodes: group.activeBreachEpisodes,
    clearedBreachEpisodes: group.clearedBreachEpisodes,
  }));
}

export default Object.freeze({ buildSeverityPerformance });
