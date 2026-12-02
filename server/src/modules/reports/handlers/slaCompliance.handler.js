import { slaComplianceDefinition } from "../definitions/slaCompliance.definition.js";
import { listRuns } from "../queries/reportRun.query.js";
import { fetchSegments } from "../queries/slaAuditEvidence.query.js";
import { fetchBreachEpisodes } from "../queries/slaBreachEpisode.query.js";
import { buildSeverityPerformance } from "../queries/slaSeverity.query.js";
import { buildPolicyPerformance } from "../queries/slaPolicy.query.js";
import { buildExceptions } from "../queries/slaException.query.js";
import { buildMonthlyTrend } from "../queries/slaTrend.query.js";
import { buildBreachAnalysis } from "../queries/slaBreach.query.js";
import { calculateCompliance } from "../calculators/slaCompliance.calculator.js";
import { calculateMetrics } from "../calculators/slaMetrics.calculator.js";
import { reconcile } from "../calculators/reconciliation.calculator.js";
import { REPORT_ERROR_CODES } from "../reports.constants.js";
import { requireCutoffTime, runKeyOf } from "../utils/runKey.js";
import { effectiveSegmentAtCutoff, groupSegmentsByRun } from "../utils/segments.js";
import { assertWithinRowLimit, countTickets, previewHeader } from "./handler.utils.js";

/**
 * Keeps runs whose effective severity at the cut-off is one of the requested
 * keys. Works on the already loaded segments: no extra query.
 */
export function applySeverityFilter(runs, segments, input) {
  if (!input.severityKeys?.length) return { runs, segments };

  const cutoffTime = requireCutoffTime(input.dataCutoff);
  const wanted = new Set(input.severityKeys);
  const segmentsByRun = groupSegmentsByRun(segments);
  const kept = new Set();

  for (const run of runs) {
    const key = runKeyOf(run);
    const effective = effectiveSegmentAtCutoff(segmentsByRun.get(key), cutoffTime);
    if (effective && wanted.has(effective.duration_value_key)) kept.add(key);
  }

  return {
    runs: runs.filter((run) => kept.has(runKeyOf(run))),
    segments: segments.filter((segment) => kept.has(runKeyOf(segment))),
  };
}

/** Pure part of the dataset: every section computed from loaded rows. */
export function assembleComplianceDataset({ runs, segments, breachEpisodes }, input) {
  const compliance = calculateCompliance(runs);
  const exceptions = buildExceptions(runs, segments, breachEpisodes, input.dataCutoff);

  return {
    runs,
    segments,
    breachEpisodes,
    compliance,
    metrics: calculateMetrics(runs),
    policyPerformance: buildPolicyPerformance(runs),
    severityPerformance: buildSeverityPerformance({
      runs,
      segments,
      breachEpisodes,
      dataCutoff: input.dataCutoff,
    }),
    breachAnalysis: buildBreachAnalysis(runs, breachEpisodes, input.dataCutoff),
    exceptions,
    trend: buildMonthlyTrend(runs, input.timezone),
    reconciliation: reconcile({ runs, compliance, exceptions, segments, breachEpisodes }),
    scope: { ticketCount: countTickets(runs, (run) => run.ticket_id) },
  };
}

/** Three queries in total: runs, segments, breach episodes. */
export async function buildComplianceDataset(input, tx = null) {
  const scopedRuns = await listRuns(input, tx);
  assertWithinRowLimit(scopedRuns.length);

  const scopedSegments = await fetchSegments(scopedRuns, input.dataCutoff, tx);
  const { runs, segments } = applySeverityFilter(scopedRuns, scopedSegments, input);
  const breachEpisodes = await fetchBreachEpisodes(runs, input.dataCutoff, tx);

  return assembleComplianceDataset({ runs, segments, breachEpisodes }, input);
}

function countByCode(rows) {
  const counts = {};
  for (const row of rows) counts[row.code] = (counts[row.code] || 0) + 1;
  return counts;
}

const formatRate = (rate) => (rate == null ? "—" : `${Number(rate).toFixed(2)}%`);

export const slaComplianceHandler = Object.freeze({
  definition: slaComplianceDefinition,
  buildDataset: buildComplianceDataset,
  getRecordCount: (dataset) => dataset.runs.length,

  getGenerationEligibility(dataset) {
    const passed = dataset.reconciliation?.status === "PASS";
    return {
      canGenerate: passed,
      reason: passed
        ? null
        : "Report reconciliation failed. The report cannot be finalized.",
      errorCode: REPORT_ERROR_CODES.RECONCILIATION_FAILED,
    };
  },

  buildPreview(dataset, input, definition) {
    const { compliance, reconciliation, exceptions, runs } = dataset;

    return {
      ...previewHeader(definition, input, runs.length),
      ...compliance,
      compliance: compliance.complianceRate,
      reconciliation: reconciliation.status,
      exceptions: exceptions.length,
      exceptionBreakdown: countByCode(exceptions),
      previewCards: [
        { label: "SLA Runs", value: runs.length },
        { label: "Eligible", value: compliance.eligibleRuns },
        { label: "Met", value: compliance.metRuns },
        { label: "Breached", value: compliance.breachedRuns },
        { label: "Running", value: compliance.runningRuns },
        { label: "Paused", value: compliance.pausedRuns },
        { label: "Compliance", value: formatRate(compliance.complianceRate) },
        { label: "Reconciliation", value: reconciliation.status },
      ],
    };
  },
});

export default slaComplianceHandler;
