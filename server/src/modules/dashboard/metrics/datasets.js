/**
 * Datasets shared by more than one metric. Each is loaded at most once per
 * request through the metric context (see metricContext.js).
 */
import slaRun from "../queries/slaRun.query.js";
import backlog from "../queries/backlog.query.js";
import demand from "../queries/demand.query.js";

const shared = (key, query) => (ctx) => ctx.once(key, () => query(ctx.filters, ctx.tx));

export const slaOverview = shared("slaOverview", slaRun.fetchSlaOverview);
export const slaTrend = shared("slaTrend", slaRun.fetchSlaTrend);
export const breachMetrics = shared("breachMetrics", slaRun.fetchBreachMetrics);
export const backlogRisk = shared("backlogRisk", backlog.fetchBacklogRisk);
export const workload = shared("workload", backlog.fetchWorkloadConcentration);
export const severityExposure = shared("severityExposure", backlog.fetchSeverityExposure);
export const throughput = shared("throughput", demand.fetchThroughput);
