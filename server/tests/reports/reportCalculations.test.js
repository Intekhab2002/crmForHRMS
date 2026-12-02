/**
 * Pure report calculations: run classification, cross-section consistency,
 * severity filtering, reconciliation and ticket details. No database.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { classifyRun } from "../../src/modules/reports/calculators/slaRunClassification.js";
import { reconcile } from "../../src/modules/reports/calculators/reconciliation.calculator.js";
import {
  applySeverityFilter,
  assembleComplianceDataset,
} from "../../src/modules/reports/handlers/slaCompliance.handler.js";
import { buildSlaTicketDetails } from "../../src/modules/reports/queries/slaTicketDetails.query.js";
import { assertWithinRowLimit } from "../../src/modules/reports/handlers/handler.utils.js";
import { average, maximum, median } from "../../src/modules/reports/utils/statistics.js";

const CUTOFF = "2026-11-17T12:00:00.000Z";
const SNAPSHOT = {
  policy: { calendarId: "cal", timezone: "UTC", workdayStartTime: "00:00", workdayEndTime: "24:00", holidays: [] },
};

let sequence = 0;
function run(overrides = {}) {
  sequence += 1;
  return {
    ticket_id: `ticket-${sequence}`,
    ticket_number: `TCK-${sequence}`,
    run_number: 1,
    sla_policy_id: "policy-1",
    policy_code: "P1",
    policy_name: "Policy 1",
    status: "COMPLETED",
    activated_at: "2026-11-02T09:00:00.000Z",
    target_resolution_minutes: 60,
    elapsed_business_minutes: 30,
    policy_snapshot: SNAPSHOT,
    ...overrides,
  };
}

function segment(forRun, overrides = {}) {
  return {
    segment_id: `${forRun.ticket_id}-seg-${overrides.started_at ?? "a"}`,
    ticket_sla_id: `sla-${forRun.ticket_id}`,
    ticket_id: forRun.ticket_id,
    run_number: forRun.run_number,
    started_at: "2026-11-02T09:00:00.000Z",
    ended_at: "2026-11-02T10:00:00.000Z",
    duration_value_key: "high",
    target_minutes: 60,
    consumed_minutes: 30,
    consumed_business_seconds: 1800,
    status: "COMPLETED",
    ...overrides,
  };
}

describe("classifyRun", () => {
  const cases = [
    ["completed within target", { status: "COMPLETED", elapsed_business_minutes: 60 }, "met"],
    ["stopped within target", { status: "STOPPED", elapsed_business_minutes: 10 }, "met"],
    ["completed over target", { status: "COMPLETED", elapsed_business_minutes: 61 }, "breached"],
    ["marked breached", { status: "BREACHED", elapsed_business_minutes: 5 }, "breached"],
    ["running over target", { status: "RUNNING", elapsed_business_minutes: 90 }, "breached"],
    ["running within target", { status: "RUNNING", elapsed_business_minutes: 30 }, "neither"],
    ["paused", { status: "PAUSED" }, "neither"],
    ["not tracked", { status: "NOT_TRACKED", target_resolution_minutes: null }, "neither"],
    ["completed without target", { status: "COMPLETED", target_resolution_minutes: null }, "neither"],
    ["null elapsed", { status: "COMPLETED", elapsed_business_minutes: null }, "met"],
    ["non-numeric target", { status: "COMPLETED", target_resolution_minutes: "abc" }, "neither"],
  ];

  for (const [name, overrides, expected] of cases) {
    it(name, () => {
      const result = classifyRun(run(overrides));
      const actual = result.breached ? "breached" : result.met ? "met" : "neither";
      assert.equal(actual, expected);
      assert.equal(result.eligible, expected !== "neither");
    });
  }
});

describe("compliance dataset consistency", () => {
  function dataset() {
    const met = run({ status: "COMPLETED", elapsed_business_minutes: 40 });
    const breached = run({ status: "BREACHED", elapsed_business_minutes: 75 });
    // Breached and later cleared (target raised), then completed in time:
    // an episode exists but the run itself met its final target.
    const cleared = run({ status: "COMPLETED", elapsed_business_minutes: 50, target_resolution_minutes: 120 });
    const running = run({ status: "RUNNING", elapsed_business_minutes: 10 });

    const runs = [met, breached, cleared, running];
    const segments = [
      segment(met),
      segment(breached, { duration_value_key: "critical" }),
      segment(cleared, { segment_id: "cleared-seg", duration_value_key: "high" }),
      segment(running, { ended_at: null, duration_value_key: "low" }),
    ];
    const breachEpisodes = [
      {
        id: "e1",
        ticket_sla_id: `sla-${breached.ticket_id}`,
        ticket_id: breached.ticket_id,
        run_number: 1,
        segment_id: segments[1].segment_id,
        breached_at: "2026-11-02T10:00:00.000Z",
        elapsed_business_seconds_at_breach: 3600,
        cleared_at: null,
      },
      {
        id: "e2",
        ticket_sla_id: `sla-${cleared.ticket_id}`,
        ticket_id: cleared.ticket_id,
        run_number: 1,
        segment_id: "cleared-seg",
        breached_at: "2026-11-02T10:00:00.000Z",
        elapsed_business_seconds_at_breach: 3600,
        cleared_at: "2026-11-02T10:30:00.000Z",
        elapsed_business_seconds_at_clear: 3700,
      },
    ];

    return assembleComplianceDataset(
      { runs, segments, breachEpisodes },
      { dataCutoff: CUTOFF, timezone: "UTC" },
    );
  }

  it("severity, policy and trend totals add up to the headline compliance", () => {
    const data = dataset();
    const { metRuns, breachedRuns } = data.compliance;

    const sum = (rows, met, breached) =>
      rows.reduce(
        (acc, row) => ({ met: acc.met + row[met], breached: acc.breached + row[breached] }),
        { met: 0, breached: 0 },
      );

    assert.deepEqual(sum(data.severityPerformance, "met", "breached"), { met: metRuns, breached: breachedRuns });
    assert.deepEqual(sum(data.policyPerformance, "metRuns", "breachedRuns"), { met: metRuns, breached: breachedRuns });
    assert.deepEqual(sum(data.trend, "met", "breached"), { met: metRuns, breached: breachedRuns });
    assert.equal(data.breachAnalysis.totalBreachedRuns, breachedRuns);
  });

  it("still attributes every breach episode to its segment's severity", () => {
    const data = dataset();
    const bySeverity = Object.fromEntries(
      data.severityPerformance.map((row) => [row.severity, row]),
    );

    assert.equal(bySeverity.critical.breachEpisodes, 1);
    assert.equal(bySeverity.critical.activeBreachEpisodes, 1);
    assert.equal(bySeverity.high.breachEpisodes, 1);
    assert.equal(bySeverity.high.clearedBreachEpisodes, 1);
  });

  it("passes reconciliation for a consistent dataset", () => {
    const data = dataset();
    assert.equal(data.reconciliation.status, "PASS");
    assert.equal(data.scope.ticketCount, 4);
  });

  it("handles an empty scope", () => {
    const data = assembleComplianceDataset(
      { runs: [], segments: [], breachEpisodes: [] },
      { dataCutoff: CUTOFF, timezone: "UTC" },
    );

    assert.equal(data.compliance.complianceRate, null);
    assert.deepEqual(data.severityPerformance, []);
    assert.equal(data.metrics.maximumBusinessResolution, null);
    assert.equal(data.reconciliation.status, "PASS");
  });

  it("rejects an invalid cut-off instead of silently dropping data", () => {
    assert.throws(
      () =>
        assembleComplianceDataset(
          { runs: [run()], segments: [], breachEpisodes: [] },
          { dataCutoff: "not-a-date", timezone: "UTC" },
        ),
      /Invalid report dataCutoff/,
    );
  });
});

describe("severity filter", () => {
  it("uses the severity in effect at the cut-off", () => {
    const changed = run();
    const constant = run();
    const segments = [
      segment(changed, { started_at: "2026-11-02T09:00:00.000Z", duration_value_key: "low" }),
      segment(changed, { started_at: "2026-11-03T09:00:00.000Z", duration_value_key: "high" }),
      // Started after the cut-off: must not count.
      segment(changed, { started_at: "2026-11-20T09:00:00.000Z", duration_value_key: "low" }),
      segment(constant, { duration_value_key: "low" }),
    ];

    const result = applySeverityFilter([changed, constant], segments, {
      severityKeys: ["high"],
      dataCutoff: CUTOFF,
    });

    assert.deepEqual(result.runs, [changed]);
    assert.equal(result.segments.every((row) => row.ticket_id === changed.ticket_id), true);
  });

  it("returns the input unchanged when no severity is requested", () => {
    const runs = [run()];
    const segments = [segment(runs[0])];
    const result = applySeverityFilter(runs, segments, { severityKeys: [], dataCutoff: CUTOFF });

    assert.equal(result.runs, runs);
    assert.equal(result.segments, segments);
  });

  it("drops runs that have no segment at all", () => {
    const result = applySeverityFilter([run()], [], { severityKeys: ["high"], dataCutoff: CUTOFF });
    assert.deepEqual(result.runs, []);
  });
});

describe("reconciliation", () => {
  it("fails when a breach episode belongs to a run outside the scope", () => {
    const scoped = run();
    const result = reconcile({
      runs: [scoped],
      compliance: { eligibleRuns: 1, metRuns: 1, breachedRuns: 0 },
      breachEpisodes: [{ ticket_id: "someone-else", run_number: 1 }],
    });

    const check = result.checks.find((row) => row.code === "BREACH_EPISODE_SCOPE");
    assert.equal(check.actual, 1);
    assert.equal(result.status, "FAIL");
  });

  it("fails on negative consumption and on terminal runs without a target", () => {
    const result = reconcile({
      runs: [run({ status: "COMPLETED", target_resolution_minutes: 0 })],
      compliance: { eligibleRuns: 0, metRuns: 0, breachedRuns: 0 },
      segments: [{ consumed_business_seconds: -1 }],
    });

    const failed = result.checks.filter((check) => !check.pass).map((check) => check.code);
    assert.deepEqual(failed.sort(), ["NON_NEGATIVE_CONSUMED", "VALID_TARGETS"]);
  });

  it("scales linearly with the number of runs and episodes", () => {
    const runs = Array.from({ length: 50_000 }, (_, index) => ({
      ticket_id: `t-${index}`,
      run_number: 1,
      status: "RUNNING",
      target_resolution_minutes: 60,
    }));
    const breachEpisodes = runs.map((row) => ({ ticket_id: row.ticket_id, run_number: 1 }));

    const started = process.hrtime.bigint();
    const result = reconcile({
      runs,
      compliance: { eligibleRuns: 0, metRuns: 0, breachedRuns: 0 },
      breachEpisodes,
    });
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;

    assert.equal(result.status, "PASS");
    // The previous runs.some() scan was O(runs x episodes): minutes here.
    assert.ok(elapsedMs < 2000, `reconcile took ${elapsedMs.toFixed(0)} ms`);
  });
});

describe("ticket details", () => {
  it("maps runs and episodes as at the cut-off without exposing ticket ids", () => {
    const breached = run({
      status: "BREACHED",
      breached_at: "2026-11-02T10:00:00.000Z",
      breached_elapsed_business_minutes: 75,
      breached_target_resolution_minutes: 60,
      ticket_created_at: "2026-11-02T08:00:00.000Z",
      ticket_updated_at: "2026-11-03T08:00:00.000Z",
    });

    const [row] = buildSlaTicketDetails(
      [breached],
      [
        {
          id: "e1",
          ticket_id: breached.ticket_id,
          run_number: 1,
          episode_number: 1,
          breached_at: "2026-11-02T10:00:00.000Z",
          target_resolution_minutes: 60,
          elapsed_business_seconds_at_breach: 3600,
          cleared_at: "2026-11-20T00:00:00.000Z", // after the cut-off
          clear_reason: "COMPLETED",
          elapsed_business_seconds_at_clear: 9000,
        },
      ],
      CUTOFF,
    );

    assert.equal("ticket_id" in row, false);
    assert.equal(row.ticketNumber, breached.ticket_number);
    assert.equal(row.ticketCreatedAt, "2026-11-02T08:00:00.000Z");
    assert.equal(row.breachMinutes, 15);
    assert.equal(row.dueAt, "2026-11-02T10:00:00.000Z");
    assert.equal(row.activeBreachCount, 1);
    assert.equal(row.clearedBreachCount, 0);
    assert.equal(row.breachEpisodes[0].status, "ACTIVE");
    assert.equal(row.breachEpisodes[0].clearedAt, null);
    assert.equal(row.breachEpisodes[0].clearReason, null);
  });

  it("projects the due time of a running run from the cut-off", () => {
    const running = run({
      status: "RUNNING",
      remaining_business_minutes: 30,
      policy_snapshot: {
        policy: { ...SNAPSHOT.policy, businessHoursPerDay: 24, includeSaturday: true, includeSunday: true },
      },
    });

    const [row] = buildSlaTicketDetails([running], [], CUTOFF);
    assert.equal(row.dueAt, "2026-11-17T12:30:00.000Z");
  });

  it("returns no due time when the calendar snapshot is unusable", () => {
    const [row] = buildSlaTicketDetails(
      [run({ status: "RUNNING", remaining_business_minutes: 30, policy_snapshot: {} })],
      [],
      CUTOFF,
    );
    assert.equal(row.dueAt, null);
  });
});

describe("limits and statistics", () => {
  it("rejects oversized reports before any further work", () => {
    assert.doesNotThrow(() => assertWithinRowLimit(10, 10));
    assert.throws(() => assertWithinRowLimit(11, 10), {
      statusCode: 400,
      code: "REPORT_ROW_LIMIT_EXCEEDED",
    });
  });

  it("computes statistics, including on very large inputs", () => {
    assert.equal(average([]), null);
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 2, 3]), 2.5);

    // Math.max(...values) throws RangeError beyond ~100k arguments.
    const large = Array.from({ length: 300_000 }, (_, index) => index);
    assert.equal(maximum(large), 299_999);
  });
});
