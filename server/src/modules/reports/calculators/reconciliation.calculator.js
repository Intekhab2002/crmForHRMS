import { EXCEPTION_CODE } from "../reports.constants.js";
import { runKeyOf } from "../utils/runKey.js";
import { segmentConsumedSeconds } from "../utils/segments.js";

const TERMINAL_STATUSES = new Set(["COMPLETED", "STOPPED", "BREACHED"]);

function countExceptions(exceptions) {
  const counts = new Map();
  for (const row of exceptions) {
    counts.set(row.code, (counts.get(row.code) || 0) + 1);
  }
  return (code) => counts.get(code) || 0;
}

function zeroCheck(code, actual) {
  return { code, expected: 0, actual, pass: actual === 0 };
}

/**
 * Integrity checks that must all pass before a report can be finalized.
 * Every check is linear in the size of the dataset.
 */
export function reconcile({
  runs,
  compliance,
  exceptions = [],
  segments = [],
  breachEpisodes = [],
}) {
  const exceptionCount = countExceptions(exceptions);

  const negativeConsumedSegments = segments.filter((row) => {
    const seconds = segmentConsumedSeconds(row);
    return !Number.isFinite(seconds) || seconds < 0;
  }).length;

  const invalidTargets = runs.filter((row) => {
    const target = Number(row.target_resolution_minutes);
    return TERMINAL_STATUSES.has(row.status) && (!Number.isFinite(target) || target < 1);
  }).length;

  const scopedRunKeys = new Set(runs.map(runKeyOf));
  const outOfScopeEpisodes = breachEpisodes.filter(
    (episode) => !scopedRunKeys.has(runKeyOf(episode)),
  ).length;

  const eligibleActual = compliance.metRuns + compliance.breachedRuns;

  const checks = [
    {
      code: "ELIGIBLE_RECONCILIATION",
      expected: compliance.eligibleRuns,
      actual: eligibleActual,
      pass: compliance.eligibleRuns === eligibleActual,
    },
    zeroCheck("NON_NEGATIVE_CONSUMED", negativeConsumedSegments),
    zeroCheck("VALID_TARGETS", invalidTargets),
    zeroCheck("POLICY_SNAPSHOT", exceptionCount(EXCEPTION_CODE.MISSING_POLICY_SNAPSHOT)),
    zeroCheck("SEGMENT_SEQUENCE", exceptionCount(EXCEPTION_CODE.INVALID_SEGMENT)),
    zeroCheck("RUNTIME_INTEGRITY", exceptionCount(EXCEPTION_CODE.INVALID_RUNTIME)),
    zeroCheck(
      "BREACH_EPISODE_INTEGRITY",
      exceptionCount(EXCEPTION_CODE.INVALID_BREACH_EPISODE),
    ),
    zeroCheck("BREACH_EPISODE_SCOPE", outOfScopeEpisodes),
  ];

  return {
    status: checks.every((check) => check.pass) ? "PASS" : "FAIL",
    checks,
    runCount: runs.length,
    segmentCount: segments.length,
    breachEpisodeCount: breachEpisodes.length,
    exceptionCount: exceptions.length,
  };
}

export default Object.freeze({ reconcile });
