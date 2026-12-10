/**
 * Dashboard drill-down -> ticket list URL.
 *
 * The server resolves every metric's drill-down into ticket list query
 * params (see server `dashboard/metrics/drillDown.js`):
 *
 *   { route, label, query, bucket: { param, valueKey, emptyQuery } | null,
 *     series: { [dataKey]: query } | null }
 *
 * KPIs navigate to `route?query`. Chart buckets (and table rows of the same
 * data) add `{ [bucket.param]: [row[bucket.valueKey]] }`, replacing any
 * dashboard filter on that param: the bucket is always a subset of it.
 * Clicking one series of a multi-series chart (a stacked segment, one of
 * grouped bars) starts from that series' query; a series missing from
 * `series` has no tickets to show (e.g. excluded by the dashboard filters).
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

/** The query a click starts from: the series' own query when the metric has per-series drill-downs. */
function baseQuery(drillDown, seriesKey) {
  if (seriesKey && drillDown.series) return drillDown.series[seriesKey] ?? null;
  return drillDown.query ?? {};
}

/** Whether clicking a chart row (optionally one series of it) opens the ticket list. */
export function canDrillIntoRow(metric, row, seriesKey = null) {
  const drillDown = metric?.drillDown;
  return Boolean(drillDown?.bucket && baseQuery(drillDown, seriesKey) && bucketQuery(drillDown.bucket, row));
}

const seriesName = (metric, seriesKey) =>
  metric?.metadata?.chart?.series?.find((item) => item.dataKey === seriesKey)?.name ?? null;

/**
 * Whether the metric as a whole opens the ticket list: a KPI, or a chart's
 * "View tickets" action (all of its buckets).
 */
export const canDrillIntoMetric = (metric) => Boolean(metric?.drillDown?.route);

/**
 * Resolve the ticket list target for a metric, for one of its rows, or for
 * one series of a row.
 * @returns {{ route: string, query: object, label: string } | null}
 */
export function resolveDrillDownTarget(metric, row = null, seriesKey = null) {
  const drillDown = metric?.drillDown;
  if (!drillDown?.route) return null;

  if (!row) {
    return { route: drillDown.route, query: drillDown.query ?? {}, label: drillDown.label ?? metric.label };
  }

  if (!canDrillIntoRow(metric, row, seriesKey)) return null;

  const base = { ...baseQuery(drillDown, seriesKey) };
  delete base[drillDown.bucket.param];
  const rowLabel = [row.label ?? row.name ?? row.key, seriesKey && seriesName(metric, seriesKey)]
    .filter(Boolean)
    .join(" · ");

  return {
    route: drillDown.route,
    query: { ...base, ...bucketQuery(drillDown.bucket, row) },
    label: [drillDown.label ?? metric.label, rowLabel].filter(Boolean).join(": "),
  };
}

export function buildDrillDownUrl(target) {
  if (!target?.route) return null;
  const search = buildTicketListSearch(target.query, { [TICKET_LIST_CONTEXT_PARAM]: target.label });
  return search ? `${target.route}?${search}` : target.route;
}
