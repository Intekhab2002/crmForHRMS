import { calculateBusinessSeconds } from "./businessTime.service.js";

import {
  isBusinessInstant,
  nextBusinessTransition,
} from "./businessCalendar.service.js";

import { SLA_STATUS } from "./sla.constants.js";

import {
  calendarFromPolicy,
  policyFromSnapshot,
  readHolidaySnapshot,
  runtimeElapsedSeconds,
  segmentConsumedSeconds,
} from "./slaSnapshot.js";

const ACTIVE_STATUSES = Object.freeze([SLA_STATUS.RUNNING, SLA_STATUS.BREACHED]);
const TERMINAL_STATUSES = Object.freeze([
  SLA_STATUS.STOPPED,
  SLA_STATUS.COMPLETED,
]);

/**
 * Due-time metrics derived from total elapsed and target business seconds.
 *
 * dueBusinessSeconds = elapsed - target (signed): negative while time
 * remains, positive once overdue. Null when the runtime has no target.
 */
export function dueMetrics(elapsedSeconds, targetMinutes) {
  const targetSeconds = Math.max(0, Number(targetMinutes ?? 0)) * 60;

  if (!(targetSeconds > 0)) {
    return {
      targetBusinessSeconds: null,
      dueBusinessSeconds: null,
      overdueBusinessSeconds: null,
      remainingBusinessSeconds: null,
    };
  }

  const due = elapsedSeconds - targetSeconds;

  return {
    targetBusinessSeconds: targetSeconds,
    dueBusinessSeconds: due,
    overdueBusinessSeconds: Math.max(0, due),
    remainingBusinessSeconds: Math.max(0, -due),
  };
}

const NO_SEGMENT = Object.freeze({
  currentSegmentElapsedBusinessSeconds: null,
  currentSegmentStartedAt: null,
  currentSegmentDurationValueKey: null,
  currentSegmentTargetMinutes: null,
});

function staticResult(status, elapsedSeconds, targetMinutes, clockState, calculatedAt) {
  const due = dueMetrics(elapsedSeconds, targetMinutes);

  return {
    status,
    elapsedBusinessMinutes: Math.floor(elapsedSeconds / 60),
    remainingBusinessMinutes:
      due.remainingBusinessSeconds == null
        ? null
        : Math.floor(due.remainingBusinessSeconds / 60),
    elapsedBusinessSeconds: elapsedSeconds,
    breachedElapsedBusinessSeconds: due.overdueBusinessSeconds ?? 0,
    ...due,
    ...NO_SEGMENT,
    clockState,
    nextTransitionAt: null,
    calculatedAt,
  };
}

/**
 * Calculates the authoritative live SLA runtime.
 *
 * Closed segments contribute their persisted consumption. The open segment of
 * an active runtime adds live business seconds up to `now`. Paused runtimes
 * never add live time.
 *
 * @param {object|null} runtime
 * @param {Array} segments Segments of the runtime's current run.
 * @param {Date} now
 * @param {object|null} activeBreachEpisode Kept for signature compatibility.
 *   Overdue time is always total elapsed − current target, so it stays
 *   correct across severity/target changes regardless of breach episodes.
 * @param {Array|null} fallbackHolidays Live calendar holidays, used only when
 *   the runtime predates holiday snapshots (same rule as the SLA engine).
 */
