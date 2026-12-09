/**
 * Current SLA runtime state, computed from `ticket_sla` (one row per ticket).
 *
 * These are "right now" figures, so the reporting period is not applied;
 * ticket filters and SLA policy/status filters are.
 */
import {
  SqlParams,
  run,
  slaConditions,
  ticketConditions,
  whereSql,
} from "./sqlFilters.js";

const RUNTIME_STATUSES = ["RUNNING", "PAUSED", "BREACHED", "COMPLETED", "STOPPED"];

function currentScope(filters, params) {
  return [
    ...slaConditions(filters, params, { alias: "ts", periodColumn: null }),
    ...ticketConditions(filters, params, { alias: "t", periodColumn: null }),
  ];
}

const FROM_CURRENT = "FROM ticket_sla ts INNER JOIN tickets t ON t.id = ts.ticket_id";

export async function countCurrentStatus(filters, statuses, tx = null) {
  const params = new SqlParams();
  const conditions = currentScope(filters, params);
  conditions.push(`ts.status = ANY(${params.add(statuses)}::text[])`);

  const result = await run(
    tx,
    `SELECT COUNT(*)::int AS count ${FROM_CURRENT} ${whereSql(conditions)}`,
    params.values,
  );
  return Number(result.rows[0]?.count || 0);
}

export async function fetchCurrentStatusDistribution(filters, tx = null) {
  const params = new SqlParams();
  const conditions = currentScope(filters, params);
  conditions.push(`ts.status = ANY(${params.add(RUNTIME_STATUSES)}::text[])`);

  const result = await run(
    tx,
    `
      SELECT ts.status AS key, COUNT(*)::int AS value
      ${FROM_CURRENT}
      ${whereSql(conditions)}
      GROUP BY ts.status
      ORDER BY value DESC, key ASC
    `,
    params.values,
  );
  return result.rows.map((row) => ({ key: row.key, value: Number(row.value) }));
}

/**
 * Running SLAs whose remaining time is within the warning threshold:
 * 20% of the target or 60 business minutes, whichever is greater.
 */
export async function fetchSlaRiskExposure(filters, tx = null) {
  const params = new SqlParams();
  const result = await run(
    tx,
    `
      SELECT
        COUNT(*) FILTER (
          WHERE ts.status = 'RUNNING'
            AND ts.target_resolution_minutes IS NOT NULL
            AND ts.remaining_business_minutes IS NOT NULL
            AND ts.remaining_business_minutes <=
              GREATEST(60, ROUND(ts.target_resolution_minutes * 0.20))
        )::int AS risk,
        COUNT(*) FILTER (WHERE ts.status = 'RUNNING')::int AS running
      ${FROM_CURRENT}
      ${whereSql(currentScope(filters, params))}
    `,
    params.values,
  );

  const row = result.rows[0] ?? {};
  return { risk: Number(row.risk || 0), running: Number(row.running || 0) };
}

export default Object.freeze({
  countCurrentStatus,
  fetchCurrentStatusDistribution,
  fetchSlaRiskExposure,
});
