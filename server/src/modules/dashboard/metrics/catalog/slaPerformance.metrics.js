/**
 * SLA performance from the SLA run history: compliance, resolution time and
 * breaches. Runs are scoped by their activation time, so these metrics do
 * not drill into the ticket list (which filters on ticket creation).
 */
import slaRun from "../../queries/slaRun.query.js";
import { backlogRisk, breachMetrics, slaOverview, slaTrend, ticketFlow } from "../datasets.js";
import {
  AXIS,
  COMPLIANCE_TARGET,
  FILTERS,
  MARK,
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
  higherIsBetter,
  lowerIsBetter,
  referenceLine,
  series,
} from "../metricKit.js";

const MET = series("met", "Met", UNIT.COUNT, { tone: TONE.POSITIVE, mark: MARK.BAR });
const BREACHED = series("breached", "Breached", UNIT.COUNT, { tone: TONE.NEGATIVE, mark: MARK.BAR });
const COMPLIANCE_LINE = series("complianceRate", "Compliance %", UNIT.PERCENT, {
  tone: TONE.PRIMARY,
  mark: MARK.LINE,
  axis: AXIS.RIGHT,
});
const TARGET_LINE = referenceLine(COMPLIANCE_TARGET.target, `Target ${COMPLIANCE_TARGET.target}%`, { axis: AXIS.RIGHT });

/** Met / breached / compliance table for any grouping. */
const complianceColumns = (groupHeader) => [
  column("label", groupHeader),
  column("runs", "Runs", UNIT.COUNT),
  column("met", "Met", UNIT.COUNT),
  column("breached", "Breached", UNIT.COUNT),
  column("complianceRate", "Compliance", UNIT.PERCENT),
  column("avgResolutionMinutes", "Avg. resolution", UNIT.MINUTES),
];

const RUNS_SOURCE =
  "SLA run history activated in the selected reporting period, restricted by the ticket and SLA filters.";

const RESOLUTION_EXPECTATION = lowerIsBetter({
  idealValue: "Well below the SLA resolution target",
  minimum: 0,
  maximum: "The SLA resolution target",
});

const COMPARE_GROUPS = expected({
  idealValue: `Every group at or above ${COMPLIANCE_TARGET.target}% compliance`,
  minimum: 0,
  maximum: 100,
});

/** Common fields of every metric in this catalog. */
const slaMetric = ({ docs, ...definition }) =>
  defineMetric({
    permission: PERMISSION.SLA,
    timePeriod: TIME_PERIOD.ACTIVATED,
    filters: FILTERS.SLA_RUN,
    docs: { dataSource: RUNS_SOURCE, ...docs },
    ...definition,
  });

/* ---------------------------------------------------------------------------
 * Service Performance Index
 * ------------------------------------------------------------------------- */

const SPI_WEIGHTS = Object.freeze({ slaCompliance: 0.5, backlogHealth: 0.25, throughputHealth: 0.25 });

async function servicePerformanceIndex(ctx) {
  const [overview, backlog, flow] = await Promise.all([slaOverview(ctx), backlogRisk(ctx), ticketFlow(ctx)]);

  const totals = flow.rows.reduce(
    (sum, row) => ({ created: sum.created + row.created, closed: sum.closed + row.closed }),
    { created: 0, closed: 0 },
  );
  const components = {
    slaCompliance: overview.complianceRate ?? 0,
    backlogHealth: backlog.backlog ? Math.max(0, 100 - (backlog.atRisk / backlog.backlog) * 100) : 100,
    throughputHealth: totals.created ? Math.min(100, (totals.closed / totals.created) * 100) : 100,
  };
  const value = Object.entries(SPI_WEIGHTS).reduce((sum, [key, weight]) => sum + components[key] * weight, 0);

  return {
    value: Number(value.toFixed(2)),
    metadata: {
      components: Object.fromEntries(Object.entries(components).map(([key, v]) => [key, Number(v.toFixed(2))])),
      methodology: { version: "SPI-1.1", weights: SPI_WEIGHTS },
    },
  };
}

