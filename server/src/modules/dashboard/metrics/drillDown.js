/**
 * Drill-down: from a dashboard number to the ticket list showing exactly the
 * tickets behind it.
 *
 * The ticket list's query parameters (validated by
 * `tickets/ticket.validator.js#ticketListFilterSchema`) are the contract.
 * This module is the only place that translates dashboard vocabulary into
 * that contract, so metric definitions stay declarative:
 *
 *   drillDown: drillToTickets({ statusCode: ["OPEN"] })                 // KPI
 *   drillDown: drillToTickets({ involvedUserId: actor })                // per user
 *   drillDown: drillToTickets({}, { bucket: bucket("statusCode", "key") }) // chart
 *   drillDown: drillToTickets({}, {                                     // per series
 *     bucket: bucket("statusCode", "key"),
 *     series: { created: { createdByUserId: actor }, assigned: { assignedUserId: actor } },
 *   })
 *
 * The resolved drill-down sent to the client:
 *
 *   {
 *     route: "/tickets",
 *     label: "Open Tickets",
 *     query: { statusCode: ["OPEN"], departmentId: [...], createdAfter: "..." },
 *     bucket: { param, valueKey, emptyQuery } | null,
 *     series: { [dataKey]: query } | null,
 *   }
 *
 * A chart click merges `{ [bucket.param]: [row[bucket.valueKey]] }` into
 * `query` (or `emptyQuery` for the "Not specified" bucket); rows without a
 * value are not clickable. Clicking a segment of a series listed in
 * `series` starts from that series' query instead; a series whose ticket
 * set is provably empty is omitted.
 */

export const TICKETS_ROUTE = "/tickets";

/** Which timestamp a metric's reporting period applies to (see metricKit). */
export const DRILLABLE_TIME_PERIODS = Object.freeze({
  created_at: Object.freeze({ periodStart: "createdAfter", periodEnd: "createdBefore" }),
  current: Object.freeze({}),
});

/** Dashboard filter -> ticket list parameter. Unlisted filters are not forwarded. */
const FILTER_TO_LIST_PARAM = Object.freeze({
  departmentId: "departmentId",
  organizationId: "organizationId",
  assignedUserId: "assignedUserId",
  severity: "severityId",
  category: "categoryId",
  priority: "priority",
  status: "statusCode",
  slaPolicyId: "slaPolicyId",
  slaStatus: "slaStatus",
});

const toArray = (value) => (Array.isArray(value) ? value : [value]);
const isEmpty = (value) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/** User reference resolved at request time, e.g. `{ assignedUserId: actor }`. */
export const actor = Object.freeze({ actor: true });

/** Chart bucket -> ticket list parameter. */
export const bucket = (param, valueKey = "filterValue", { emptyQuery = null } = {}) =>
  Object.freeze({ param, valueKey, emptyQuery });

/**
 * Declare a ticket-list drill-down.
 *
 * @param {object} [criteria] Ticket list params that define the metric's set,
 *   on top of the dashboard filters. Array values may contain `actor`.
 * @param {object} [options]
 * @param {object} [options.bucket] See `bucket()`; for charts.
 * @param {object} [options.series] `{ [dataKey]: criteria }`: extra criteria
 *   for the tickets behind one series (e.g. "created by me" vs "assigned to me").
 */
export const drillToTickets = (criteria = {}, { bucket: bucketSpec = null, series = null } = {}) =>
  Object.freeze({
    target: TICKETS_ROUTE,
    criteria: Object.freeze(criteria),
    bucket: bucketSpec,
    series: series ? Object.freeze(series) : null,
  });

/**
 * Dashboard filters expressed as ticket list params. Only filters the metric
 * declares as affecting it are forwarded, and the period maps to the
 * timestamp the metric's period applies to.
 */
export function dashboardFiltersToTicketQuery(filters = {}, { timePeriod, appliesTo = [] } = {}) {
  const query = {};
  const applies = new Set(appliesTo);

  for (const [filter, param] of Object.entries(FILTER_TO_LIST_PARAM)) {
    if (!applies.has(filter) || isEmpty(filters[filter])) continue;
    query[param] = toArray(filters[filter]);
  }

  for (const [filter, param] of Object.entries(DRILLABLE_TIME_PERIODS[timePeriod] ?? {})) {
    if (applies.has(filter) && !isEmpty(filters[filter])) query[param] = new Date(filters[filter]).toISOString();
  }

  return query;
}

const resolveValue = (value, ctx) =>
  Array.isArray(value)
    ? value.map((item) => (item === actor ? ctx.actorUserId : item))
    : value === actor
      ? [ctx.actorUserId]
      : value;

/**
 * Both the dashboard filter and the metric constrain the same param: the
 * ticket set is the intersection. `null` means the intersection is empty.
 */
function intersect(current, next) {
  if (!Array.isArray(current) || !Array.isArray(next)) return next;
  const allowed = new Set(current);
  const result = next.filter((value) => allowed.has(value));
  return result.length ? result : null;
}

/** Apply criteria on top of a query; null when the result is provably empty. */
function narrow(base, criteria, ctx) {
  const query = { ...base };
  for (const [param, raw] of Object.entries(criteria)) {
    const value = intersect(query[param], resolveValue(raw, ctx));
    if (value === null) return null;
    query[param] = value;
  }
  return query;
}

function resolveSeries(seriesCriteria, query, ctx) {
  if (!seriesCriteria) return null;
  const resolved = {};
  for (const [dataKey, criteria] of Object.entries(seriesCriteria)) {
    const seriesQuery = narrow(query, criteria, ctx);
    if (seriesQuery) resolved[dataKey] = seriesQuery;
  }
  return resolved;
}

/**
 * Resolve a metric's drill-down for the current request.
 *
 * Returns null when the metric has no drill-down or its ticket set is
 * provably empty (e.g. dashboard filtered to CLOSED, metric counts OPEN).
 */
export function resolveDrillDown(definition, ctx) {
  const spec = definition.drillDown;
  if (!spec) return null;

  const filtersQuery = dashboardFiltersToTicketQuery(ctx.filters, {
    timePeriod: definition.timePeriod,
    appliesTo: definition.filters,
  });
  const query = narrow(filtersQuery, spec.criteria, ctx);
  if (!query) return null;

  return {
    route: spec.target,
    label: definition.name,
    query,
    bucket: spec.bucket,
    series: resolveSeries(spec.series, query, ctx),
  };
}

/** Definition-time guard: the ticket list can only reproduce some periods. */
export function assertDrillable(definition) {
  if (!definition.drillDown) return;
  if (!Object.hasOwn(DRILLABLE_TIME_PERIODS, definition.timePeriod)) {
    throw new Error(
      `Metric '${definition.code}' drills into tickets but its period '${definition.timePeriod}' ` +
        "cannot be expressed as a ticket list filter.",
    );
  }
}
