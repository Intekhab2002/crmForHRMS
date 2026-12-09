/**
 * SLA status metrics shared by several dashboards: current runtime state and
 * headline historical compliance.
 */
import slaCurrent from "../../queries/slaCurrent.query.js";
import slaRun from "../../queries/slaRun.query.js";
import { slaOverview } from "../datasets.js";
import {
  COMPLIANCE_TARGET,
  FILTERS,
  PERMISSION,
  TIME_PERIOD,
  UNIT,
  VIZ,
  ZERO_IS_IDEAL,
  bucket,
  defineMetric,
  drillToTickets,
  series,
  TONE,
} from "../metricKit.js";

const currentSlaCount = ({ code, name, status, description, targets = null }) =>
  defineMetric({
    code,
    name,
    description,
    permission: PERMISSION.SLA,
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    timePeriod: TIME_PERIOD.CURRENT,
    filters: FILTERS.SLA_CURRENT,
    targets,
    resolve: (ctx) => slaCurrent.countCurrentStatus(ctx.filters, [status], ctx.tx),
    drillDown: drillToTickets({ slaStatus: [status] }),
  });

export default [
  currentSlaCount({
    code: "sla.running",
    name: "SLA Running",
    status: "RUNNING",
    description: "Tickets whose SLA clock is currently running.",
  }),
  currentSlaCount({
    code: "sla.breached",
    name: "SLA Breached",
    status: "BREACHED",
    description: "Tickets whose current SLA is breached.",
    targets: ZERO_IS_IDEAL,
  }),

  defineMetric({
    code: "sla.compliance",
    name: "SLA Compliance",
    description: "Historical SLA compliance calculated from met and breached run history.",
    permission: PERMISSION.SLA,
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    timePeriod: TIME_PERIOD.ACTIVATED,
    filters: FILTERS.SLA_RUN,
    targets: COMPLIANCE_TARGET,
    docs: { calculation: "(SLA runs met / (SLA runs met + SLA runs breached)) × 100" },
    resolve: async (ctx) => {
      const overview = await slaOverview(ctx);
      return {
        value: overview.complianceRate,
        metadata: {
          numerator: overview.met,
          denominator: overview.eligible,
          totalRuns: overview.total,
          breached: overview.breached,
        },
      };
    },
  }),

  defineMetric({
    code: "sla.status_distribution",
    name: "SLA Status",
    description: "Current SLA runtime status distribution.",
    permission: PERMISSION.SLA,
    visualization: VIZ.DONUT,
    timePeriod: TIME_PERIOD.CURRENT,
    filters: FILTERS.SLA_CURRENT,
    resolve: (ctx) => slaCurrent.fetchCurrentStatusDistribution(ctx.filters, ctx.tx),
    drillDown: drillToTickets({}, { bucket: bucket("slaStatus", "key") }),
  }),

  defineMetric({
    code: "sla.breach_distribution",
    name: "SLA Breaches by Policy",
    description: "Historical SLA breach counts grouped by policy.",
    permission: PERMISSION.SLA,
    visualization: VIZ.BAR,
    timePeriod: TIME_PERIOD.ACTIVATED,
    filters: FILTERS.SLA_RUN,
    chart: { xAxisKey: "label", series: [series("value", "Breaches", UNIT.COUNT, { tone: TONE.NEGATIVE })] },
    resolve: (ctx) => slaRun.fetchBreachesByPolicy(ctx.filters, ctx.tx),
  }),
];
