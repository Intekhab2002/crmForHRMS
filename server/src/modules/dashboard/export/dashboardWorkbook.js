/**
 * Excel export of computed dashboard metrics: every metric as a table.
 *
 * Built from the same metric envelopes the dashboard renders, so the file
 * always matches the screen. Workbook layout:
 *
 *   Overview     dashboard, generation time, period and filters
 *   KPIs         one row per KPI with its expected values
 *   <metric>     one sheet per chart / table metric (its table columns)
 *   Definitions  how each metric is calculated and read
 */
import ExcelJS from "exceljs";
import { addRows, setupSheet, uniqueSheetName } from "../../../helpers/excelSheet.js";
import { humanizeCode } from "../dashboard.format.js";
import { METRIC_UNIT, VISUALIZATION } from "../dashboard.constants.js";

export const XLSX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const NUMBER_FORMAT = Object.freeze({
  [METRIC_UNIT.COUNT]: "#,##0",
  [METRIC_UNIT.PERCENT]: "0.00",
  [METRIC_UNIT.MINUTES]: "#,##0",
  [METRIC_UNIT.SCORE]: "0.00",
});

const UNIT_SUFFIX = Object.freeze({
  [METRIC_UNIT.PERCENT]: " (%)",
  [METRIC_UNIT.MINUTES]: " (minutes)",
});

const FILTER_LABELS = Object.freeze({
  periodStart: "Period start",
  periodEnd: "Period end",
  departmentId: "Department",
  organizationId: "Organization",
  assignedUserId: "Assigned user",
  priority: "Priority",
  severity: "Severity",
  category: "Category",
  status: "Ticket status",
  slaPolicyId: "SLA policy",
  slaStatus: "SLA status",
});

const HEADER_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF1FC" } };

const text = (value) => (value == null || value === "" ? "" : String(value));
const isKpi = (metric) => metric.visualization === VISUALIZATION.KPI;

function styleHeader(sheet) {
  sheet.getRow(1).eachCell((cell) => {
    cell.fill = HEADER_FILL;
  });
}

/** Columns of a chart / table metric: its table config, else axis + series, else the row keys. */
function columnsOf(metric) {
  const configured = metric.metadata?.table?.columns;
  if (configured?.length) return configured;

  const chart = metric.metadata?.chart;
  if (chart?.series?.length) {
    return [
      { field: chart.xAxisKey ?? "label", headerName: humanizeCode(chart.xAxisKey ?? "label") },
      ...chart.series.map((item) => ({ field: item.dataKey, headerName: item.name, unit: item.unit })),
    ];
  }

  const first = metric.data?.[0] ?? {};
  const hidden = new Set(["key", "filterValue"]);
  return Object.keys(first)
    .filter((field) => !hidden.has(field))
    .map((field) => ({ field, headerName: humanizeCode(field) }));
}

function addMetricSheet(workbook, metric) {
  const name = uniqueSheetName(workbook, metric.label);

  if (metric.metadata?.error) {
    const sheet = setupSheet(workbook, name, [["Status", "status", 60]]);
    styleHeader(sheet);
    addRows(sheet, [{ status: metric.metadata.error.message }]);
    return sheet;
  }

  const columns = columnsOf(metric);
  const sheet = setupSheet(
    workbook,
    name,
    columns.map((item) => [`${item.headerName}${UNIT_SUFFIX[item.unit] ?? ""}`, item.field, item.field === "label" ? 32 : 18]),
  );
  styleHeader(sheet);

  addRows(sheet, (metric.data ?? []).map((row) => Object.fromEntries(columns.map(({ field }) => [field, row[field] ?? null]))));
  for (const { field, unit } of columns) {
    if (NUMBER_FORMAT[unit]) sheet.getColumn(field).numFmt = NUMBER_FORMAT[unit];
  }
  return sheet;
}

