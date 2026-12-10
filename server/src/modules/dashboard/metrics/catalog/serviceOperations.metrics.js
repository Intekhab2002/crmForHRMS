/**
 * Backlog health, demand sources, department performance and risk exposure.
 */
import backlogQuery, { BACKLOG_AT_RISK_DAYS, LONG_RUNNING_TICKET_DAYS } from "../../queries/backlog.query.js";
import demandQuery from "../../queries/demand.query.js";
import slaCurrent from "../../queries/slaCurrent.query.js";
import { percent } from "../../queries/sqlFilters.js";
import { backlogRisk, severityExposure, ticketFlow, workload } from "../datasets.js";
import {
  COMPLIANCE_TARGET,
  FILTERS,
  PERMISSION,
  TIME_PERIOD,
  TONE,
  UNIT,
  VIZ,
  ZERO_IS_IDEAL,
  chart,
  column,
  defineMetric,
  expected,
  lowerIsBetter,
  series,
} from "../metricKit.js";

const ticketMetric = ({ docs, ...definition }) =>
  defineMetric({
    permission: PERMISSION.TICKET,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    docs: { dataSource: "Tickets matching the dashboard filters.", ...docs },
    ...definition,
  });

/** Current-state metric: the period is ignored, filters still apply. */
const currentMetric = (definition) =>
  ticketMetric({ timePeriod: TIME_PERIOD.CURRENT, ...definition });

const OPEN_BACKLOG = "Tickets not yet closed, matching the dashboard filters, regardless of creation date.";

/** Change in open backlog from the start to the end of the period. */
async function backlogGrowthRate(ctx) {
  const { rows } = await ticketFlow(ctx);
  const first = rows[0];
  const last = rows.at(-1);
  // Backlog before the first bucket = its closing backlog minus its net inflow.
  const opening = first ? first.backlog - first.created + first.closed : 0;
  const closing = last?.backlog ?? 0;
  const growthRate = opening > 0 ? percent(closing - opening, opening) : closing > 0 ? 100 : 0;

  return { value: growthRate, metadata: { openingBacklog: opening, closingBacklog: closing } };
}

