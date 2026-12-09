/**
 * Management: SLA performance (compliance, resolution time, breaches).
 */
import slaRun from "../../queries/slaRun.query.js";
import { backlogRisk, breachMetrics, slaOverview, slaTrend, throughput } from "../datasets.js";
import {
  COMPLIANCE_TARGET,
  FILTERS,
  PERMISSION,
  TIME_PERIOD,
  UNIT,
  VIZ,
  column,
  defineMetric,
  higherIsBetter,
  lowerIsBetter,
  series,
  TONE,
} from "../metricKit.js";

const MET_VS_BREACHED = [
  series("met", "Met", UNIT.COUNT, { tone: TONE.POSITIVE }),
  series("breached", "Breached", UNIT.COUNT, { tone: TONE.NEGATIVE }),
];

/** Common fields of every metric in this catalog. */
const slaMetric = (definition) =>
  defineMetric({
    permission: PERMISSION.SLA,
    timePeriod: TIME_PERIOD.ACTIVATED,
    filters: FILTERS.SLA_RUN,
    ...definition,
  });

const SPI_WEIGHTS = Object.freeze({ slaCompliance: 0.5, backlogHealth: 0.25, throughputHealth: 0.25 });

async function servicePerformanceIndex(ctx) {
  const [overview, backlog, flow] = await Promise.all([
    slaOverview(ctx),
    backlogRisk(ctx),
    throughput(ctx),
  ]);

  const compliance = overview.complianceRate ?? 0;
  const backlogHealth = backlog.backlog
    ? Math.max(0, 100 - (backlog.atRisk / backlog.backlog) * 100)
    : 100;
  const latest = flow.at(-1);
  const throughputHealth = latest?.created
    ? Math.min(100, (latest.resolved / latest.created) * 100)
    : 100;

  const value =
    compliance * SPI_WEIGHTS.slaCompliance +
    backlogHealth * SPI_WEIGHTS.backlogHealth +
    throughputHealth * SPI_WEIGHTS.throughputHealth;

  return {
    value: Number(value.toFixed(2)),
    metadata: {
      methodology: {
        version: "SPI-1.0",
        weights: SPI_WEIGHTS,
        note: "Configurable composite indicator; weights are explicit and must be reviewed with business stakeholders before being treated as an official contractual KPI.",
      },
    },
  };
}

const RESOLUTION_DATA_SOURCE =
  "Historical SLA run records used by the management dashboard, restricted by the selected reporting period and applicable filters.";