export function calculateLiveRuntime(
  runtime,
  segments = [],
  now = new Date(),
  activeBreachEpisode = null,
  fallbackHolidays = null,
) {
  const calculatedAt = now instanceof Date ? now : new Date(now);

  if (Number.isNaN(calculatedAt.getTime())) {
    throw new TypeError("Invalid SLA calculation timestamp.");
  }

  const calculatedAtIso = calculatedAt.toISOString();

  if (!runtime) {
    return staticResult(SLA_STATUS.NOT_TRACKED, 0, null, "INACTIVE", calculatedAtIso);
  }

  // A NOT_TRACKED runtime has no target, so no due-time metrics.
  if (runtime.status === SLA_STATUS.NOT_TRACKED) {
    return staticResult(
      SLA_STATUS.NOT_TRACKED,
      runtimeElapsedSeconds(runtime),
      null,
      "INACTIVE",
      calculatedAtIso,
    );
  }

  // Terminal SLA states must not continue advancing. They use the persisted
  // runtime.elapsed_business_seconds value.
  if (TERMINAL_STATUSES.includes(runtime.status)) {
    return staticResult(
      runtime.status,
      runtimeElapsedSeconds(runtime),
      runtime.target_resolution_minutes,
      "TERMINAL",
      calculatedAtIso,
    );
  }

  const policy = policyFromSnapshot(runtime);

  if (!policy) {
    throw new Error(
      `Invalid SLA runtime ${runtime.id}: missing policy snapshot.`,
    );
  }

  const calendar = calendarFromPolicy(policy);
  const holidays = readHolidaySnapshot(runtime) ?? fallbackHolidays ?? [];

  const openSegments = segments.filter((segment) => !segment.ended_at);

  if (openSegments.length > 1) {
    throw new Error(
      `Invalid SLA runtime ${runtime.id}: multiple open segments exist.`,
    );
  }

  const activeSegment = openSegments[0] ?? null;
  const isActiveStatus = ACTIVE_STATUSES.includes(runtime.status);

  let elapsedBusinessSeconds = 0;
  let currentSegmentElapsedBusinessSeconds = null;

  for (const segment of segments) {
    let segmentSeconds = segmentConsumedSeconds(segment);

    if (!segment.ended_at && isActiveStatus) {
      segmentSeconds += calculateBusinessSeconds({
        startAt: segment.started_at,
        endAt: calculatedAt,
        calendar,
        holidays,
      });
    }

    elapsedBusinessSeconds += segmentSeconds;

    if (segment === activeSegment) {
      currentSegmentElapsedBusinessSeconds = Math.floor(segmentSeconds);
    }
  }

  elapsedBusinessSeconds = Math.max(0, Math.floor(elapsedBusinessSeconds));

  const due = dueMetrics(elapsedBusinessSeconds, runtime.target_resolution_minutes);

  const liveStatus = isActiveStatus
    ? due.dueBusinessSeconds != null && due.dueBusinessSeconds >= 0
      ? SLA_STATUS.BREACHED
      : SLA_STATUS.RUNNING
    : runtime.status;

  const clockAdvancesNow = isActiveStatus && Boolean(activeSegment);

  let clockState = "INACTIVE";

  if (liveStatus === SLA_STATUS.PAUSED) {
    clockState = "PAUSED";
  } else if (clockAdvancesNow) {
    clockState = isBusinessInstant(calculatedAt, calendar, holidays)
      ? "ADVANCING"
      : "WAITING_FOR_BUSINESS_HOURS";
  }

  const nextTransitionAt = clockAdvancesNow
    ? nextBusinessTransition(calculatedAt, calendar, holidays).toISOString()
    : null;

  return {
    status: liveStatus,
    elapsedBusinessMinutes: Math.floor(elapsedBusinessSeconds / 60),
    remainingBusinessMinutes:
      due.remainingBusinessSeconds == null
        ? null
        : Math.floor(due.remainingBusinessSeconds / 60),
    elapsedBusinessSeconds,
    ...due,
    // Retained for API compatibility: equals the overdue time.
    breachedElapsedBusinessSeconds:
      liveStatus === SLA_STATUS.BREACHED ? (due.overdueBusinessSeconds ?? 0) : 0,

    currentSegmentElapsedBusinessSeconds,
    currentSegmentStartedAt: activeSegment?.started_at ?? null,
    currentSegmentDurationValueKey: activeSegment?.duration_value_key ?? null,
    currentSegmentTargetMinutes:
      activeSegment?.target_minutes == null
        ? null
        : Number(activeSegment.target_minutes),

    clockState,
    nextTransitionAt,
    calculatedAt: calculatedAtIso,
  };
}

export default Object.freeze({
  calculateLiveRuntime,
  dueMetrics,
});
