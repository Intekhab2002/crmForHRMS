/**
 * Excel export of dashboard metrics. Pure tests: the workbook is built from
 * metric envelopes, no database access.
 */
import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";

import { uniqueSheetName } from "../../src/helpers/excelSheet.js";
import { buildDashboardWorkbook, exportFileName } from "../../src/modules/dashboard/export/dashboardWorkbook.js";

const definition = { calculation: "a / b", interpretation: "Higher is better.", idealValue: 100, minimum: 0, maximum: 100 };

const kpi = {
  code: "M002", label: "SLA Compliance", description: "Share met.", visualization: "kpi", unit: "percent", value: 93.5,
  metadata: { definition: { ...definition, target: 95 } },
};
const chart = {
  code: "tickets.agent_workload", label: "Tickets per Agent", visualization: "bar",
  data: [{ key: "u1", filterValue: "u1", label: "Asha", assigned: 3, OPEN: 2, CLOSED: 1 }],
  metadata: {
    definition,
    table: { columns: [{ field: "label", headerName: "Agent" }, { field: "assigned", headerName: "Assigned", unit: "count" }] },
  },
};
const failed = { code: "M003", label: "SLA Outcome Trend", visualization: "combo", data: null, metadata: { definition, error: { message: "Metric data is temporarily unavailable." } } };

async function load(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
}

const rowsOf = (sheet) => {
  const rows = [];
  sheet.eachRow((row) => rows.push(row.values.slice(1)));
  return rows;
};

test("a dashboard workbook has an overview, KPIs, one sheet per chart and definitions", async () => {
  const workbook = await load(await buildDashboardWorkbook({
    dashboard: { name: "Management" },
    generatedAt: "2026-12-10T08:00:00.000Z",
    filters: { periodStart: null, status: ["OPEN"], departmentId: ["d1"] },
    filterLabels: { departmentId: ["Finance"] },
    metrics: [kpi, chart, failed],
  }));

  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name),
    ["Overview", "KPIs", "Tickets per Agent", "SLA Outcome Trend", "Definitions"]);

  const overview = Object.fromEntries(rowsOf(workbook.getWorksheet("Overview")));
  assert.equal(overview.Department, "Finance", "id filters show names");
  assert.equal(overview["Ticket status"], "OPEN");
  assert.equal(overview["Period start"], "All");

  assert.deepEqual(rowsOf(workbook.getWorksheet("KPIs"))[1].slice(0, 7), ["SLA Compliance", 93.5, "Percent", 95, "100", "0", "100"]);
  assert.deepEqual(rowsOf(workbook.getWorksheet("Tickets per Agent")), [["Agent", "Assigned"], ["Asha", 3]]);
  assert.match(String(rowsOf(workbook.getWorksheet("SLA Outcome Trend"))[1][0]), /unavailable/);
  assert.equal(rowsOf(workbook.getWorksheet("Definitions")).length, 4);
});

test("sheet names are valid and unique, file names are safe", () => {
  const workbook = new ExcelJS.Workbook();
  const first = uniqueSheetName(workbook, "Demand: Closures / Backlog [all] and a very long tail");
  workbook.addWorksheet(first);
  const second = uniqueSheetName(workbook, "Demand: Closures / Backlog [all] and a very long tail");

  assert.ok(first.length <= 31 && !/[\/?*[\]:]/.test(first), first);
  assert.notEqual(first, second);
  assert.ok(second.length <= 31 && second.endsWith("(2)"), second);
  assert.equal(exportFileName("Demand, Closures & Backlog", "2026-12-10T08:00:00Z"), "Demand-Closures-Backlog-2026-12-10.xlsx");
});
