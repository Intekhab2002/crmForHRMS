/**
 * Historical SLA performance, computed from `ticket_sla_run_history`.
 *
 * Every query reads from the `scoped_runs` CTE so SLA filters (period on
 * activation, policy, status) and ticket filters apply consistently.
 */
import {
  SqlParams,
  granularityFor,
  percent,
  periodBucket,
  run,
  runBreached,
  runMet,
  runResolved,
  scopedRunsCte,
  toNumber,
  userDisplayName,
  withCompliance,
} from "./sqlFilters.js";

const MEDIAN = (expression) => `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${expression})`;
const OVERRUN = "GREATEST(r.elapsed_business_minutes - r.target_resolution_minutes, 0)";

async function queryRuns(filters, tx, buildSql) {
  const params = new SqlParams();
  const cte = scopedRunsCte(filters, params);
  return run(tx, `WITH ${cte} ${buildSql(params)}`, params.values);
}

export async function fetchSlaOverview(filters, tx = null) {
  const { rows } = await queryRuns(filters, tx, () => `
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE ${runMet()})::int AS met,
      COUNT(*) FILTER (WHERE ${runBreached()})::int AS breached,
      AVG(r.elapsed_business_minutes) FILTER (WHERE ${runResolved()}) AS avg_resolution,
      ${MEDIAN("r.elapsed_business_minutes")} FILTER (WHERE ${runResolved()}) AS median_resolution,
      MAX(r.elapsed_business_minutes) FILTER (WHERE ${runResolved()}) AS max_resolution
    FROM scoped_runs r
  `);

  const row = rows[0] ?? {};
  const compliance = withCompliance(row);
  const eligible = compliance.met + compliance.breached;

  return {
    total: Number(row.total || 0),
    ...compliance,
    eligible,
    breachRate: percent(compliance.breached, eligible),
    avgResolutionMinutes: toNumber(row.avg_resolution),
    medianResolutionMinutes: toNumber(row.median_resolution),
    maxResolutionMinutes: toNumber(row.max_resolution),
  };
}

/**
 * Met / breached runs and compliance per time bucket (bucket size from the
 * period length, see `granularityFor`).
 */
export async function fetchSlaTrend(filters, tx = null) {
  const granularity = granularityFor(filters);
  const { rows } = await queryRuns(filters, tx, () => `
    SELECT
      ${periodBucket(granularity, "r.activated_at")} AS period,
      COUNT(*) FILTER (WHERE ${runMet()})::int AS met,
      COUNT(*) FILTER (WHERE ${runBreached()})::int AS breached
    FROM scoped_runs r
    GROUP BY 1
    ORDER BY 1
  `);

  return {
    granularity,
    rows: rows.map((row) => {
      const { met, breached, complianceRate } = withCompliance(row);
      return {
        period: row.period,
        met,
        breached,
        eligible: met + breached,
        complianceRate,
        breachRate: percent(breached, met + breached),
      };
    }),
  };
}

/** How far breached runs overran their target (minutes). */
export async function fetchBreachMetrics(filters, tx = null) {
  const breachedWithTarget = "r.status = 'BREACHED' AND r.target_resolution_minutes IS NOT NULL";
  const { rows } = await queryRuns(filters, tx, () => `
    SELECT
      COUNT(*) FILTER (WHERE r.status = 'BREACHED')::int AS breaches,
      AVG(${OVERRUN}) FILTER (WHERE ${breachedWithTarget}) AS avg_breach,
      MAX(${OVERRUN}) FILTER (WHERE ${breachedWithTarget}) AS max_breach
    FROM scoped_runs r
  `);

  const row = rows[0] ?? {};
  return {
    breaches: Number(row.breaches || 0),
    avgBreachMinutes: toNumber(row.avg_breach),
    maxBreachMinutes: toNumber(row.max_breach),
  };
}

