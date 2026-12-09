/**
 * Open-backlog health: aging, risk, growth and workload distribution.
 */
import {
  SqlParams,
  isOpenTicket,
  run,
  ticketConditions,
  whereSql,
} from "./sqlFilters.js";

export const BACKLOG_AT_RISK_DAYS = 7;
export const LONG_RUNNING_TICKET_DAYS = 14;
const DEFAULT_TREND_MONTHS = 6;

/** Open tickets matching the filters. */
function openBacklogConditions(filters, params) {
  return [...ticketConditions(filters, params), isOpenTicket("t")];
}

export async function fetchBacklogAging(filters, tx = null) {
  const params = new SqlParams();
  const { rows } = await run(
    tx,
    `
      WITH buckets AS (
        SELECT * FROM (VALUES
          (1, '<1d', 0, 1), (2, '1–3d', 1, 3), (3, '3–7d', 3, 7),
          (4, '7–14d', 7, 14), (5, '14–30d', 14, 30), (6, '30d+', 30, NULL)
        ) AS b(bucket, label, min_days, max_days)
      ),
      aged AS (
        SELECT EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - t.created_at)) / 86400 AS age_days
        FROM tickets t
        ${whereSql(openBacklogConditions(filters, params))}
      )
      SELECT b.label AS key, b.label, COUNT(a.age_days)::int AS value
      FROM buckets b
      LEFT JOIN aged a
        ON a.age_days >= b.min_days
        AND (b.max_days IS NULL OR a.age_days < b.max_days)
      GROUP BY b.bucket, b.label
      ORDER BY b.bucket
    `,
    params.values,
  );
  return rows.map((row) => ({ ...row, value: Number(row.value) }));
}

export async function fetchBacklogRisk(filters, tx = null) {
  const params = new SqlParams();
  const { rows } = await run(
    tx,
    `
      SELECT
        COUNT(*)::int AS backlog,
        COUNT(*) FILTER (
          WHERE CURRENT_TIMESTAMP - t.created_at >= make_interval(days => ${BACKLOG_AT_RISK_DAYS})
        )::int AS at_risk,
        COUNT(*) FILTER (
          WHERE CURRENT_TIMESTAMP - t.created_at >= make_interval(days => ${LONG_RUNNING_TICKET_DAYS})
        )::int AS long_running
      FROM tickets t
      ${whereSql(openBacklogConditions(filters, params))}
    `,
    params.values,
  );

  const row = rows[0] ?? {};
  return {
    backlog: Number(row.backlog || 0),
    atRisk: Number(row.at_risk || 0),
    longRunning: Number(row.long_running || 0),
  };
}

/**
 * Month-end backlog: tickets created before the month ended and not
 * resolved/closed by then (a later reopen puts them back in the backlog).
 *
 * The reporting period selects the months; it does NOT restrict ticket
 * creation, because tickets created earlier are still part of the backlog.
 */
export async function fetchBacklogTrend(filters, tx = null) {
  const now = new Date();
  const defaultStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (DEFAULT_TREND_MONTHS - 1), 1),
  );

  const params = new SqlParams();
  const start = params.add(filters.periodStart || defaultStart.toISOString());
  const end = params.add(filters.periodEnd || now.toISOString());
  const scope = ticketConditions(filters, params, { periodColumn: null });

  const { rows } = await run(
    tx,
    `
      WITH periods AS (
        SELECT generate_series(
          DATE_TRUNC('month', ${start}::timestamptz),
          DATE_TRUNC('month', ${end}::timestamptz),
          INTERVAL '1 month'
        ) AS period
      ),
      population AS (
        SELECT t.id, t.created_at FROM tickets t ${whereSql(scope)}
      )
      SELECT
        TO_CHAR(p.period, 'YYYY-MM-DD') AS period,
        COUNT(tp.id) FILTER (
          WHERE tp.created_at < p.period + INTERVAL '1 month'
            AND NOT EXISTS (
              SELECT 1
              FROM ticket_lifecycle_events done
              WHERE done.ticket_id = tp.id
                AND done.event_type = 'STATUS'
                AND done.event_action IN ('RESOLVED', 'CLOSED')
                AND done.created_at < p.period + INTERVAL '1 month'
                AND NOT EXISTS (
                  SELECT 1
                  FROM ticket_lifecycle_events reopen
                  WHERE reopen.ticket_id = tp.id
                    AND reopen.event_type = 'STATUS'
                    AND reopen.event_action IN ('REOPENED', 'OPENED', 'IN_PROGRESS', 'WAIT_FOR_RESPONSE')
                    AND reopen.created_at > done.created_at
                    AND reopen.created_at < p.period + INTERVAL '1 month'
                )
            )
        )::int AS backlog
      FROM periods p
      CROSS JOIN population tp
      GROUP BY p.period
      ORDER BY p.period
    `,
    params.values,
  );
  return rows.map((row) => ({ period: row.period, backlog: Number(row.backlog) }));
}

/** Share of open assigned work held by agents at/above the 90th percentile. */
export async function fetchWorkloadConcentration(filters, tx = null) {
  const params = new SqlParams();
  const conditions = [...openBacklogConditions(filters, params), "t.assigned_user_id IS NOT NULL"];
  const { rows } = await run(
    tx,
    `
      WITH workload AS (
        SELECT t.assigned_user_id, COUNT(*)::int AS tickets
        FROM tickets t
        ${whereSql(conditions)}
        GROUP BY t.assigned_user_id
      ),
      p90 AS (
        SELECT PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY tickets) AS value FROM workload
      )
      SELECT
        COALESCE(SUM(w.tickets) FILTER (WHERE w.tickets >= (SELECT value FROM p90)), 0) AS top,
        COALESCE(MAX(w.tickets), 0)::int AS max_workload,
        COALESCE(SUM(w.tickets), 0) AS total
      FROM workload w
    `,
    params.values,
  );

  const row = rows[0] ?? {};
  const total = Number(row.total || 0);
  return {
    topAgentSharePercent: total ? Number(((Number(row.top) / total) * 100).toFixed(2)) : 0,
    maxAgentWorkload: Number(row.max_workload || 0),
    totalAssignedOpenTickets: total,
  };
}

/** Open tickets by risk-relevant severity. */
export async function fetchSeverityExposure(filters, tx = null) {
  const params = new SqlParams();
  const { rows } = await run(
    tx,
    `
      SELECT
        COUNT(*) FILTER (WHERE sev.code IN ('SEVERITY1', 'SEVERITY2'))::int AS high_risk,
        COUNT(*) FILTER (WHERE sev.code = 'SEVERITY1')::int AS critical
      FROM tickets t
      LEFT JOIN ticket_severities sev ON sev.id = t.severity_id
      ${whereSql(openBacklogConditions(filters, params))}
    `,
    params.values,
  );

  const row = rows[0] ?? {};
  return { highRisk: Number(row.high_risk || 0), critical: Number(row.critical || 0) };
}

export default Object.freeze({
  fetchBacklogAging,
  fetchBacklogRisk,
  fetchBacklogTrend,
  fetchWorkloadConcentration,
  fetchSeverityExposure,
});
