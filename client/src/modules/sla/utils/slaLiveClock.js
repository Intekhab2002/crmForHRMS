/**
 * Pure live-clock maths for a ticket SLA snapshot (no React, no imports, so
 * it can be unit-tested with `node --test`).
 *
 * The server returns a snapshot calculated at `calculated_at`. Between
 * refreshes the browser advances it locally:
 *
 * - Advance is measured from `receivedAt` (the browser time the snapshot
 *   arrived), never from `calculated_at`, so a skewed browser clock cannot
 *   freeze or jump the timer.
 * - The clock only advances while the server says ADVANCING, and never past
 *   `next_transition_at` (end of the current business window).
 * - Due time is always `elapsed − target`: negative while time remains,
 *   positive (overdue) once breached. Crossing zero flips RUNNING to BREACHED
 *   immediately, without waiting for the next poll.
 */

const ACTIVE_STATUSES = new Set(["RUNNING", "BREACHED"]);

const toTime = (value) => {
  if (value == null) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
};

const toNumber = (value) => {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

function targetSecondsOf(sla) {
  if (Object.hasOwn(sla, "target_business_seconds")) {
    return toNumber(sla.target_business_seconds);
  }

  const minutes = toNumber(sla.target_resolution_minutes);
  return minutes != null && minutes > 0 ? minutes * 60 : null;
}

function elapsedSecondsOf(sla) {
  return (
    toNumber(sla.elapsed_business_seconds) ??
    (toNumber(sla.elapsed_business_minutes) ?? 0) * 60
  );
}

/**
 * @param {object|null} sla Snapshot from GET /tickets/:id/sla.
 * @param {{ receivedAt?: number|null, now: number }} clock Browser times (ms).
 */
export function computeLiveSla(sla, { receivedAt = null, now }) {
  if (!sla) return null;

  const calculatedAt = toTime(sla.calculated_at);
  const nextTransitionAt = toTime(sla.next_transition_at);
  const origin = receivedAt ?? calculatedAt;

  const isActive = ACTIVE_STATUSES.has(sla.status);
  const advancing = isActive && sla.clock_state === "ADVANCING";

  // Business seconds the server allows before the clock state changes.
  const windowSeconds =
    calculatedAt != null && nextTransitionAt != null
      ? Math.max(0, Math.floor((nextTransitionAt - calculatedAt) / 1000))
      : null;

  const wallSeconds =
    origin != null ? Math.max(0, Math.floor((now - origin) / 1000)) : 0;

  const advanceSeconds = advancing
    ? Math.min(wallSeconds, windowSeconds ?? 0)
    : 0;

  const elapsedSeconds = elapsedSecondsOf(sla) + advanceSeconds;
  const segmentBase = toNumber(sla.current_segment_elapsed_business_seconds);
  const currentSegmentSeconds =
    segmentBase == null ? null : segmentBase + advanceSeconds;

  const targetSeconds = targetSecondsOf(sla);
  const dueSeconds =
    targetSeconds != null && targetSeconds > 0
      ? elapsedSeconds - targetSeconds
      : null;

  const status =
    isActive && dueSeconds != null
      ? dueSeconds >= 0
        ? "BREACHED"
        : "RUNNING"
      : sla.status;

  // Browser times at which the server state changes and a refresh is due:
  // the next business-window transition and the breach crossing.
  const refreshCandidates = [];

  if (origin != null && isActive && windowSeconds != null) {
    refreshCandidates.push(origin + windowSeconds * 1000);
  }

  if (origin != null && advancing && dueSeconds != null) {
    const secondsToBreachAtOrigin = targetSeconds - elapsedSecondsOf(sla);

    if (secondsToBreachAtOrigin > 0 && secondsToBreachAtOrigin <= (windowSeconds ?? 0)) {
      refreshCandidates.push(origin + secondsToBreachAtOrigin * 1000);
    }
  }

  const upcoming = refreshCandidates.filter((time) => time > now);

  return {
    status,
    clockState: sla.clock_state ?? null,
    advancing,
    ticking: advancing && advanceSeconds < (windowSeconds ?? 0),
    advanceSeconds,
    elapsedSeconds,
    currentSegmentSeconds,
    targetSeconds,
    dueSeconds,
    remainingSeconds: dueSeconds == null ? null : Math.max(0, -dueSeconds),
    overdueSeconds: dueSeconds == null ? null : Math.max(0, dueSeconds),
    nextRefreshAt: upcoming.length ? Math.min(...upcoming) : null,
  };
}

export default computeLiveSla;