export default [
  /* ---------------------------- Backlog health ---------------------------- */
  ticketMetric({
    code: "M023",
    name: "Backlog Aging",
    description: "Open tickets grouped by how long they have been open.",
    visualization: VIZ.BAR,
    targets: expected({
      idealValue: `Most open tickets younger than ${BACKLOG_AT_RISK_DAYS} days; none in 30d+`,
      minimum: 0,
      maximum: "Open backlog (per bucket)",
    }),
    docs: {
      calculation: "Count of open tickets per age bucket (<1d, 1–3d, 3–7d, 7–14d, 14–30d, 30d+), age = now − creation time.",
      interpretation: "Whether the backlog is fresh or stale. Bars on the right are tickets at risk of being forgotten.",
      aboveTarget: "Work the oldest buckets first and check why those tickets are stuck.",
    },
    chart: chart({ series: [series("value", "Tickets")], orientation: "vertical" }),
    resolve: (ctx) => backlogQuery.fetchBacklogAging(ctx.filters, ctx.tx),
  }),
  ticketMetric({
    code: "M024",
    name: "Backlog Aging Risk",
    description: `Share of the open backlog older than ${BACKLOG_AT_RISK_DAYS} days.`,
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: lowerIsBetter({ good: 10, warning: 25, idealValue: 0, minimum: 0, maximum: 100, target: 10 }),
    docs: {
      calculation: `Open tickets older than ${BACKLOG_AT_RISK_DAYS} days ÷ open tickets × 100.`,
      interpretation: "How much of the backlog is getting old. Feeds the Backlog health part of the Service Performance Index.",
      aboveTarget: "Review the aging chart and the oldest tickets; escalate or close stale ones.",
    },
    resolve: async (ctx) => {
      const risk = await backlogRisk(ctx);
      return { value: percent(risk.atRisk, risk.backlog) ?? 0, metadata: { backlog: risk.backlog, atRisk: risk.atRisk } };
    },
  }),
  ticketMetric({
    code: "M025",
    name: "Long-Running Ticket Rate",
    description: `Share of the open backlog older than ${LONG_RUNNING_TICKET_DAYS} days.`,
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: lowerIsBetter({ good: 5, warning: 15, idealValue: 0, minimum: 0, maximum: 100, target: 5 }),
    docs: {
      calculation: `Open tickets older than ${LONG_RUNNING_TICKET_DAYS} days ÷ open tickets × 100.`,
      interpretation: "Tickets that have been open far too long; usually blocked or forgotten.",
      aboveTarget: "Review each long-running ticket for a blocker or an owner change.",
    },
    resolve: async (ctx) => {
      const risk = await backlogRisk(ctx);
      return percent(risk.longRunning, risk.backlog) ?? 0;
    },
  }),
  ticketMetric({
    code: "M038",
    name: "Backlog Growth",
    description: "Change in open backlog across the reporting period.",
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: lowerIsBetter({ good: 0, warning: 10, idealValue: "0 or negative (shrinking)", minimum: -100, maximum: "No upper limit", target: 0 }),
    docs: {
      calculation: "(Open backlog at the end of the period − open backlog at its start) ÷ open backlog at its start × 100.",
      interpretation: "Positive: the backlog grew because demand outpaced closures. Negative: it is being worked down.",
      dataSource: "Ticket flow (created, closed and reopened tickets) over the reporting period.",
      aboveTarget: "Compare demand and closures in Demand, Closures & Backlog to see when the gap opened.",
    },
    resolve: backlogGrowthRate,
  }),

  /* ---------------------------- Service demand ---------------------------- */
  ticketMetric({
    code: "M029",
    name: "Demand by Category",
    description: "Where tickets come from: the top 20 ticket categories.",
    visualization: VIZ.TREEMAP,
    targets: expected({ idealValue: "No single category dominating unexpectedly", minimum: 0, maximum: "Total tickets" }),
    docs: {
      calculation: "Count of tickets in scope per category (top 20); larger tiles are larger categories.",
      interpretation: "The main sources of demand. A category that suddenly grows is a candidate for root-cause work or self-service.",
    },
    resolve: (ctx) => demandQuery.fetchDemandByCategory(ctx.filters, ctx.tx),
  }),
  ticketMetric({
    code: "M033",
    name: "Department Performance",
    description: "Ticket volume and SLA outcomes per department.",
    permission: PERMISSION.SLA,
    timePeriod: TIME_PERIOD.ACTIVATED,
    filters: FILTERS.SLA_RUN,
    visualization: VIZ.BAR,
    targets: expected({
      idealValue: `Every department at or above ${COMPLIANCE_TARGET.target}% compliance`,
      minimum: 0,
      maximum: "Total tickets (per department)",
    }),
    docs: {
      calculation: "Per department: tickets created, SLA runs met and breached, compliance and average resolution time.",
      interpretation: "Which departments generate the most work and which struggle to meet SLAs. The red segment shows breaches.",
      dataSource: "Tickets created and SLA runs activated in the period.",
      belowTarget: "Review the departments with the largest breached share.",
    },
    chart: chart({
      series: [
        series("met", "Met", UNIT.COUNT, { tone: TONE.POSITIVE }),
        series("breached", "Breached", UNIT.COUNT, { tone: TONE.NEGATIVE }),
      ],
      stacked: true,
    }),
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
  currentMetric({
    code: "M040",
    name: "Workload Concentration",
    description: "Share of open assigned work held by the most loaded agents (top 10%).",
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: lowerIsBetter({ good: 20, warning: 35, idealValue: 10, minimum: 0, maximum: 100, target: 20 }),
    docs: {
      calculation: "Open assigned tickets held by agents at or above the 90th-percentile workload ÷ all open assigned tickets × 100.",
      interpretation: "How evenly work is spread. With an even spread the top 10% of agents hold about 10% of the work.",
      dataSource: OPEN_BACKLOG,
      aboveTarget: "Rebalance using Tickets per Agent.",
    },
    resolve: async (ctx) => {
      const load = await workload(ctx);
      return {
        value: load.topAgentSharePercent,
        metadata: { maxAgentWorkload: load.maxAgentWorkload, totalAssignedOpenTickets: load.totalAssignedOpenTickets },
      };
    },
  }),

  /* ---------------------------- Risk exposure ----------------------------- */
  currentMetric({
    code: "M041",
    name: "High-Risk Exposure",
    description: "Open tickets with Severity 1 or Severity 2.",
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    targets: ZERO_IS_IDEAL,
    docs: {
      calculation: "Count of open tickets whose severity is Severity 1 or Severity 2.",
      interpretation: "High-impact work still unresolved.",
      dataSource: OPEN_BACKLOG,
      aboveTarget: "Make sure each one has an owner and a recent update.",
    },
    resolve: async (ctx) => (await severityExposure(ctx)).highRisk,
  }),
  currentMetric({
    code: "M042",
    name: "Critical Exposure",
    description: "Open tickets with Severity 1 (critical).",
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    targets: ZERO_IS_IDEAL,
    docs: {
      calculation: "Count of open tickets whose severity is Severity 1.",
      interpretation: "Critical incidents still open; each deserves management attention.",
      dataSource: OPEN_BACKLOG,
      aboveTarget: "Confirm escalation and communication for every critical ticket.",
    },
    resolve: async (ctx) => (await severityExposure(ctx)).critical,
  }),
  currentMetric({
    code: "M043",
    name: "SLA Risk Exposure",
    description: "Running SLAs close to their resolution deadline.",
    permission: PERMISSION.SLA,
    filters: FILTERS.SLA_CURRENT,
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    targets: ZERO_IS_IDEAL,
    docs: {
      calculation: "Count of running SLAs whose remaining business time is at most 20% of the target or 60 minutes, whichever is greater.",
      interpretation: "Breaches about to happen. Unlike breach metrics, these can still be prevented.",
      dataSource: "Current SLA state of tickets matching the dashboard filters.",
      aboveTarget: "Act now: prioritise these tickets by remaining time.",
    },
    resolve: async (ctx) => {
      const exposure = await slaCurrent.fetchSlaRiskExposure(ctx.filters, ctx.tx);
      return { value: exposure.risk, metadata: { running: exposure.running } };
    },
  }),
];
