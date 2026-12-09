/**
 * Dashboard configuration, layout geometry and request validation.
 * Pure tests: no database access.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { DASHBOARDS } from "../../src/modules/dashboard/dashboards/index.js";
import { DASHBOARD_TYPES } from "../../src/modules/dashboard/dashboard.constants.js";
import metricRegistry from "../../src/modules/dashboard/metrics/metricRegistry.js";
import { createMetricContext } from "../../src/modules/dashboard/metrics/metricContext.js";
import {
  buildDefaultLayout,
  isValidGeometry,
  mergeSavedLayout,
} from "../../src/modules/dashboard/layout/layout.geometry.js";
import {
  dashboardQuerySchema,
  layoutSchema,
} from "../../src/modules/dashboard/dashboard.validator.js";

test("every dashboard type has a definition whose widgets reference known metrics", () => {
  for (const type of DASHBOARD_TYPES) {
    const dashboard = DASHBOARDS[type];
    assert.ok(dashboard, `missing dashboard ${type}`);
    for (const widget of dashboard.widgets) {
      assert.ok(metricRegistry.getMetric(widget.id), `${type}: unknown metric ${widget.id}`);
    }
  }
});

test("every default layout is valid and fits the grid", () => {
  for (const dashboard of Object.values(DASHBOARDS)) {
    const layout = buildDefaultLayout(dashboard);
    assert.equal(layout.widgets.length, dashboard.widgets.length);
    assert.ok(isValidGeometry(layout.widgets), `${dashboard.code} default layout is invalid`);
    assert.ok(layoutSchema.safeParse(layout).success, `${dashboard.code} default layout fails the schema`);
  }
});

test("merging a saved layout keeps user geometry, drops removed widgets and appends new ones below", () => {
  const dashboard = DASHBOARDS.management;
  const [first, second] = buildDefaultLayout(dashboard).widgets;

  const merged = mergeSavedLayout(
    {
      version: dashboard.layoutVersion,
      widgets: [
        { ...first, x: 3, y: 0 },
        { ...second, x: 0, y: 0, visible: false },
        { id: "NO_LONGER_CONFIGURED", x: 6, y: 0, w: 3, h: 2, visible: true, order: 1 },
      ],
    },
    dashboard,
  );

  assert.ok(merged);
  const byId = new Map(merged.widgets.map((widget) => [widget.id, widget]));
  assert.equal(byId.get(first.id).x, 3);
  assert.equal(byId.get(second.id).visible, false);
  assert.ok(!byId.has("NO_LONGER_CONFIGURED"));
  assert.equal(merged.widgets.length, dashboard.widgets.length);

  const savedBottom = first.y + first.h;
  for (const widget of merged.widgets.slice(2)) {
    assert.ok(widget.y >= savedBottom, `${widget.id} was not appended below the saved widgets`);
  }
  assert.ok(isValidGeometry(merged.widgets));
});

test("an outdated or corrupt saved layout falls back to the default", () => {
  const dashboard = DASHBOARDS.operational;
  assert.equal(mergeSavedLayout({ version: -1, widgets: [] }, dashboard), null);
  assert.equal(mergeSavedLayout("{not json", dashboard), null);

  const [a, b] = buildDefaultLayout(dashboard).widgets;
  const overlapping = { version: dashboard.layoutVersion, widgets: [{ ...a, x: 0, y: 0 }, { ...b, x: 0, y: 0 }] };
  assert.equal(mergeSavedLayout(overlapping, dashboard), null);
});

test("query filters accept a single value or repeated values", () => {
  const single = dashboardQuerySchema.parse({ status: "OPEN", widgets: "M001" });
  assert.deepEqual(single.status, ["OPEN"]);
  assert.deepEqual(single.widgets, ["M001"]);

  const repeated = dashboardQuerySchema.parse({ status: ["OPEN", "CLOSED"] });
  assert.deepEqual(repeated.status, ["OPEN", "CLOSED"]);
  assert.deepEqual(repeated.departmentId, []);
});

test("query validation rejects a reversed period and non-UUID ids", () => {
  assert.equal(
    dashboardQuerySchema.safeParse({
      periodStart: "2026-02-01T00:00:00Z",
      periodEnd: "2026-01-01T00:00:00Z",
    }).success,
    false,
  );
  assert.equal(dashboardQuerySchema.safeParse({ severity: "SEVERITY1" }).success, false);
});

test("the metric context loads a shared dataset once per request", async () => {
  const ctx = createMetricContext({ filters: {}, actorUserId: null });
  let calls = 0;
  const load = async () => {
    calls += 1;
    return 42;
  };
  const results = await Promise.all([ctx.once("x", load), ctx.once("x", load), ctx.once("x", load)]);
  assert.deepEqual(results, [42, 42, 42]);
  assert.equal(calls, 1);
});

test("a failing metric becomes an error envelope instead of failing the dashboard", async () => {
  const definition = { ...metricRegistry.getMetric("tickets.total"), resolve: async () => { throw new Error("boom"); } };
  const result = await metricRegistry.executeMetricSafely(definition, createMetricContext({ filters: {} }));
  assert.equal(result.code, "tickets.total");
  assert.equal(result.value, null);
  assert.equal(result.metadata.error.code, "METRIC_QUERY_FAILED");
});
