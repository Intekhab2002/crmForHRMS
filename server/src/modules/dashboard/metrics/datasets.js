/**
 * Datasets shared by more than one metric. Each is loaded at most once per
 * request through the metric context (see metricContext.js).
 */
import slaRun from "../queries/slaRun.query.js";
import backlog from "../queries/backlog.query.js";
import breakdownQuery from "../queries/breakdown.query.js";
import flowQuery from "../queries/flow.query.js";

const shared = (key, query) => (ctx) => ctx.once(key, () => query(ctx.filters, ctx.tx));

export const slaOverview = shared("slaOverview", slaRun.fetchSlaOverview);
export const slaTrend = shared("slaTrend", slaRun.fetchSlaTrend);
export const breachMetrics = shared("breachMetrics", slaRun.fetchBreachMetrics);
export const backlogRisk = shared("backlogRisk", backlog.fetchBacklogRisk);
export const workload = shared("workload", backlog.fetchWorkloadConcentration);
export const severityExposure = shared("severityExposure", backlog.fetchSeverityExposure);

/**
 * Created / closed / backlog per time bucket (see flow.query.js), optionally
 * for the tickets one user is involved in.
 */
export const ticketFlow = (ctx, { involvedUserId = null } = {}) =>
  ctx.once(`ticketFlow:${involvedUserId ?? "all"}`, () =>
    flowQuery.fetchTicketFlow(ctx.filters, { involvedUserId }, ctx.tx),
  );

/**
 * Ticket counts per status / severity / SLA status, with the requesting
 * user's created and assigned shares (see breakdown.query.js).
 */
export const breakdown = (ctx, dimensionKey) =>
  ctx.once(`breakdown:${dimensionKey}`, () =>
    breakdownQuery.fetchBreakdown(dimensionKey, ctx.filters, { actorUserId: ctx.actorUserId }, ctx.tx),
  );