export default [
  slaMetric({
    code: "M001",
    name: "Service Performance Index",
    description: "Composite 0–100 score of SLA compliance, backlog health and throughput.",
    visualization: VIZ.KPI,
    unit: UNIT.SCORE,
    filters: FILTERS.TICKET,
    targets: higherIsBetter({ good: 85, warning: 70, idealValue: 100, minimum: 0, maximum: 100, target: 85 }),
    docs: {
      calculation:
        "SPI = SLA compliance × 0.50 + Backlog health × 0.25 + Throughput health × 0.25, where Backlog health = 100 − % of open backlog older than the at-risk age, and Throughput health = tickets closed ÷ tickets created in the period × 100 (capped at 100).",
      interpretation:
        "One number for overall service health. It is a management indicator: when it drops, look at the three components (SLA Compliance, Backlog Aging Risk, Demand vs Closures) to find the cause.",
      dataSource: "SLA run history, the open backlog and ticket flow for the reporting period.",
      belowTarget: "Find the weakest component: SLA breaches, an aging backlog or closures lagging behind demand.",
      aboveTarget: "Healthy service. Keep the weights under review with stakeholders before using the score contractually.",
    },
    resolve: servicePerformanceIndex,
  }),

  slaMetric({
    code: "M002",
    name: "SLA Compliance",
    description: "Share of completed SLA runs that met their resolution target.",
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: COMPLIANCE_TARGET,
    docs: {
      calculation: "Runs met ÷ (runs met + runs breached) × 100. Runs still running or paused are not counted.",
      interpretation: "The headline SLA outcome: how often resolution commitments are kept.",
      belowTarget: "Review breached runs by severity, policy and agent; check policy targets and business calendars.",
      aboveTarget: "Commitments are being met. Verify the number of eligible runs is large enough to be meaningful.",
    },
    resolve: async (ctx) => {
      const overview = await slaOverview(ctx);
      return {
        value: overview.complianceRate,
        metadata: {
          numerator: overview.met,
          denominator: overview.eligible,
          totalRuns: overview.total,
          basis: `${overview.met} met of ${overview.eligible} eligible SLA runs`,
        },
      };
    },
  }),

  slaMetric({
    code: "M003",
    name: "SLA Outcome Trend",
    description: "SLA runs met and breached per period, with the compliance rate against its target.",
    visualization: VIZ.COMBO,
    targets: COMPLIANCE_TARGET,
    docs: {
      calculation:
        "Per time bucket of run activation: runs met, runs breached (stacked bars) and compliance = met ÷ (met + breached) × 100 (line, right axis). The dashed line is the compliance target.",
      interpretation:
        "Volume and quality together: the bars show how many commitments were due and how many were missed; the line shows whether compliance is above target and which way it is moving.",
      belowTarget: "Look at the periods where the line drops below target and the red segment grows; compare with demand in those periods.",
      aboveTarget: "Compliance consistently above target.",
    },
    chart: chart({ xAxisKey: "period", series: [MET, BREACHED, COMPLIANCE_LINE], stacked: true, referenceLines: [TARGET_LINE] }),
    table: {
      columns: [
        column("period", "Period", "date"),
        column("met", "Met", UNIT.COUNT),
        column("breached", "Breached", UNIT.COUNT),
        column("complianceRate", "Compliance", UNIT.PERCENT),
      ],
    },
    resolve: async (ctx) => {
      const { granularity, rows } = await slaTrend(ctx);
      return { data: rows, metadata: { granularity } };
    },
  }),

  slaMetric({
    code: "M004",
    name: "SLA Breach Rate",
    description: "Share of completed SLA runs that missed their resolution target.",
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: lowerIsBetter({ good: 5, warning: 10, idealValue: 0, minimum: 0, maximum: 100, target: 5 }),
    docs: {
      calculation: "Runs breached ÷ (runs met + runs breached) × 100. Equals 100 − SLA Compliance.",
      interpretation: "How often commitments are missed.",
      belowTarget: "Breaches are rare. Keep monitoring at-risk SLAs.",
      aboveTarget: "Investigate breached runs by severity, policy, department and agent.",
    },
    resolve: async (ctx) => (await slaOverview(ctx)).breachRate,
  }),

  slaMetric({
    code: "M010",
    name: "Breached SLA Runs",
    description: "Number of SLA runs that missed their resolution target.",
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    targets: ZERO_IS_IDEAL,
    docs: {
      calculation: "Count of SLA runs activated in the period that breached (still breached, or resolved after the target).",
      interpretation: "The absolute number of missed commitments, which the breach rate can hide when volume is high.",
      aboveTarget: "Review each breach for its root cause; repeated causes point to policy or staffing issues.",
    },
    resolve: async (ctx) => (await slaOverview(ctx)).breached,
  }),

  slaMetric({
    code: "M006",
    name: "Average Resolution Time",
    description: "Mean business time to resolve completed SLA runs.",
    visualization: VIZ.KPI,
    unit: UNIT.MINUTES,
    targets: RESOLUTION_EXPECTATION,
    docs: {
      calculation: "Sum of business minutes elapsed on completed runs ÷ number of completed runs.",
      interpretation:
        "Typical effort to resolve, sensitive to a few very long cases. Compare with the median: an average far above the median means outliers.",
      belowTarget: "Fast resolution. Confirm runs are not being closed prematurely.",
      aboveTarget: "Check the resolution time distribution for outliers and break down by severity and department.",
    },
    resolve: async (ctx) => (await slaOverview(ctx)).avgResolutionMinutes,
  }),

  slaMetric({
    code: "M007",
    name: "Median Resolution Time",
    description: "Middle business time to resolve completed SLA runs.",
    visualization: VIZ.KPI,
    unit: UNIT.MINUTES,
    targets: RESOLUTION_EXPECTATION,
    docs: {
      calculation: "The middle value of business minutes elapsed when completed runs are ordered from fastest to slowest.",
      interpretation: "The resolution time of a typical ticket, unaffected by a few extreme cases.",
      belowTarget: "Typical tickets are resolved quickly.",
      aboveTarget: "Delays are widespread, not just outliers: review staffing and process bottlenecks.",
    },
    resolve: async (ctx) => (await slaOverview(ctx)).medianResolutionMinutes,
  }),

  slaMetric({
    code: "M008",
    name: "Resolution Time Distribution",
    description: "Completed SLA runs grouped by how long they took to resolve.",
    visualization: VIZ.HISTOGRAM,
    targets: expected({
      idealValue: "Most runs in the shortest buckets, few in 3d+",
      minimum: 0,
      maximum: "Total completed runs (per bucket)",
    }),
    docs: {
      calculation: "Count of completed runs per business-time bucket (<60m, 1–4h, 4–8h, 8–24h, 1–3d, 3d+).",
      interpretation: "The shape of resolution performance: a long right tail means some tickets take far longer than the rest.",
      aboveTarget: "Investigate the runs in the slowest buckets.",
    },
    chart: chart({ series: [series("value", "Runs")] }),
    resolve: async (ctx) => {
      const [data, overview] = await Promise.all([
        slaRun.fetchResolutionDistribution(ctx.filters, ctx.tx),
        slaOverview(ctx),
      ]);
      return { data, metadata: { maximumResolutionMinutes: overview.maxResolutionMinutes } };
    },
  }),

  slaMetric({
    code: "M011",
    name: "Average Breach Duration",
    description: "How far, on average, breached runs overran their target.",
    visualization: VIZ.KPI,
    unit: UNIT.MINUTES,
    targets: ZERO_IS_IDEAL,
    docs: {
      calculation: "Mean of (business minutes elapsed − target minutes) over breached runs.",
      interpretation:
        "The severity of a typical breach. Many small overruns suggest targets slightly too tight; few large overruns suggest stuck tickets.",
      aboveTarget: "Compare with Maximum Breach Duration and review the longest overruns.",
    },
    resolve: async (ctx) => (await breachMetrics(ctx)).avgBreachMinutes,
  }),

  slaMetric({
    code: "M012",
    name: "Maximum Breach Duration",
    description: "The largest overrun of any breached run.",
    visualization: VIZ.KPI,
    unit: UNIT.MINUTES,
    targets: ZERO_IS_IDEAL,
    docs: {
      calculation: "Maximum of (business minutes elapsed − target minutes) over breached runs.",
      interpretation: "The worst single breach in the period; an audit flag for tickets that were left behind.",
      aboveTarget: "Review the ticket behind the maximum and why it was not escalated.",
    },
    resolve: async (ctx) => (await breachMetrics(ctx)).maxBreachMinutes,
  }),

  slaMetric({
    code: "M014",
    name: "SLA Performance by Severity",
    description: "SLA runs met and breached for each severity.",
    visualization: VIZ.BAR,
    targets: COMPARE_GROUPS,
    docs: {
      calculation: "For severity-based policies: runs met and breached per severity (from the policy snapshot at activation).",
      interpretation: "Whether high-severity commitments are kept as well as low-severity ones. Breaches at the top severities matter most.",
      belowTarget: "Review targets and staffing for the severities with the largest red segment.",
    },
    chart: chart({ series: [MET, BREACHED], stacked: true }),
    table: { columns: complianceColumns("Severity").filter((item) => item.field !== "avgResolutionMinutes") },
    resolve: (ctx) => slaRun.fetchSlaBySeverity(ctx.filters, ctx.tx),
  }),

  slaMetric({
    code: "M015",
    name: "SLA Performance by Policy",
    description: "SLA runs met and breached for each SLA policy.",
    visualization: VIZ.BAR,
    targets: COMPARE_GROUPS,
    docs: {
      calculation: "Runs met and breached per SLA policy, with compliance and average resolution time.",
      interpretation: "Which commitments are hardest to keep. A policy with many breaches may have an unrealistic target or calendar.",
      belowTarget: "Review the target, business calendar and pause rules of the weakest policies.",
    },
    chart: chart({ series: [MET, BREACHED], stacked: true }),
    table: { columns: complianceColumns("Policy") },
    resolve: (ctx) => slaRun.fetchSlaByPolicy(ctx.filters, ctx.tx),
  }),

  slaMetric({
    code: "M017",
    name: "SLA Performance by Agent",
    description: "SLA runs met and breached per current ticket assignee.",
    visualization: VIZ.BAR,
    defaultView: "table",
    targets: COMPARE_GROUPS,
    docs: {
      calculation:
        "Runs met and breached grouped by the ticket's current assignee (run history does not record past assignees). Top 25 agents by runs.",
      interpretation: "Where SLA outcomes differ between agents; read together with workload before drawing conclusions about individuals.",
      belowTarget: "Check workload and ticket mix of agents with low compliance before acting.",
    },
    chart: chart({ series: [MET, BREACHED], stacked: true }),
    table: { columns: complianceColumns("Agent") },
    resolve: (ctx) => slaRun.fetchSlaByAgent(ctx.filters, ctx.tx),
  }),
];
