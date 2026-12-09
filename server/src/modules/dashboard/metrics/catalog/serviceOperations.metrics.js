/**
 * Management: backlog health, service demand, capacity and risk exposure.
 */
import backlogQuery, { BACKLOG_AT_RISK_DAYS, LONG_RUNNING_TICKET_DAYS } from "../../queries/backlog.query.js";
import demandQuery from "../../queries/demand.query.js";
import slaCurrent from "../../queries/slaCurrent.query.js";
import ticketQuery from "../../queries/ticket.query.js";
import { percent } from "../../queries/sqlFilters.js";
import { backlogRisk, severityExposure, throughput, workload } from "../datasets.js";
import {
  FILTERS,
  PERMISSION,
  TIME_PERIOD,
  UNIT,
  VIZ,
  ZERO_IS_IDEAL,
  column,
  defineMetric,
  series,
  TONE,
} from "../metricKit.js";

const ticketMetric = (definition) =>
  defineMetric({
    permission: PERMISSION.TICKET,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    ...definition,
  });

async function backlogGrowthRate(ctx) {
  const trend = await ctx.once("backlogTrend", () =>
    backlogQuery.fetchBacklogTrend(ctx.filters, ctx.tx),
  );
  const current = trend.at(-1)?.backlog ?? 0;
  const previous = trend.at(-2)?.backlog ?? 0;
  const growthRate = previous > 0 ? percent(current - previous, previous) : current > 0 ? 100 : 0;

  return {
    value: growthRate,
    metadata: {
      currentBacklog: current,
      previousBacklog: previous,
      methodology: "Month-over-month change in month-end backlog.",
    },
  };
}

