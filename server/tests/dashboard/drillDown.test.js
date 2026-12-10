/**
 * Drill-down contract: every ticket list query a dashboard can link to must be
 * accepted by the ticket list's own validator, and must express the same
 * ticket set the metric counted. Pure tests: no database access.
 */
import test from "node:test";
import assert from "node:assert/strict";

import metricRegistry from "../../src/modules/dashboard/metrics/metricRegistry.js";
import { dashboardQuerySchema } from "../../src/modules/dashboard/dashboard.validator.js";
import {
  defineMetric,
  drillToTickets,
  PERMISSION,
  TIME_PERIOD,
  VIZ,
  VOLUME,
} from "../../src/modules/dashboard/metrics/metricKit.js";
import { resolveDrillDown } from "../../src/modules/dashboard/metrics/drillDown.js";
import ticketValidator from "../../src/modules/tickets/ticket.validator.js";
import { buildTicketListWhereClause } from "../../src/modules/tickets/ticketListQuery.js";

const { ticketListFilterSchema, ticketListQuerySchema } = ticketValidator;

const ACTOR = "11111111-1111-4111-8111-111111111111";
const DEPARTMENT = "22222222-2222-4222-8222-222222222222";
const BUCKET_ID = "33333333-3333-4333-8333-333333333333";

const FULL_FILTERS = dashboardQuerySchema.parse({
  periodStart: "2026-01-01T00:00:00.000Z",
  periodEnd: "2026-02-01T00:00:00.000Z",
  departmentId: DEPARTMENT,
  status: ["OPEN", "IN_PROGRESS", "WAIT_FOR_RESPONSE", "CLOSED"],
  slaStatus: ["RUNNING", "BREACHED", "PAUSED", "COMPLETED", "STOPPED"],
});

const ctxFor = (filters) => ({ filters, actorUserId: ACTOR });

const drillableMetrics = () => metricRegistry.listMetrics().filter((m) => m.drillDown);

function assertListAccepts(query, message) {
  const result = ticketListFilterSchema.safeParse(query);
  assert.ok(result.success, `${message}: ${JSON.stringify(result.error?.issues ?? [])}`);
  // ...and the list query builder can turn it into SQL.
  assert.doesNotThrow(() => buildTicketListWhereClause(result.data), message);
}

test("KPI drill-downs are valid ticket list queries for any filter set", () => {
  for (const filters of [{}, FULL_FILTERS]) {
    for (const metric of drillableMetrics()) {
      const drillDown = resolveDrillDown(metric, ctxFor(filters));
      assert.ok(drillDown, `${metric.code} should resolve`);
      assert.equal(drillDown.route, "/tickets");
      assertListAccepts(drillDown.query, metric.code);
    }
  }
});

test("chart buckets name a ticket list parameter and produce valid queries", () => {
  const shape = ticketListFilterSchema.shape;
  const sampleValue = { statusCode: "OPEN", slaStatus: "BREACHED" };

  for (const metric of drillableMetrics().filter((m) => m.drillDown.bucket)) {
    const { query, bucket } = resolveDrillDown(metric, ctxFor(FULL_FILTERS));
    assert.ok(shape[bucket.param], `${metric.code}: unknown list param ${bucket.param}`);

    const value = sampleValue[bucket.param] ?? BUCKET_ID;
    assertListAccepts({ ...query, [bucket.param]: [value] }, `${metric.code} bucket`);
    if (bucket.emptyQuery) assertListAccepts({ ...query, ...bucket.emptyQuery }, `${metric.code} empty bucket`);
  }
});

test("period maps to the timestamp the metric's period applies to", () => {
  const open = metricRegistry.getMetric("tickets.open");
  const created = resolveDrillDown(open, ctxFor(FULL_FILTERS)).query;
  assert.equal(created.createdAfter, "2026-01-01T00:00:00.000Z");
  assert.equal(created.createdBefore, "2026-02-01T00:00:00.000Z");
  assert.deepEqual(created.departmentId, [DEPARTMENT]);
  assert.equal(created.slaStatus, undefined, "SLA filters do not affect ticket counts");

  const slaStatus = resolveDrillDown(metricRegistry.getMetric("tickets.sla_status"), ctxFor(FULL_FILTERS)).query;
  assert.deepEqual(slaStatus.slaStatus, FULL_FILTERS.slaStatus, "SLA-aware ticket metrics forward SLA filters");
});

