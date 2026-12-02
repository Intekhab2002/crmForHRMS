import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  buildRunScopeQuery,
  listRuns,
  toReportRun,
} from "../../src/modules/reports/queries/reportRun.query.js";

const createInput = (overrides = {}) => ({
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  dataCutoff: "2026-11-17T07:36:00.000Z",
  policyIds: [],
  statuses: [],
  ...overrides,
});

const WINDOW = [
  "2026-11-01T00:00:00.000Z",
  "2026-12-01T00:00:00.000Z",
  "2026-11-17T07:36:00.000Z",
];

function captureTransaction(rows = []) {
  const captured = {};
  return {
    captured,
    tx: {
      client: {
        async query(text, params) {
          captured.text = text;
          captured.params = params;
          return { rows };
        },
      },
    },
  };
}

const POLICY_SNAPSHOT = {
  policy: {
    timezone: "UTC",
    businessHoursPerDay: 24,
    workdayStartTime: "00:00",
    workdayEndTime: "24:00",
    includeSaturday: true,
    includeSunday: true,
    holidays: [],
  },
};

describe("reportRun.query - unified cut-off query", () => {
  it("reads history and unarchived runtime runs in one statement", () => {
    const { text, params } = buildRunScopeQuery(createInput());

    assert.match(text, /FROM ticket_sla_run_history h/);
    assert.match(text, /UNION ALL/);
    assert.match(text, /FROM ticket_sla ts/);
    assert.match(text, /NOT EXISTS \(\s*SELECT 1\s+FROM ticket_sla_run_history archived/);
    assert.deepEqual(params, WINDOW);
  });

  it("re-evaluates archived runs that finished after the cut-off", () => {
    const { text } = buildRunScopeQuery(createInput());

    assert.match(text, /COALESCE\(h\.completed_at, h\.stopped_at\) <= \$3::timestamptz/);
    assert.match(text, /WHEN s\.final_at_cutoff THEN s\.recorded_status/);
    assert.match(text, /WHERE NOT s\.final_at_cutoff/);
  });

  it("masks timestamps that fall after the cut-off", () => {
    const { text } = buildRunScopeQuery(createInput());

    for (const column of ["paused_at", "stopped_at", "completed_at", "breached_at"]) {
      assert.match(
        text,
        new RegExp(`CASE WHEN s\\.${column} <= \\$3::timestamptz THEN s\\.${column} END AS ${column}`),
      );
    }
  });

  it("filters by the status evaluated at the cut-off", () => {
    const statuses = ["BREACHED", "RUNNING"];
    const { text, params } = buildRunScopeQuery(createInput({ statuses }));

    assert.match(text, /WHERE evaluated\.status = ANY\(\$4::text\[\]\)/);
    assert.deepEqual(params, [...WINDOW, statuses]);
  });

  it("orders parameters as policy ids then statuses", () => {
    const policyIds = ["35c71467-9299-400b-970f-b85e7c7a9290"];
    const statuses = ["BREACHED"];
    const { text, params } = buildRunScopeQuery(createInput({ policyIds, statuses }));

    assert.match(text, /h\.sla_policy_id = ANY\(\$4::uuid\[\]\)/);
    assert.match(text, /ts\.sla_policy_id = ANY\(\$4::uuid\[\]\)/);
    assert.match(text, /WHERE evaluated\.status = ANY\(\$5::text\[\]\)/);
    assert.deepEqual(params, [...WINDOW, policyIds, statuses]);
  });

  it("never interpolates filter values into SQL", () => {
    const hostile = "x'); DROP TABLE tickets; --";
    const { text, params } = buildRunScopeQuery(
      createInput({ statuses: [hostile], policyIds: [hostile] }),
    );

    assert.doesNotMatch(text, /DROP TABLE/);
    assert.ok(params.some((value) => Array.isArray(value) && value.includes(hostile)));
  });

  it("passes the transaction executor through", async () => {
    const { tx, captured } = captureTransaction([]);
    const rows = await listRuns(createInput(), tx);

    assert.deepEqual(rows, []);
    assert.deepEqual(captured.params, WINDOW);
  });
});

describe("reportRun.query - toReportRun", () => {
  const cutoff = "2026-11-17T12:00:00.000Z";

  it("keeps recorded values for runs finished by the cut-off", () => {
    const run = toReportRun(
      {
        ticket_id: "t1",
        run_number: 1,
        status: "COMPLETED",
        target_resolution_minutes: 480,
        recorded_elapsed_business_minutes: 300,
        recorded_remaining_business_minutes: 180,
        final_at_cutoff: true,
        closed_consumed_seconds: 0,
        open_segment_count: 0,
        active_segment_started_at: null,
      },
      cutoff,
    );

    assert.equal(run.elapsed_business_minutes, 300);
    assert.equal(run.remaining_business_minutes, 180);
    for (const internal of [
      "final_at_cutoff",
      "closed_consumed_seconds",
      "open_segment_count",
      "active_segment_started_at",
      "recorded_elapsed_business_minutes",
    ]) {
      assert.equal(internal in run, false, `${internal} must not leak`);
    }
  });

  it("derives elapsed time at the cut-off from closed and open segments", () => {
    const run = toReportRun(
      {
        ticket_id: "t1",
        run_number: 1,
        status: "RUNNING",
        target_resolution_minutes: 120,
        recorded_elapsed_business_minutes: 9999, // final value: must be ignored
        final_at_cutoff: false,
        closed_consumed_seconds: 1800,
        open_segment_count: 1,
        active_segment_started_at: "2026-11-17T11:00:00.000Z",
        policy_snapshot: POLICY_SNAPSHOT,
      },
      cutoff,
    );

    // 30 min closed + 60 min open until the cut-off.
    assert.equal(run.elapsed_business_seconds, 5400);
    assert.equal(run.elapsed_business_minutes, 90);
    assert.equal(run.remaining_business_minutes, 30);
  });

  it("applies the snapshot's business-hours-per-day cap like the SLA engine", () => {
    const snapshot = {
      policy: {
        ...POLICY_SNAPSHOT.policy,
        workdayStartTime: "09:00",
        workdayEndTime: "18:00",
        businessHoursPerDay: 4,
      },
    };

    const run = toReportRun(
      {
        ticket_id: "t1",
        run_number: 1,
        status: "RUNNING",
        target_resolution_minutes: 600,
        final_at_cutoff: false,
        closed_consumed_seconds: 0,
        open_segment_count: 1,
        active_segment_started_at: "2026-11-17T09:00:00.000Z",
        policy_snapshot: snapshot,
      },
      "2026-11-17T18:00:00.000Z",
    );

    // Window is 9h but only 4 business hours per day count.
    assert.equal(run.elapsed_business_minutes, 240);
  });

  it("rejects runs with more than one open segment", () => {
    assert.throws(
      () =>
        toReportRun(
          {
            ticket_id: "t1",
            run_number: 2,
            final_at_cutoff: false,
            closed_consumed_seconds: 0,
            open_segment_count: 2,
            policy_snapshot: POLICY_SNAPSHOT,
          },
          cutoff,
        ),
      /Multiple active segments/,
    );
  });

  it("rejects an open segment without a usable calendar snapshot", () => {
    assert.throws(
      () =>
        toReportRun(
          {
            ticket_id: "t1",
            run_number: 1,
            final_at_cutoff: false,
            closed_consumed_seconds: 0,
            open_segment_count: 1,
            active_segment_started_at: "2026-11-17T11:00:00.000Z",
            policy_snapshot: {},
          },
          cutoff,
        ),
      /calendar snapshot is incomplete/,
    );
  });
});