export default [
  /* ---------------------------- Backlog health ---------------------------- */
  ticketMetric({
    code: "M023",
    name: "Backlog Aging Distribution",
    description: "Distribution of currently open tickets by backlog age.",
    visualization: VIZ.BAR,
    chart: { xAxisKey: "label", orientation: "vertical", series: [series("value", "Tickets")] },
    resolve: (ctx) => backlogQuery.fetchBacklogAging(ctx.filters, ctx.tx),
  }),
  ticketMetric({
    code: "M024",
    name: "Backlog Aging Risk",
    description: `Percentage of the open backlog older than ${BACKLOG_AT_RISK_DAYS} days.`,
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    resolve: async (ctx) => {
      const risk = await backlogRisk(ctx);
      return {
        value: percent(risk.atRisk, risk.backlog) ?? 0,
        metadata: { backlog: risk.backlog, atRisk: risk.atRisk },
      };
    },
  }),
  ticketMetric({
    code: "M025",
    name: "Long-Running Ticket Rate",
    description: `Percentage of the open backlog older than ${LONG_RUNNING_TICKET_DAYS} days.`,
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    resolve: async (ctx) => {
      const risk = await backlogRisk(ctx);
      return percent(risk.longRunning, risk.backlog) ?? 0;
    },
  }),
  ticketMetric({
    code: "M038",
    name: "Backlog Growth Rate",
    description: "Change in month-end backlog between the latest and preceding month.",
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    resolve: backlogGrowthRate,
  }),

  /* ---------------------------- Service demand ---------------------------- */
  ticketMetric({
    code: "M029",
    name: "Service Demand by Category",
    description: "Distribution of service demand across ticket categories (top 20).",
    visualization: VIZ.TREEMAP,
    resolve: (ctx) => demandQuery.fetchDemandByCategory(ctx.filters, ctx.tx),
  }),
  ticketMetric({
    code: "M030",
    name: "Service Demand Trend",
    description: "Tickets created per month over the selected reporting period.",
    visualization: VIZ.LINE,
    chart: { xAxisKey: "period", series: [series("created", "Tickets Created")] },
    resolve: async (ctx) => (await throughput(ctx)).filter((row) => row.created > 0),
  }),
  ticketMetric({
    code: "M032",
    name: "Severity Mix",
    description: "Distribution of tickets across severity levels.",
    visualization: VIZ.DONUT,
    resolve: (ctx) => ticketQuery.fetchSeverityDistribution(ctx.filters, ctx.tx),
  }),
  ticketMetric({
    code: "M037",
    name: "Throughput vs Demand",
    description: "Tickets created vs. tickets resolved or closed, per month.",
    visualization: VIZ.LINE,
    chart: { xAxisKey: "period", series: [series("created", "Demand"), series("resolved", "Resolved", UNIT.COUNT, { tone: TONE.POSITIVE })] },
    resolve: throughput,
  }),
  ticketMetric({
    code: "M033",
    name: "Department Service Performance",
    description: "Ticket volume and SLA performance grouped by department.",
    permission: PERMISSION.SLA,
    timePeriod: TIME_PERIOD.ACTIVATED,
    filters: FILTERS.SLA_RUN,
    visualization: VIZ.BAR,
    defaultView: "table",
    chart: { xAxisKey: "label", series: [series("tickets", "Tickets"), series("breached", "Breached", UNIT.COUNT, { tone: TONE.NEGATIVE })] },
    table: {
      columns: [
        column("label", "Department"),
        column("tickets", "Tickets", UNIT.COUNT),
        column("runs", "SLA runs", UNIT.COUNT),
        column("met", "Met", UNIT.COUNT),
        column("breached", "Breached", UNIT.COUNT),
        column("complianceRate", "Compliance", UNIT.PERCENT),
        column("avgResolutionMinutes", "Avg. resolution", UNIT.MINUTES),
      ],
    },
    resolve: (ctx) => demandQuery.fetchDepartmentPerformance(ctx.filters, ctx.tx),
  }),

  /* ------------------------------- Capacity ------------------------------- */
  ticketMetric({
    code: "M039",
    name: "Service Capacity Utilization",
    description: "Service capacity utilization based on the configured capacity model.",
    timePeriod: TIME_PERIOD.CURRENT,
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    resolve: async (ctx) => ({
      value: null,
      metadata: {
        status: "UNAVAILABLE",
        reason:
          "No configured team capacity model exists in the current schema. The dashboard intentionally does not invent a capacity denominator.",
        totalAssignedOpenTickets: (await workload(ctx)).totalAssignedOpenTickets,
      },
    }),
  }),
  ticketMetric({
    code: "M040",
    name: "Workload Concentration",
    description:
      "Share of open assigned workload held by agents at or above the 90th-percentile workload.",
    timePeriod: TIME_PERIOD.CURRENT,
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    resolve: async (ctx) => {
      const load = await workload(ctx);
      return {
        value: load.topAgentSharePercent,
        metadata: {
          maxAgentWorkload: load.maxAgentWorkload,
          totalAssignedOpenTickets: load.totalAssignedOpenTickets,
        },
      };
    },
  }),

  /* ---------------------------- Risk exposure ----------------------------- */
  ticketMetric({
    code: "M041",
    name: "High-Risk Ticket Exposure",
    description: "Open tickets with Severity 1 or Severity 2.",
    timePeriod: TIME_PERIOD.CURRENT,
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    targets: ZERO_IS_IDEAL,
    resolve: async (ctx) => (await severityExposure(ctx)).highRisk,
  }),
  ticketMetric({
    code: "M042",
    name: "Open Critical Exposure",
    description: "Open tickets with Severity 1 (critical).",
    timePeriod: TIME_PERIOD.CURRENT,
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    targets: ZERO_IS_IDEAL,
    resolve: async (ctx) => (await severityExposure(ctx)).critical,
  }),
  ticketMetric({
    code: "M043",
    name: "SLA Risk Exposure",
    description: "Running SLAs within the risk threshold of their resolution deadline.",
    permission: PERMISSION.SLA,
    timePeriod: TIME_PERIOD.CURRENT,
    filters: FILTERS.SLA_CURRENT,
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    targets: { ...ZERO_IS_IDEAL, maximum: 0 },
    docs: {
      calculation: "Count of running SLA records that meet the configured risk threshold.",
      interpretation: "The number of running SLA records approaching their resolution deadline.",
      belowTarget:
        "Zero is the ideal value. Confirm that active SLA runs and risk thresholds are being evaluated correctly.",
      aboveTarget:
        "Review at-risk tickets, remaining business minutes, severity, owners, and upcoming deadlines.",
    },
    resolve: async (ctx) => {
      const exposure = await slaCurrent.fetchSlaRiskExposure(ctx.filters, ctx.tx);
      return {
        value: exposure.risk,
        metadata: {
          running: exposure.running,
          warningThreshold: "20% of target or 60 business minutes, whichever is greater.",
        },
      };
    },
  }),
];
