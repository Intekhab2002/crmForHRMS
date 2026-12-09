/**
 * Professional: ticket distributions by one dimension each (P001–P012).
 */
import professionalQuery from "../../queries/professional.query.js";
import {
  PERMISSION,
  TIME_PERIOD,
  VIZ,
  bucket,
  defineMetric,
  drillToTickets,
  series,
} from "../metricKit.js";

/**
 * [code, title, dimension key, ticket list bucket]. Bucket values come from
 * each row's `filterValue` (an id, or the status code for P007).
 */
const DIMENSIONS = [
  ["P001", "Service Type Wise", "serviceType", bucket("serviceTypeId")],
  ["P002", "District Wise", "district", bucket("districtId")],
  ["P003", "Department Wise", "department", bucket("departmentId")],
  ["P004", "Category Wise", "category", bucket("categoryId")],
  ["P005", "Problem Statement Wise", "problemStatement", bucket("problemStatementId")],
  ["P006", "Current Bill Status Wise", "currentBillStatus", bucket("currentBillStatusId")],
  ["P007", "Status Wise", "status", bucket("statusCode")],
  ["P008", "Assigned To Wise", "assignedTo",
    bucket("assignedUserId", "filterValue", { emptyQuery: { assignment: "UNASSIGNED" } })],
  ["P009", "Severity Wise", "severity", bucket("severityId")],
  ["P010", "Dependency Category Wise", "dependencyCategory", bucket("dependencyCategoryId")],
  ["P011", "Issue Category Wise", "issueCategory", bucket("issueCategoryId")],
  ["P012", "Created By Wise", "createdBy", bucket("createdByUserId")],
];

export default DIMENSIONS.map(([code, name, dimension, drillBucket]) =>
  defineMetric({
    code,
    name,
    description: `${name} ticket distribution.`,
    permission: PERMISSION.TICKET,
    visualization: VIZ.BAR,
    timePeriod: TIME_PERIOD.CREATED,
    chart: { xAxisKey: "label", series: [series("value", "Tickets")] },
    resolve: async (ctx) => ({
      data: await professionalQuery.fetchDimensionDistribution(dimension, ctx.filters, ctx.tx),
      metadata: { dimension },
    }),
    drillDown: drillToTickets({}, { bucket: drillBucket }),
  }),
);
