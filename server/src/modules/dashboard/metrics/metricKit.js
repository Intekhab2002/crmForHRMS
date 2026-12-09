/**
 * Vocabulary for declaring metrics. Catalog files import from here only, so
 * a metric definition reads as configuration rather than code.
 *
 * A metric definition:
 *
 *   defineMetric({
 *     code: "tickets.open",              // unique, referenced by dashboards
 *     name: "Open Tickets",              // card title
 *     permission: PERMISSION.TICKET,     // RBAC permission required
 *     visualization: VIZ.KPI,            // kpi | donut | bar | line | table | histogram | treemap
 *     unit: UNIT.COUNT,                  // KPI unit (count | percent | minutes | score)
 *     timePeriod: TIME_PERIOD.CREATED,   // which timestamp the period filter applies to
 *     filters: FILTERS.TICKET,           // filters that affect the metric (documentation)
 *     description: "...",
 *     docs: { calculation, interpretation, dataSource, belowTarget, aboveTarget },
 *     targets: COMPLIANCE_TARGET,        // expected values + status thresholds
 *     chart: { xAxisKey, series },       // chart hints for non-KPI metrics
 *     table: { columns },                // table columns for the table view
 *     defaultView: "table",              // initial view for graph+table metrics
 *     drillDown: drillToTickets(criteria, { bucket }), // see drillDown.js
 *     resolve: async (ctx) => number | array | { value, data, metadata },
 *   })
 *
 * `resolve` may return a number/null (KPI value), an array (chart/table
 * rows) or an object with any of `value`, `data` and `metadata`.
 */
import rbacConstants from "../../rbac/rbac.constants.js";
import { METRIC_UNIT, VISUALIZATION } from "../dashboard.constants.js";
import { assertDrillable } from "./drillDown.js";

const { RBAC_PERMISSIONS } = rbacConstants;

export const VIZ = VISUALIZATION;
export const UNIT = METRIC_UNIT;

export const PERMISSION = Object.freeze({
  TICKET: RBAC_PERMISSIONS.TICKET_READ,
  SLA: RBAC_PERMISSIONS.SLA_READ,
});

export const TIME_PERIOD = Object.freeze({
  CREATED: "created_at",
  ACTIVATED: "activated_at",
  CURRENT: "current",
});

const TICKET_FILTERS = [
  "periodStart", "periodEnd", "departmentId", "organizationId",
  "assignedUserId", "priority", "severity", "category", "status",
];

export const FILTERS = Object.freeze({
  TICKET: Object.freeze(TICKET_FILTERS),
  SLA_RUN: Object.freeze([...TICKET_FILTERS, "slaPolicyId", "slaStatus"]),
  SLA_CURRENT: Object.freeze(
    [...TICKET_FILTERS, "slaPolicyId", "slaStatus"].filter((f) => !f.startsWith("period")),
  ),
});

/* ---------------------------------------------------------------------------
 * Targets: expected values shown in the info popover. When `good` is set the
 * KPI is also colored (good / warning / critical).
 * ------------------------------------------------------------------------- */

export const higherIsBetter = (values = {}) => Object.freeze({ direction: "higher", ...values });
export const lowerIsBetter = (values = {}) => Object.freeze({ direction: "lower", ...values });

export const ZERO_IS_IDEAL = lowerIsBetter({
  good: 0, warning: 0, idealValue: 0, minimum: 0, target: 0,
});

export const COMPLIANCE_TARGET = higherIsBetter({
  good: 95, warning: 85, idealValue: 100, minimum: 85, maximum: 100, target: 95,
});

/* ---------------------------------------------------------------------------
 * Drill-down helpers (see drillDown.js for the ticket list contract)
 * ------------------------------------------------------------------------- */

export { actor, bucket, drillToTickets } from "./drillDown.js";

/* ---------------------------------------------------------------------------
 * Chart / table hints
 * ------------------------------------------------------------------------- */

/**
 * Semantic meaning of a series. The client maps tones to colors, so a
 * "breached" series is red and a "met" one green on every dashboard; series
 * without a tone take the categorical palette in declaration order.
 */
export const TONE = Object.freeze({ POSITIVE: "positive", NEGATIVE: "negative" });

export const series = (dataKey, name, unit = UNIT.COUNT, { tone = null } = {}) =>
  Object.freeze({ dataKey, name, unit, ...(tone ? { tone } : {}) });
export const column = (field, headerName, unit) => Object.freeze({ field, headerName, unit });

/* ---------------------------------------------------------------------------
 * defineMetric
 * ------------------------------------------------------------------------- */

const REQUIRED = ["code", "name", "permission", "visualization", "resolve"];
const VISUALIZATIONS = new Set(Object.values(VIZ));

export function defineMetric(definition) {
  for (const field of REQUIRED) {
    if (definition[field] == null) {
      throw new Error(`Metric '${definition.code ?? "?"}' is missing '${field}'.`);
    }
  }
  if (!VISUALIZATIONS.has(definition.visualization)) {
    throw new Error(`Metric '${definition.code}' has unknown visualization '${definition.visualization}'.`);
  }

  const metric = Object.freeze({
    unit: null,
    description: null,
    timePeriod: null,
    filters: FILTERS.TICKET,
    docs: {},
    targets: null,
    chart: null,
    table: null,
    defaultView: null,
    drillDown: null,
    ...definition,
  });

  assertDrillable(metric);
  return metric;
}
