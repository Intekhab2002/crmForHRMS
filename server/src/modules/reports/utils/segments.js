import { groupBy, isAtOrBefore, runKeyOf, toTime } from "./runKey.js";

/** Segments grouped per SLA run ("ticketId:runNumber"), oldest first. */
export function groupSegmentsByRun(segments) {
  return groupBy(segments, runKeyOf);
}

/**
 * The segment that governed the run at the cut-off: the latest segment that
 * had started by then. Its duration value is the run's effective severity.
 */
export function effectiveSegmentAtCutoff(runSegments = [], cutoffTime) {
  let effective = null;
  let effectiveStart = -Infinity;

  for (const segment of runSegments) {
    if (!isAtOrBefore(segment.started_at, cutoffTime)) continue;

    const start = toTime(segment.started_at);
    // ">=" keeps the later row when two segments start at the same instant,
    // matching the ORDER BY started_at, id of the segment query.
    if (start >= effectiveStart) {
      effective = segment;
      effectiveStart = start;
    }
  }

  return effective;
}

/**
 * Business-facing segment labels ("Segment 1", "Segment 2", ...) numbered
 * within each SLA run, in the order segments are given (the segment query
 * orders them by start time). Reports print these labels; database ids are
 * never printed.
 *
 * @returns {Map<string, string>} segment_id -> label
 */
export function segmentLabelsById(segments = []) {
  const counters = new Map();
  const labels = new Map();

  for (const segment of segments) {
    const key = runKeyOf(segment);
    const number = (counters.get(key) || 0) + 1;

    counters.set(key, number);
    labels.set(String(segment.segment_id), `Segment ${number}`);
  }

  return labels;
}

export function segmentConsumedSeconds(segment) {
  return Number(
    segment.consumed_business_seconds ?? Number(segment.consumed_minutes || 0) * 60,
  );
}

export default Object.freeze({
  groupSegmentsByRun,
  effectiveSegmentAtCutoff,
  segmentLabelsById,
  segmentConsumedSeconds,
});