function addOverviewSheet(workbook, { dashboard, generatedAt, filters, filterLabels, title }) {
  const sheet = setupSheet(workbook, "Overview", [["Item", "item", 24], ["Value", "value", 70]]);
  styleHeader(sheet);
  sheet.autoFilter = null;

  const rows = [
    { item: "Report", value: title },
    { item: "Dashboard", value: dashboard.name },
    { item: "Generated at", value: new Date(generatedAt) },
  ];
  for (const [key, label] of Object.entries(FILTER_LABELS)) {
    const raw = filterLabels[key] ?? filters[key];
    const value = Array.isArray(raw) ? raw.join(", ") : raw;
    rows.push({ item: label, value: value ? (key.startsWith("period") ? new Date(value) : value) : "All" });
  }
  addRows(sheet, rows);
  sheet.getColumn("value").alignment = { horizontal: "left" };
  sheet.eachRow((row) => {
    const cell = row.getCell("value");
    if (cell.value instanceof Date) cell.numFmt = "yyyy-mm-dd hh:mm";
  });
}

function addKpiSheet(workbook, kpis) {
  const sheet = setupSheet(workbook, "KPIs", [
    ["Metric", "metric", 32],
    ["Value", "value", 14],
    ["Unit", "unit", 12],
    ["Target", "target", 14],
    ["Ideal", "idealValue", 28],
    ["Minimum", "minimum", 18],
    ["Maximum", "maximum", 18],
    ["Description", "description", 70],
  ]);
  styleHeader(sheet);

  addRows(sheet, kpis.map((metric) => {
    const definition = metric.metadata?.definition ?? {};
    return {
      metric: metric.label,
      value: metric.metadata?.error ? "Unavailable" : metric.value,
      unit: metric.unit ? humanizeCode(metric.unit) : "",
      target: definition.target ?? "",
      idealValue: text(definition.idealValue),
      minimum: text(definition.minimum),
      maximum: text(definition.maximum),
      description: metric.description,
    };
  }));
  sheet.getColumn("value").numFmt = "#,##0.##";
}

function addDefinitionsSheet(workbook, metrics) {
  const sheet = setupSheet(workbook, "Definitions", [
    ["Metric", "metric", 32],
    ["Calculation", "calculation", 60],
    ["Interpretation", "interpretation", 60],
    ["Ideal", "idealValue", 28],
    ["Minimum", "minimum", 18],
    ["Maximum", "maximum", 18],
    ["Data source", "dataSource", 50],
  ]);
  styleHeader(sheet);

  addRows(sheet, metrics.map((metric) => {
    const definition = metric.metadata?.definition ?? {};
    return {
      metric: metric.label,
      calculation: text(definition.calculation),
      interpretation: text(definition.interpretation),
      idealValue: text(definition.idealValue),
      minimum: text(definition.minimum),
      maximum: text(definition.maximum),
      dataSource: text(definition.dataSource),
    };
  }));
  sheet.eachRow((row, index) => {
    if (index > 1) row.alignment = { wrapText: true, vertical: "top" };
  });
}

/**
 * @param {object} input
 * @param {object} input.dashboard Dashboard summary (`name`).
 * @param {string} input.generatedAt ISO time the metrics were computed.
 * @param {object} input.filters Normalized filters the metrics were computed with.
 * @param {object} [input.filterLabels] Display names for id filters.
 * @param {object[]} input.metrics Metric envelopes, in display order.
 * @param {string} [input.title] Report title (defaults to the dashboard name).
 * @returns {Promise<Buffer>}
 */
export async function buildDashboardWorkbook({ dashboard, generatedAt, filters, filterLabels = {}, metrics, title }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "CRM Dashboard";
  workbook.created = new Date(generatedAt);

  addOverviewSheet(workbook, { dashboard, generatedAt, filters, filterLabels, title: title ?? `${dashboard.name} dashboard` });

  const kpis = metrics.filter(isKpi);
  if (kpis.length) addKpiSheet(workbook, kpis);
  for (const metric of metrics.filter((item) => !isKpi(item))) addMetricSheet(workbook, metric);
  addDefinitionsSheet(workbook, metrics);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** `Management-dashboard-2026-12-10.xlsx` */
export function exportFileName(name, generatedAt) {
  const slug = String(name).trim().replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "dashboard";
  return `${slug}-${String(generatedAt).slice(0, 10)}.xlsx`;
}

export default Object.freeze({ buildDashboardWorkbook, exportFileName, XLSX_MIME_TYPE });
