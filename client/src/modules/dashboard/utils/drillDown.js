/**
 * Dashboard drill-down -> ticket list URL.
 *
 * The server resolves every metric's drill-down into ticket list query
 * params (see server `dashboard/metrics/drillDown.js`):
 *
 *   { route, label, query, bucket: { param, valueKey, emptyQuery } | null }
 *
 * KPIs navigate to `route?query`. Chart buckets (and table rows of the same
 * data) add `{ [bucket.param]: [row[bucket.valueKey]] }`, replacing any
 * dashboard filter on that param: the bucket is always a subset of it.
 *
 * The URL format is owned by the ticket list (`ticketListQuery.js`):
 * repeated keys for arrays, plus a `context` label explaining the view.
 */
import { buildTicketListSearch, TICKET_LIST_CONTEXT_PARAM } from "../../tickets/utils/ticketListQuery.js";

const hasValue = (value) => value !== null && value !== undefined && value !== "";

/** Query params for a chart row, or null when the row cannot be drilled into. */
function bucketQuery(bucket, row) {
  const value = row?.[bucket.valueKey];
  if (hasValue(value)) return { [bucket.param]: [String(value)] };
  return bucket.emptyQuery ?? null;
}

/** Whether clicking a chart row of this metric opens the ticket list. */
export function canDrillIntoRow(metric, row) {
  const bucket = metric?.drillDown?.bucket;
  return Boolean(bucket && bucketQuery(bucket, row));
}

/**
 * Whether the metric as a whole opens the ticket list: a KPI, or a chart's
 * "View tickets" action (all of its buckets).
 */
export const canDrillIntoMetric = (metric) => Boolean(metric?.drillDown?.route);

/**
 * Resolve the ticket list target for a metric, or for one of its rows.
 * @returns {{ route: string, query: object, label: string } | null}
 */
export function resolveDrillDownTarget(metric, row = null) {
  const drillDown = metric?.drillDown;
  if (!drillDown?.route) return null;

  if (!row) {
    return { route: drillDown.route, query: drillDown.query ?? {}, label: drillDown.label ?? metric.label };
  }

  const extra = drillDown.bucket ? bucketQuery(drillDown.bucket, row) : null;
  if (!extra) return null;

  const base = { ...drillDown.query };
  delete base[drillDown.bucket.param];
  const rowLabel = row.label ?? row.name ?? row.key;

  return {
    route: drillDown.route,
    query: { ...base, ...extra },
    label: [drillDown.label ?? metric.label, rowLabel].filter(Boolean).join(": "),
  };
}

export function buildDrillDownUrl(target) {
  if (!target?.route) return null;
  const search = buildTicketListSearch(target.query, { [TICKET_LIST_CONTEXT_PARAM]: target.label });
  return search ? `${target.route}?${search}` : target.route;
}
