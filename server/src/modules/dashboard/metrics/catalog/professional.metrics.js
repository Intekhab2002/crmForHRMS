/**
 * Professional: tickets categorised by every ticket select field (P001–P012),
 * each split by current status so volume and progress read in one chart.
 *
 * Client-facing by design: no SLA figures here.
 */
import professionalQuery from "../../queries/professional.query.js";
import {
  BY_TICKET_STATUS,
  FILTERS,
  PERMISSION,
  TICKET_STATUS_COLUMNS,
  TICKET_STATUS_SERIES,
  TIME_PERIOD,
  UNIT,
  VIZ,
  bucket,
  chart,
  column,
  defineMetric,
  drillToTickets,
  expected,
  series,
} from "../metricKit.js";

/**
 * [code, title, dimension key, column header, ticket list bucket]. Bucket
 * values come from each row's `filterValue` (an id, or the status code).
 */
const DIMENSIONS = [
  ["P001", "Service Type", "serviceType", bucket("serviceTypeId")],
  ["P002", "District", "district", bucket("districtId")],
  ["P003", "Department", "department", bucket("departmentId")],
  ["P004", "Category", "category", bucket("categoryId")],
  ["P005", "Problem Statement", "problemStatement", bucket("problemStatementId")],
  ["P006", "Current Bill Status", "currentBillStatus", bucket("currentBillStatusId")],
  ["P007", "Status", "status", bucket("statusCode")],
  ["P008", "Assigned To", "assignedTo",
    bucket("assignedUserId", "filterValue", { emptyQuery: { assignment: "UNASSIGNED" } })],
  ["P009", "Severity", "severity", bucket("severityId")],
  ["P010", "Dependency Category", "dependencyCategory", bucket("dependencyCategoryId")],
  ["P011", "Issue Category", "issueCategory", bucket("issueCategoryId")],
  ["P012", "Created By", "createdBy", bucket("createdByUserId")],
];

/** The Status dimension is already a status split: show it as a donut. */
const SELF_SPLIT = new Set(["status"]);

function dimensionMetric([code, title, dimension, drillBucket]) {
  const split = !SELF_SPLIT.has(dimension);

  return defineMetric({
    code,
    name: `Tickets by ${title}`,
    description: split
      ? `Tickets per ${title.toLowerCase()}, split by current status.`
      : "Tickets per current status.",
    permission: PERMISSION.TICKET,
    visualization: split ? VIZ.BAR : VIZ.DONUT,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    targets: expected({
      idealValue: split
        ? `Demand spread as expected across ${title.toLowerCase()} values, with most tickets Closed`
        : "Most tickets Closed",
      minimum: 0,
      maximum: `Total tickets (per ${title.toLowerCase()})`,
    }),
    docs: {
      calculation: split
        ? `Count of tickets created in the period per ${title.toLowerCase()}, split by their current status. "Not specified" counts tickets without a value.`
        : "Count of tickets created in the period per current status.",
      interpretation: split
        ? `Which ${title.toLowerCase()} values generate the most tickets, and how far each has progressed. A long bar with a large Open segment needs attention.`
        : "Where tickets are in their lifecycle.",
      dataSource: "Tickets created in the selected reporting period that match the dashboard filters. A filter on this same field is ignored so every value is shown.",
    },
    chart: split
      ? chart({ series: TICKET_STATUS_SERIES, stacked: true })
      : chart({ series: [series("value", "Tickets")] }),
    table: {
      columns: [
        column("label", title),
        column("value", "Tickets", UNIT.COUNT),
        ...(split ? TICKET_STATUS_COLUMNS : []),
      ],
    },
    resolve: async (ctx) => ({
      data: await professionalQuery.fetchDimensionDistribution(dimension, ctx.filters, ctx.tx),
      metadata: { dimension },
    }),
    drillDown: drillToTickets({}, { bucket: drillBucket, ...(split ? { series: BY_TICKET_STATUS } : {}) }),
  });
}

export default DIMENSIONS.map(dimensionMetric);
