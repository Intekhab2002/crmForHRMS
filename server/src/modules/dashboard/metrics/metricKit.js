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
 *     visualization: VIZ.KPI,            // kpi | donut | bar | line | combo | table | histogram | treemap
 *     unit: UNIT.COUNT,                  // KPI unit (count | percent | minutes | score)
 *     timePeriod: TIME_PERIOD.CREATED,   // which timestamp the period filter applies to
 *     filters: FILTERS.TICKET,           // filters that affect the metric (documentation)
 *     description: "...",                // required
 *     docs: { calculation, interpretation, dataSource, belowTarget, aboveTarget },
 *     targets: COMPLIANCE_TARGET,        // required: idealValue, minimum, maximum (+ thresholds)
 *     chart: chart({ series, stacked, referenceLines }), // chart hints for non-KPI metrics
 *     table: { columns },                // table columns for the table view
 *     defaultView: "table",              // initial view for graph+table metrics
 *     drillDown: drillToTickets(criteria, { bucket, series }), // see drillDown.js
 *     resolve: async (ctx) => number | array | { value, data, metadata },
 *   })
 *
 * `resolve` may return a number/null (KPI value), an array (chart/table
 * rows) or an object with any of `value`, `data` and `metadata`.
 *
 * Documentation is part of the contract: every metric explains how it is
 * calculated, how to read it and its expected values (ideal / minimum /
 * maximum), which the client shows behind the info button. `defineMetric`
 * refuses a metric without them.
 */
import rbacConstants from "../../rbac/rbac.constants.js";
import { TICKET_STATUS } from "../../tickets/ticket.constants.js";
import { METRIC_UNIT, VISUALIZATION } from "../dashboard.constants.js";
import { humanizeCode } from "../dashboard.format.js";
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
  /** Ticket metrics that also honour the SLA policy / status filters. */
  TICKET_WITH_SLA: Object.freeze([...TICKET_FILTERS, "slaPolicyId", "slaStatus"]),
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
  good: 0, warning: 0, idealValue: 0, minimum: 0, maximum: "No upper limit", target: 0,
});

export const COMPLIANCE_TARGET = higherIsBetter({
  good: 95, warning: 85, idealValue: 100, minimum: 85, maximum: 100, target: 95,
});

/**
 * Expected values of a metric with no "better" direction (volumes,
 * distributions). Values may be numbers or short descriptions, e.g.
 * `expected({ idealValue: "Most tickets Closed", minimum: 0, maximum: "No limit" })`.
 */
export const expected = (values) => Object.freeze({ ...values });

/** Shorthand for open-ended volumes: no ideal, zero floor, no ceiling. */
export const VOLUME = expected({
  idealValue: "Depends on demand; compare against previous periods",
  minimum: 0,
  maximum: "No upper limit",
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
export const TONE = Object.freeze({
  PRIMARY: "primary",
  POSITIVE: "positive",
  NEGATIVE: "negative",
  CAUTION: "caution",
  NEUTRAL: "neutral",
});

/** How a series is drawn in a COMBO chart; other charts ignore it. */
export const MARK = Object.freeze({ BAR: "bar", LINE: "line" });

/** Value axis of a COMBO series: a different scale or unit goes on the right. */
export const AXIS = Object.freeze({ LEFT: "left", RIGHT: "right" });

/**
 * One plotted value.
 *
 * @param {string} dataKey Row field.
 * @param {string} name Legend / tooltip label.
 * @param {string} [unit]
 * @param {object} [options]
 * @param {string} [options.tone] Semantic color (TONE).
 * @param {string} [options.colorKey] Entity color (e.g. a status code), so a
 *   "Closed" series has the same color as the "Closed" donut slice.
 * @param {string} [options.mark] MARK, for combo charts.
 * @param {string} [options.axis] AXIS, for combo charts (default left).
 */
export const series = (dataKey, name, unit = UNIT.COUNT, { tone = null, colorKey = null, mark = null, axis = null } = {}) =>
  Object.freeze({
    dataKey,
    name,
    unit,
    ...(tone ? { tone } : {}),
    ...(colorKey ? { colorKey } : {}),
    ...(mark ? { mark } : {}),
    ...(axis ? { axis } : {}),
  });

/**
 * A horizontal target/threshold line, e.g. `referenceLine(95, "Target 95%")`.
 * In a combo chart, `axis` picks the scale the value is read on.
 */
export const referenceLine = (value, label, { tone = TONE.NEUTRAL, axis = null } = {}) =>
  Object.freeze({ value, label, tone, ...(axis ? { axis } : {}) });

/**
 * Chart hints.
 *
 * @param {object} config
 * @param {object[]} config.series See `series()`.
 * @param {string} [config.xAxisKey="label"] Category / time field of each row.
 * @param {boolean} [config.stacked] Stack bar series (part-to-whole per row).
 * @param {"horizontal"|"vertical"} [config.orientation] Force bar orientation.
 * @param {object[]} [config.referenceLines] See `referenceLine()`.
 */
export const chart = ({ series: items, xAxisKey = "label", stacked = false, orientation = null, referenceLines = [] }) =>
  Object.freeze({
    xAxisKey,
    series: Object.freeze(items),
    ...(stacked ? { stacked } : {}),
    ...(orientation ? { orientation } : {}),
    ...(referenceLines.length ? { referenceLines: Object.freeze(referenceLines) } : {}),
  });

export const column = (field, headerName, unit) => Object.freeze({ field, headerName, unit });

/* ---------------------------------------------------------------------------
 * Ticket status split, shared by every "by status" stacked chart. Rows carry
 * one count per status code (see agent.query / professional.query).
 * ------------------------------------------------------------------------- */

const STATUS_CODES = Object.values(TICKET_STATUS);

/** One stacked series per ticket status, in the status' own color. */
export const TICKET_STATUS_SERIES = Object.freeze(
  STATUS_CODES.map((code) => series(code, humanizeCode(code), UNIT.COUNT, { colorKey: code })),
);

/** Drill criteria per status series: a segment opens the tickets in that status. */
export const BY_TICKET_STATUS = Object.freeze(
  Object.fromEntries(STATUS_CODES.map((code) => [code, Object.freeze({ statusCode: [code] })])),
);

/** Table columns for the status split. */
export const TICKET_STATUS_COLUMNS = Object.freeze(
  STATUS_CODES.map((code) => column(code, humanizeCode(code), UNIT.COUNT)),
);

/* ---------------------------------------------------------------------------
 * defineMetric
 * ------------------------------------------------------------------------- */

const REQUIRED = ["code", "name", "description", "permission", "visualization", "resolve"];
const REQUIRED_DOCS = ["calculation", "interpretation"];
const REQUIRED_EXPECTATIONS = ["idealValue", "minimum", "maximum"];
const VISUALIZATIONS = new Set(Object.values(VIZ));

/** Every metric must be explainable from its info button. */
function assertDocumented({ code, docs = {}, targets }) {
  const missing = [
    ...REQUIRED_DOCS.filter((field) => !docs[field]).map((field) => `docs.${field}`),
    ...REQUIRED_EXPECTATIONS.filter((field) => targets?.[field] == null).map((field) => `targets.${field}`),
  ];
  if (missing.length) {
    throw new Error(`Metric '${code}' is missing documentation: ${missing.join(", ")}.`);
  }
}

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

  assertDocumented(metric);
  assertDrillable(metric);
  return metric;
}
