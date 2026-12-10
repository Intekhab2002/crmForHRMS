/**
 * Ticket flow over time: per time bucket, tickets created, tickets closed
 * and the open backlog at the end of the bucket.
 *
 * Closures come from status transitions in `ticket_lifecycle_events`, so a
 * ticket closed in March counts in March whatever its creation date, and a
 * reopened ticket returns to the backlog. Tickets that are closed without a
 * recorded transition (e.g. imported closed) close at `closed_at`, falling
 * back to `updated_at`, so the latest backlog always equals today's open
 * tickets.
 */
import {
  SqlParams,
  closedTransition,
  granularityFor,
  isOpenTicket,
  periodBucket,
  reopenedTransition,
  run,
  ticketConditions,
  whereSql,
} from "./sqlFilters.js";

/**
 * @param {object} filters Dashboard filters; the period selects the buckets.
 * @param {object} [options]
 * @param {string} [options.granularity] Defaults to `granularityFor(filters)`.
 * @param {string} [options.involvedUserId] Only tickets this user created or is assigned.
 * @returns {Promise<{ granularity: string, rows: Array<{ period, created, closed, backlog }> }>}
 */
export async function fetchTicketFlow(filters, { granularity = granularityFor(filters), involvedUserId = null } = {}, tx = null) {
  const params = new SqlParams();
  const scope = ticketConditions(filters, params, { periodColumn: null });
  if (involvedUserId) {
    const user = params.add(involvedUserId);
    scope.push(`(t.created_by_user_id = ${user}::uuid OR t.assigned_user_id = ${user}::uuid)`);
  }

  const start = params.add(filters.periodStart ?? null);
  const end = params.add(filters.periodEnd ?? null);
  const interval = `INTERVAL '1 ${granularity}'`;
  const bucketOf = (column) => `DATE_TRUNC('${granularity}', ${column})`;

  const { rows } = await run(
    tx,
    `
      WITH population AS (
        SELECT t.id, t.created_at, t.status_id, COALESCE(t.closed_at, t.updated_at) AS fallback_closed_at
        FROM tickets t
        ${whereSql(scope)}
      ),
      window_bounds AS (
        SELECT
          COALESCE(${start}::timestamptz, MIN(p.created_at), CURRENT_TIMESTAMP) AS starts_at,
          COALESCE(${end}::timestamptz, CURRENT_TIMESTAMP) AS ends_at
        FROM population p
      ),
      periods AS (
        SELECT generate_series(${bucketOf("w.starts_at")}, ${bucketOf("w.ends_at - INTERVAL '1 microsecond'")}, ${interval}) AS period
        FROM window_bounds w
      ),
      closes AS (
        SELECT e.ticket_id, e.created_at
        FROM ticket_lifecycle_events e
        INNER JOIN population p ON p.id = e.ticket_id
        WHERE ${closedTransition("e")}
        UNION ALL
        SELECT p.id, p.fallback_closed_at
        FROM population p
        WHERE NOT (${isOpenTicket("p")})
          AND NOT EXISTS (
            SELECT 1 FROM ticket_lifecycle_events e WHERE e.ticket_id = p.id AND ${closedTransition("e")}
          )
      ),
      reopens AS (
        SELECT e.ticket_id, e.created_at
        FROM ticket_lifecycle_events e
        INNER JOIN population p ON p.id = e.ticket_id
        WHERE ${reopenedTransition("e")}
      )
      SELECT
        ${periodBucket(granularity, "pr.period")} AS period,
        (
          SELECT COUNT(*) FROM population p, window_bounds w
          WHERE p.created_at >= GREATEST(pr.period, w.starts_at)
            AND p.created_at < LEAST(pr.period + ${interval}, w.ends_at)
        )::int AS created,
        (
          SELECT COUNT(DISTINCT c.ticket_id) FROM closes c, window_bounds w
          WHERE c.created_at >= GREATEST(pr.period, w.starts_at)
            AND c.created_at < LEAST(pr.period + ${interval}, w.ends_at)
        )::int AS closed,
        (
          SELECT COUNT(*) FROM population p, window_bounds w
          WHERE p.created_at < LEAST(pr.period + ${interval}, w.ends_at)
            AND NOT EXISTS (
              SELECT 1 FROM closes c
              WHERE c.ticket_id = p.id
                AND c.created_at < LEAST(pr.period + ${interval}, w.ends_at)
                AND NOT EXISTS (
                  SELECT 1 FROM reopens ro
                  WHERE ro.ticket_id = p.id
                    AND ro.created_at > c.created_at
                    AND ro.created_at < LEAST(pr.period + ${interval}, w.ends_at)
                )
            )
        )::int AS backlog
      FROM periods pr
      ORDER BY pr.period
    `,
    params.values,
  );

  return {
    granularity,
    rows: rows.map((row) => ({
      period: row.period,
      created: Number(row.created),
      closed: Number(row.closed),
      backlog: Number(row.backlog),
    })),
  };
}

export default Object.freeze({ fetchTicketFlow });
