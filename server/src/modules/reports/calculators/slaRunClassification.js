/**
 * The single definition of SLA run compliance used by every report section.
 *
 * Breached: the run was marked BREACHED, or its business time exceeded the
 *           target.
 * Met:      the run finished (COMPLETED or STOPPED) within a valid target.
 * Eligible: met or breached; running, paused and untracked runs are not
 *           counted in compliance.
 *
 * Compliance, metrics, policy, severity, trend and breach sections previously
 * each re-implemented this rule. Keeping one copy guarantees that their
 * totals reconcile with each other.
 */

const FINISHED_STATUSES = new Set(["COMPLETED", "STOPPED"]);

export function classifyRun(run) {
  const target = Number(run.target_resolution_minutes || 0);
  const elapsed = Number(run.elapsed_business_minutes || 0);
  const hasTarget = target > 0;

  const breached = run.status === "BREACHED" || (hasTarget && elapsed > target);
  const met =
    !breached && FINISHED_STATUSES.has(run.status) && hasTarget && elapsed <= target;

  return Object.freeze({
    target,
    elapsed,
    hasTarget,
    met,
    breached,
    eligible: met || breached,
  });
}

export default Object.freeze({ classifyRun });