/** Runs of severity-driven policies, grouped by the severity in the snapshot. */
export async function fetchSlaBySeverity(filters, tx = null) {
  const severityKey = "NULLIF(r.policy_snapshot->'rule'->>'fieldValueKey', '')";
  const { rows } = await queryRuns(filters, tx, () => `
    SELECT
      COALESCE(${severityKey}, 'UNKNOWN') AS key,
      COALESCE(NULLIF(sev.name, ''), ${severityKey}, 'Unknown') AS label,
      COUNT(*)::int AS runs,
      COUNT(*) FILTER (WHERE ${runMet()})::int AS met,
      COUNT(*) FILTER (WHERE ${runBreached()})::int AS breached,
      AVG(r.target_resolution_minutes) AS avg_target,
      AVG(r.elapsed_business_minutes) FILTER (WHERE ${runResolved()}) AS avg_consumed
    FROM scoped_runs r
    LEFT JOIN ticket_severities sev ON UPPER(sev.code) = UPPER(${severityKey})
    WHERE r.policy_snapshot->'policy'->>'durationFieldKey' = 'severity'
    GROUP BY 1, 2
    ORDER BY runs DESC, label ASC
  `);

  return rows.map((row) => ({
    key: row.key,
    label: row.label,
    runs: Number(row.runs),
    ...withCompliance(row),
    avgTargetMinutes: toNumber(row.avg_target),
    avgConsumedMinutes: toNumber(row.avg_consumed),
  }));
}

/** Attributed to the CURRENT assignee: runs do not snapshot the assignee. */
export async function fetchSlaByAgent(filters, tx = null, limit = 25) {
  const { rows } = await queryRuns(filters, tx, (params) => `
    SELECT
      r.assigned_user_id::text AS key,
      COALESCE(${userDisplayName("u")}, 'Unassigned') AS label,
      COUNT(*)::int AS runs,
      COUNT(*) FILTER (WHERE ${runMet()})::int AS met,
      COUNT(*) FILTER (WHERE ${runBreached()})::int AS breached,
      AVG(r.elapsed_business_minutes) FILTER (WHERE ${runResolved()}) AS avg_resolution
    FROM scoped_runs r
    LEFT JOIN display_users u ON u.id = r.assigned_user_id
    GROUP BY 1, 2
    ORDER BY runs DESC, label ASC
    LIMIT ${params.add(limit)}::int
  `);

  return rows.map((row) => ({
    key: row.key ?? "unassigned",
    label: row.label,
    runs: Number(row.runs),
    ...withCompliance(row),
    avgResolutionMinutes: toNumber(row.avg_resolution),
  }));
}

/** Histogram of resolution durations; empty buckets are kept. */
export async function fetchResolutionDistribution(filters, tx = null) {
  const { rows } = await queryRuns(filters, tx, () => `
    , buckets AS (
      SELECT * FROM (VALUES
        (1, '<60m', 0, 60),
        (2, '1–4h', 60, 240),
        (3, '4–8h', 240, 480),
        (4, '8–24h', 480, 1440),
        (5, '1–3d', 1440, 4320),
        (6, '3d+', 4320, NULL)
      ) AS b(bucket, label, min_minutes, max_minutes)
    )
    SELECT b.bucket, b.label, COUNT(r.id)::int AS value
    FROM buckets b
    LEFT JOIN scoped_runs r
      ON ${runResolved()}
      AND r.elapsed_business_minutes >= b.min_minutes
      AND (b.max_minutes IS NULL OR r.elapsed_business_minutes < b.max_minutes)
    GROUP BY b.bucket, b.label
    ORDER BY b.bucket
  `);

  return rows.map((row) => ({
    key: String(row.bucket),
    label: row.label,
    value: Number(row.value),
  }));
}

/** Met / breached runs and compliance per SLA policy. */
export async function fetchSlaByPolicy(filters, tx = null) {
  const { rows } = await queryRuns(filters, tx, () => `
    SELECT
      COALESCE(r.sla_policy_id::text, 'NONE') AS key,
      COALESCE(p.name, 'No policy') AS label,
      COUNT(*)::int AS runs,
      COUNT(*) FILTER (WHERE ${runMet()})::int AS met,
      COUNT(*) FILTER (WHERE ${runBreached()})::int AS breached,
      AVG(r.elapsed_business_minutes) FILTER (WHERE ${runResolved()}) AS avg_resolution
    FROM scoped_runs r
    LEFT JOIN sla_policies p ON p.id = r.sla_policy_id
    GROUP BY 1, 2
    ORDER BY runs DESC, label ASC
  `);

  return rows.map((row) => ({
    key: row.key,
    label: row.label,
    runs: Number(row.runs),
    ...withCompliance(row),
    avgResolutionMinutes: toNumber(row.avg_resolution),
  }));
}

export default Object.freeze({
  fetchSlaOverview,
  fetchSlaTrend,
  fetchBreachMetrics,
  fetchSlaBySeverity,
  fetchSlaByAgent,
  fetchResolutionDistribution,
  fetchSlaByPolicy,
});