export default [
  slaMetric({
    code: "M001",
    name: "Service Performance Index",
    description:
      "A composite score measuring overall service delivery effectiveness using SLA compliance, backlog health, and ticket throughput.",
    visualization: VIZ.KPI,
    unit: UNIT.SCORE,
    filters: FILTERS.TICKET,
    targets: higherIsBetter({ idealValue: 100, maximum: 100 }),
    docs: {
      calculation:
        "SPI = (SLA Compliance × 0.50) + (Backlog Health × 0.25) + (Throughput Health × 0.25). The final score is rounded to two decimal places.",
      interpretation:
        "The Service Performance Index combines three operational indicators into a single score on a nominal 0–100 scale. SLA compliance contributes 50%, backlog health contributes 25%, and ticket throughput contributes 25%. A higher score indicates stronger performance across these dimensions. The score is a management indicator, not a direct percentage of tickets resolved successfully.",
      dataSource:
        "Historical SLA run records, current ticket backlog and at-risk ticket counts, and ticket throughput for the latest available reporting period.",
      belowTarget:
        "Review SLA breaches, inspect the number and proportion of at-risk backlog tickets, and compare tickets created with tickets resolved in the latest available period. Investigate which component is contributing most to the reduced score.",
      aboveTarget:
        "Verify the selected reporting period, eligible SLA run counts, backlog risk classification, and latest-period ticket creation and resolution counts. Confirm that the component values and configured weights reflect actual operational performance.",
    },
    resolve: servicePerformanceIndex,
  }),

  slaMetric({
    code: "M002",
    name: "SLA Compliance %",
    description: "Percentage of eligible SLA runs completed within the configured SLA target.",
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: COMPLIANCE_TARGET,
    docs: {
      calculation: "(SLA runs met / (SLA runs met + SLA runs breached)) × 100",
      interpretation: "The percentage of eligible SLA runs completed within their configured targets.",
      belowTarget:
        "Review breached SLA runs, severity mix, dependency transitions, policy configuration, and business calendar settings.",
      aboveTarget: "Verify the eligible run count and confirm the reporting period and filters are correct.",
    },
    resolve: async (ctx) => {
      const overview = await slaOverview(ctx);
      return {
        value: overview.complianceRate,
        metadata: { numerator: overview.met, denominator: overview.eligible, totalRuns: overview.total },
      };
    },
  }),

  slaMetric({
    code: "M003",
    name: "SLA Compliance Trend",
    description: "Historical SLA compliance trend over the selected reporting period.",
    visualization: VIZ.LINE,
    chart: { xAxisKey: "period", series: [series("complianceRate", "Compliance %", UNIT.PERCENT, { tone: TONE.POSITIVE })] },
    resolve: slaTrend,
  }),

  slaMetric({
    code: "M004",
    name: "SLA Breach Rate",
    description: "Percentage of eligible SLA runs that breached their configured target.",
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: lowerIsBetter({ good: 5, warning: 10, idealValue: 0, minimum: 0, maximum: 10, target: 5 }),
    docs: {
      calculation: "(Breached SLA runs / (SLA runs met + SLA runs breached)) × 100",
      interpretation: "The percentage of eligible SLA runs that exceeded their configured targets.",
      belowTarget:
        "A lower breach rate is generally favorable. Verify that eligible and breached runs are being counted consistently.",
      aboveTarget: "Investigate breached tickets by severity, policy, dependency category, and time period.",
    },
    resolve: async (ctx) => (await slaOverview(ctx)).breachRate,
  }),

  slaMetric({
    code: "M005",
    name: "SLA Breach Trend",
    description: "Historical SLA breach trend over the selected reporting period.",
    visualization: VIZ.LINE,
    chart: { xAxisKey: "period", series: [series("breachRate", "Breach %", UNIT.PERCENT, { tone: TONE.NEGATIVE })] },
    resolve: slaTrend,
  }),

  slaMetric({
    code: "M006",
    name: "Average Resolution Time",
    description:
      "The average time taken to resolve completed SLA runs within the selected reporting period.",
    visualization: VIZ.KPI,
    unit: UNIT.MINUTES,
    targets: lowerIsBetter(),
    docs: {
      calculation:
        "Average Resolution Time = Sum of resolution durations for eligible completed SLA runs / Number of eligible completed SLA runs.",
      interpretation:
        "This metric indicates the average duration required to resolve eligible SLA runs. A lower value generally indicates faster resolution, while a higher value may indicate complex tickets, operational delays, or a small number of unusually long-running cases. Interpret this metric alongside Median Resolution Time and SLA Compliance to understand overall service performance.",
      dataSource: RESOLUTION_DATA_SOURCE,
      belowTarget:
        "Review the reporting period, eligible completed SLA runs, and resolution duration distribution. Compare the average with the median to determine whether a small number of long-running cases are influencing the result.",
      aboveTarget:
        "Investigate tickets with unusually long resolution durations, compare performance across severity levels and departments, and review SLA policies and operational bottlenecks. Confirm that the reporting scope and duration units are consistent.",
    },
    resolve: async (ctx) => (await slaOverview(ctx)).avgResolutionMinutes,
  }),

  slaMetric({
    code: "M007",
    name: "Median Resolution Time",
    description:
      "The median time taken to resolve eligible SLA runs within the selected reporting period.",
    visualization: VIZ.KPI,
    unit: UNIT.MINUTES,
    targets: lowerIsBetter(),
    docs: {
      calculation:
        "Median Resolution Time = The middle resolution duration when eligible completed SLA runs are ordered from shortest to longest. For an even number of runs, the median is the average of the two middle durations.",
      interpretation:
        "This metric represents the typical resolution duration by identifying the midpoint of the eligible resolution-time distribution. Unlike the average, the median is less affected by a small number of unusually long-running cases. A lower median generally indicates faster typical resolution. Compare it with Average Resolution Time to identify potential outliers or a skewed distribution.",
      dataSource: RESOLUTION_DATA_SOURCE,
      belowTarget:
        "Review the reporting period, eligible completed SLA runs, and the distribution of resolution durations. Compare the median with the average to understand typical resolution performance.",
      aboveTarget:
        "Investigate recurring delays affecting typical ticket resolution. Break down resolution durations by severity, department, and applicable SLA policy, and compare the results with Average Resolution Time to distinguish widespread delays from isolated outliers.",
    },
    resolve: async (ctx) => (await slaOverview(ctx)).medianResolutionMinutes,
  }),

  slaMetric({
    code: "M008",
    name: "Resolution Time Variance",
    description: "Distribution of resolution durations across completed SLA runs.",
    visualization: VIZ.HISTOGRAM,
    chart: { xAxisKey: "label", series: [series("value", "Runs")] },
    resolve: async (ctx) => {
      const [data, overview] = await Promise.all([
        slaRun.fetchResolutionDistribution(ctx.filters, ctx.tx),
        slaOverview(ctx),
      ]);
      return { data, metadata: { maximumResolutionMinutes: overview.maxResolutionMinutes } };
    },
  }),

  slaMetric({
    code: "M009",
    name: "Target Achievement Rate",
    description: "Percentage of completed SLA runs that achieved the configured target.",
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    targets: COMPLIANCE_TARGET,
    resolve: async (ctx) => (await slaOverview(ctx)).complianceRate,
  }),

  slaMetric({
    code: "M011",
    name: "Average Breach Duration",
    description:
      "The average duration by which breached SLA runs exceeded their configured resolution targets during the selected reporting period.",
    visualization: VIZ.KPI,
    unit: UNIT.MINUTES,
    targets: lowerIsBetter({ idealValue: 0, minimum: 0 }),
    docs: {
      calculation:
        "Average Breach Duration = Total breach duration across eligible breached SLA runs / Number of eligible breached SLA runs. Breach duration represents the time exceeded beyond the configured SLA target.",
      interpretation:
        "This metric measures the average extent to which breached SLA runs exceeded their configured targets. A lower value generally indicates that SLA breaches are being resolved closer to their deadlines, while a higher value indicates more substantial delays. Interpret this metric alongside SLA Breach Rate and Maximum Breach Duration to distinguish frequent minor breaches from fewer but more severe delays.",
      dataSource:
        "Historical breached SLA run records used by the management dashboard, restricted by the selected reporting period and applicable filters.",
      belowTarget:
        "Review the breached-run population, reporting period, and breach-duration calculation. Identify whether the average is improving and whether breaches are being resolved closer to their configured targets.",
      aboveTarget:
        "Investigate breached tickets with substantial delays. Review severity, SLA policy targets, dependency transitions, business calendars, and operational bottlenecks. Compare average breach duration with maximum breach duration to identify extreme cases.",
    },
    resolve: async (ctx) => (await breachMetrics(ctx)).avgBreachMinutes,
  }),

  slaMetric({
    code: "M012",
    name: "Maximum Breach Duration",
    description:
      "Maximum duration by which breached SLA runs exceeded their configured target.",
    visualization: VIZ.KPI,
    unit: UNIT.MINUTES,
    targets: lowerIsBetter({ idealValue: 0, minimum: 0 }),
    resolve: async (ctx) => (await breachMetrics(ctx)).maxBreachMinutes,
  }),

  slaMetric({
    code: "M014",
    name: "SLA Performance by Severity",
    description: "SLA performance grouped by ticket severity.",
    visualization: VIZ.BAR,
    chart: { xAxisKey: "label", series: MET_VS_BREACHED },
    resolve: (ctx) => slaRun.fetchSlaBySeverity(ctx.filters, ctx.tx),
  }),

  slaMetric({
    code: "M017",
    name: "SLA Performance by Agent",
    description:
      "SLA performance attributed to the current ticket assignee (historical runs do not snapshot the assignee).",
    visualization: VIZ.BAR,
    defaultView: "table",
    chart: { xAxisKey: "label", series: MET_VS_BREACHED },
    table: {
      columns: [
        column("label", "Agent"),
        column("runs", "Runs", UNIT.COUNT),
        column("met", "Met", UNIT.COUNT),
        column("breached", "Breached", UNIT.COUNT),
        column("complianceRate", "Compliance", UNIT.PERCENT),
        column("avgResolutionMinutes", "Avg. resolution", UNIT.MINUTES),
      ],
    },
    resolve: (ctx) => slaRun.fetchSlaByAgent(ctx.filters, ctx.tx),
  }),
];
