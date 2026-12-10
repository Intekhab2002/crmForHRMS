// Run with: npm run test:drilldown  (node --test, no browser needed)
import test from "node:test";
import assert from "node:assert/strict";

import {
  buildDrillDownUrl,
  canDrillIntoRow,
  resolveDrillDownTarget,
} from "./drillDown.js";
import { parseTicketListSearch } from "../../tickets/utils/ticketListQuery.js";

const USER = "11111111-1111-4111-8111-111111111111";

const assignedTo = {
  label: "Assigned To Wise",
  drillDown: {
    route: "/tickets",
    label: "Assigned To Wise",
    query: { assignedUserId: ["33333333-3333-4333-8333-333333333333"], statusCode: ["OPEN"] },
    bucket: { param: "assignedUserId", valueKey: "filterValue", emptyQuery: { assignment: "UNASSIGNED" } },
  },
};

test("KPI drill-down links to the resolved query with a context label", () => {
  const metric = {
    label: "Open Tickets",
    drillDown: { route: "/tickets", label: "Open Tickets", query: { statusCode: ["OPEN"] }, bucket: null },
  };
  const url = buildDrillDownUrl(resolveDrillDownTarget(metric));

  assert.equal(url, "/tickets?statusCode=OPEN&context=Open+Tickets");
  assert.deepEqual(parseTicketListSearch(url.split("?")[1]), {
    filters: { statusCode: ["OPEN"] },
    context: "Open Tickets",
  });
});

test("a bucket replaces the dashboard filter on its own param", () => {
  const row = { label: "Asha", filterValue: USER, value: 4 };
  const target = resolveDrillDownTarget(assignedTo, row);

  assert.deepEqual(target.query, { statusCode: ["OPEN"], assignedUserId: [USER] });
  assert.equal(target.label, "Assigned To Wise: Asha");
});

test("the empty bucket uses its own query; others without a value are not drillable", () => {
  const notSpecified = { label: "Not specified", filterValue: null, value: 2 };
  assert.deepEqual(resolveDrillDownTarget(assignedTo, notSpecified).query, {
    statusCode: ["OPEN"],
    assignment: "UNASSIGNED",
  });

  const noEmptyQuery = { ...assignedTo, drillDown: { ...assignedTo.drillDown, bucket: { param: "categoryId", valueKey: "filterValue" } } };
  assert.equal(canDrillIntoRow(noEmptyQuery, notSpecified), false);
  assert.equal(resolveDrillDownTarget(noEmptyQuery, notSpecified), null);
});

test("metrics without a drill-down are inert", () => {
  assert.equal(resolveDrillDownTarget({ label: "x", drillDown: null }), null);
  assert.equal(buildDrillDownUrl(null), null);
});

test("a series segment starts from that series' query; a filtered-out series is not drillable", () => {
  const metric = {
    label: "Tickets per Agent",
    metadata: { chart: { series: [{ dataKey: "OPEN", name: "Open" }, { dataKey: "CLOSED", name: "Closed" }] } },
    drillDown: {
      route: "/tickets",
      label: "Tickets per Agent",
      query: { departmentId: ["d1"] },
      bucket: { param: "assignedUserId", valueKey: "filterValue", emptyQuery: null },
      series: { OPEN: { departmentId: ["d1"], statusCode: ["OPEN"] } },
    },
  };
  const row = { label: "Asha", filterValue: USER, OPEN: 2, CLOSED: 0 };

  const target = resolveDrillDownTarget(metric, row, "OPEN");
  assert.deepEqual(target.query, { departmentId: ["d1"], statusCode: ["OPEN"], assignedUserId: [USER] });
  assert.equal(target.label, "Tickets per Agent: Asha · Open");

  assert.equal(canDrillIntoRow(metric, row, "CLOSED"), false);
  assert.equal(resolveDrillDownTarget(metric, row, "CLOSED"), null);
  assert.deepEqual(resolveDrillDownTarget(metric, row).query, { departmentId: ["d1"], assignedUserId: [USER] });
});
