// Run with: npm run test:sla  (node --test, no browser needed)
import test from "node:test";
import assert from "node:assert/strict";
import { computeLiveSla } from "./slaLiveClock.js";

const R = Date.UTC(2026, 2, 2, 10, 0, 0); // browser time the snapshot arrived
const S = 1000;
const iso = (ms) => new Date(ms).toISOString();

/** A running snapshot calculated at `calc` (server time). */
function running({
  calc = R,
  elapsed = 1800,
  target = 3600,
  segment = 600,
  windowSeconds = 3600,
  status = "RUNNING",
  clockState = "ADVANCING",
} = {}) {
  return {
    status,
    clock_state: clockState,
    calculated_at: iso(calc),
    next_transition_at: windowSeconds == null ? null : iso(calc + windowSeconds * S),
    elapsed_business_seconds: elapsed,
    target_business_seconds: target,
    target_resolution_minutes: target == null ? null : target / 60,
    current_segment_elapsed_business_seconds: segment,
  };
}

test("advances total, segment and due time while advancing", () => {
  const live = computeLiveSla(running(), { receivedAt: R, now: R + 10 * S });

  assert.equal(live.advanceSeconds, 10);
  assert.equal(live.elapsedSeconds, 1810);
  assert.equal(live.currentSegmentSeconds, 610);
  assert.equal(live.dueSeconds, 1810 - 3600);
  assert.equal(live.remainingSeconds, 1790);
  assert.equal(live.overdueSeconds, 0);
  assert.equal(live.status, "RUNNING");
  assert.equal(live.ticking, true);
});

test("a browser clock behind the server does not freeze the timer", () => {
  // Server timestamp is 5 minutes ahead of the browser clock.
  const sla = running({ calc: R + 300 * S });
  const live = computeLiveSla(sla, { receivedAt: R, now: R + 10 * S });

  assert.equal(live.advanceSeconds, 10);
});

test("a browser clock ahead of the server does not jump the timer", () => {
  const sla = running({ calc: R - 600 * S });
  const live = computeLiveSla(sla, { receivedAt: R, now: R });

  assert.equal(live.advanceSeconds, 0);
  assert.equal(live.elapsedSeconds, 1800);
});

test("stops at the end of the business window", () => {
  const sla = running({ windowSeconds: 30 });
  const live = computeLiveSla(sla, { receivedAt: R, now: R + 90 * S });

  assert.equal(live.advanceSeconds, 30);
  assert.equal(live.ticking, false);
  assert.equal(live.elapsedSeconds, 1830);
});

test("crossing the target switches to breached and counts overdue", () => {
  const sla = running({ elapsed: 3595, target: 3600 });
  const live = computeLiveSla(sla, { receivedAt: R, now: R + 8 * S });

  assert.equal(live.status, "BREACHED");
  assert.equal(live.remainingSeconds, 0);
  assert.equal(live.overdueSeconds, 3);
  assert.equal(live.dueSeconds, 3);
});

test("breach is exactly at the target (elapsed == target)", () => {
  const live = computeLiveSla(running({ elapsed: 3600 }), { receivedAt: R, now: R });

  assert.equal(live.status, "BREACHED");
  assert.equal(live.overdueSeconds, 0);
});

test("overdue is elapsed − current target after a severity change", () => {
  // Total 6000s against a 3600s target: overdue 2400s, whatever the episode.
  const sla = running({ status: "BREACHED", elapsed: 6000, target: 3600, segment: 0 });
  const live = computeLiveSla(sla, { receivedAt: R, now: R + 60 * S });

  assert.equal(live.overdueSeconds, 2460);
  assert.equal(live.currentSegmentSeconds, 60);
});

test("raising the target makes a breached snapshot running again", () => {
  const sla = running({ status: "BREACHED", elapsed: 4500, target: 7200 });
  const live = computeLiveSla(sla, { receivedAt: R, now: R });

  assert.equal(live.status, "RUNNING");
  assert.equal(live.remainingSeconds, 2700);
});

test("paused SLA does not advance", () => {
  const sla = running({ status: "PAUSED", clockState: "PAUSED", windowSeconds: null, segment: null });
  const live = computeLiveSla(sla, { receivedAt: R, now: R + 3600 * S });

  assert.equal(live.advanceSeconds, 0);
  assert.equal(live.status, "PAUSED");
  assert.equal(live.elapsedSeconds, 1800);
  assert.equal(live.currentSegmentSeconds, null);
  assert.equal(live.nextRefreshAt, null);
});

test("waiting for business hours does not advance and refreshes when the window opens", () => {
  const sla = running({ clockState: "WAITING_FOR_BUSINESS_HOURS", windowSeconds: 7200 });
  const live = computeLiveSla(sla, { receivedAt: R, now: R + 100 * S });

  assert.equal(live.advanceSeconds, 0);
  assert.equal(live.ticking, false);
  assert.equal(live.nextRefreshAt, R + 7200 * S);
});

test("schedules a refresh at the predicted breach crossing", () => {
  const sla = running({ elapsed: 3480, target: 3600, windowSeconds: 3600 });
  const live = computeLiveSla(sla, { receivedAt: R, now: R });

  assert.equal(live.nextRefreshAt, R + 120 * S);
});

test("completed runs are frozen and keep their final due time", () => {
  const sla = {
    ...running({ elapsed: 4200 }),
    status: "COMPLETED",
    clock_state: "TERMINAL",
    next_transition_at: null,
    current_segment_elapsed_business_seconds: null,
  };
  const live = computeLiveSla(sla, { receivedAt: R, now: R + 3600 * S });

  assert.equal(live.elapsedSeconds, 4200);
  assert.equal(live.dueSeconds, 600);
  assert.equal(live.status, "COMPLETED");
  assert.equal(live.ticking, false);
});

test("not tracked has no due time", () => {
  const sla = {
    status: "NOT_TRACKED",
    clock_state: "INACTIVE",
    elapsed_business_seconds: 1200,
    target_business_seconds: null,
  };
  const live = computeLiveSla(sla, { receivedAt: R, now: R + 60 * S });

  assert.equal(live.dueSeconds, null);
  assert.equal(live.elapsedSeconds, 1200);
});

test("older API responses without the new fields still work", () => {
  const sla = {
    status: "RUNNING",
    clock_state: "ADVANCING",
    calculated_at: iso(R),
    next_transition_at: iso(R + 3600 * S),
    elapsed_business_minutes: 30,
    target_resolution_minutes: 60,
  };
  const live = computeLiveSla(sla, { now: R + 60 * S });

  assert.equal(live.elapsedSeconds, 1860);
  assert.equal(live.remainingSeconds, 1740);
  assert.equal(live.currentSegmentSeconds, null);
});