test("metric criteria intersect with dashboard filters", () => {
  const myOpen = metricRegistry.getMetric("tickets.my_assigned_open");
  const { query } = resolveDrillDown(myOpen, ctxFor(FULL_FILTERS));
  assert.deepEqual(query.statusCode, ["OPEN"]);
  assert.deepEqual(query.assignedUserId, [ACTOR]);

  const closedOnly = { ...FULL_FILTERS, status: ["CLOSED"] };
  assert.equal(resolveDrillDown(myOpen, ctxFor(closedOnly)), null, "empty intersection has nothing to show");

  const unassigned = resolveDrillDown(metricRegistry.getMetric("tickets.unassigned"), ctxFor({}));
  assert.deepEqual(unassigned.query, { assignment: "UNASSIGNED" });
});

test("series drill-downs narrow the metric's query per series", () => {
  const mine = resolveDrillDown(metricRegistry.getMetric("tickets.my_status"), ctxFor({}));
  assert.deepEqual(mine.query, { involvedUserId: [ACTOR] }, "a row opens every ticket I am involved in");
  assert.deepEqual(mine.series.created, { involvedUserId: [ACTOR], createdByUserId: [ACTOR] });
  assert.deepEqual(mine.series.assigned, { involvedUserId: [ACTOR], assignedUserId: [ACTOR] });

  const workload = resolveDrillDown(metricRegistry.getMetric("tickets.agent_workload"), ctxFor({ status: ["OPEN"] }));
  assert.deepEqual(Object.keys(workload.series), ["OPEN"], "a series outside the status filter is not drillable");

  for (const metric of drillableMetrics().filter((m) => m.drillDown.series)) {
    for (const filters of [{}, FULL_FILTERS]) {
      const drillDown = resolveDrillDown(metric, ctxFor(filters));
      const seriesKeys = new Set(metric.chart.series.map((item) => item.dataKey));
      for (const [dataKey, seriesQuery] of Object.entries(drillDown.series)) {
        assert.ok(seriesKeys.has(dataKey), `${metric.code}: drill series '${dataKey}' is not a chart series`);
        assertListAccepts(seriesQuery, `${metric.code} series ${dataKey}`);
      }
    }
  }
});

test("metrics whose period the ticket list cannot express refuse to drill", () => {
  assert.throws(
    () =>
      defineMetric({
        code: "test.activated",
        name: "Test",
        description: "Test metric.",
        permission: PERMISSION.SLA,
        visualization: VIZ.KPI,
        timePeriod: TIME_PERIOD.ACTIVATED,
        docs: { calculation: "x", interpretation: "y" },
        targets: VOLUME,
        resolve: () => 0,
        drillDown: drillToTickets({}),
      }),
    /cannot be expressed/,
  );
});

test("ticket list deep-link filters build the expected SQL", () => {
  const parsed = ticketListQuerySchema.parse({
    statusCode: "OPEN",
    assignment: "UNASSIGNED",
    involvedUserId: ACTOR,
    slaPolicyId: [BUCKET_ID],
    priority: ["HIGH", "LOW"],
    createdAfter: "2026-01-01T00:00:00.000Z",
    createdBefore: "2026-02-01T00:00:00+05:30",
  });
  const { whereClause, values } = buildTicketListWhereClause(parsed);

  assert.match(whereClause, /lookup\.code = ANY\(\$\d+::TEXT\[\]\)/);
  assert.match(whereClause, /t\.assigned_user_id IS NULL/);
  assert.match(whereClause, /t\.created_by_user_id = ANY\(\$\d+::UUID\[\]\) OR t\.assigned_user_id = ANY/);
  assert.match(whereClause, /ts\.sla_policy_id IN/);
  assert.match(whereClause, /t\.priority = ANY/);
  assert.match(whereClause, /t\.created_at >= \$\d+::TIMESTAMPTZ/);
  assert.match(whereClause, /t\.created_at < \$\d+::TIMESTAMPTZ/);
  assert.ok(values.some((value) => Array.isArray(value) && value[0] === "OPEN"));

  assert.equal(
    ticketListQuerySchema.safeParse({
      createdAfter: "2026-02-01T00:00:00Z",
      createdBefore: "2026-01-01T00:00:00Z",
    }).success,
    false,
  );
  assert.equal(ticketListQuerySchema.safeParse({ statusCode: "open; drop" }).success, false);
  assert.equal(ticketListQuerySchema.safeParse({ assignment: "SOMETIMES" }).success, false);
});
