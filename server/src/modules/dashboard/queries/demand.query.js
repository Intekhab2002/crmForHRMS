/**
 * Service demand and throughput: what comes in, where it comes from, and
 * how much gets resolved.
 */
import {
  SqlParams,
  run,
  runBreached,
  runMet,
  runResolved,
  scopedRunsCte,
  ticketConditions,
  toNumber,
  whereSql,
  withCompliance,
} from "./sqlFilters.js";

export async function fetchDemandByCategory(filters, tx = null, limit = 20) {
  const params = new SqlParams();
  const { rows } = await run(
    tx,
    `
      SELECT
        COALESCE(c.code, 'UNCLASSIFIED') AS key,
        COALESCE(c.name, 'Unclassified') AS label,
        COUNT(*)::int AS value
      FROM tickets t
      LEFT JOIN ticket_categories c ON c.id = t.category_id
      ${whereSql(ticketConditions(filters, params))}
      GROUP BY 1, 2
      ORDER BY value DESC, label ASC
      LIMIT ${params.add(limit)}::int
    `,
    params.values,
  );
  return rows.map((row) => ({ ...row, value: Number(row.value) }));
}

/** Monthly tickets created vs. tickets resolved/closed in the same month. */
export async function fetchThroughput(filters, tx = null) {
  const params = new SqlParams();
  const created = ticketConditions(filters, params);
  // Resolutions are bucketed (and period-filtered) by when they happened.
  const resolved = [
    ...ticketConditions(filters, params, { periodColumn: "e.created_at" }),
    "e.event_type = 'STATUS'",
    "e.event_action IN ('RESOLVED', 'CLOSED')",
  ];

  const { rows } = await run(
    tx,
    `
      WITH created AS (
        SELECT TO_CHAR(DATE_TRUNC('month', t.created_at), 'YYYY-MM-DD') AS period, COUNT(*)::int AS created
        FROM tickets t
        ${whereSql(created)}
        GROUP BY 1
      ),
      resolved AS (
        SELECT TO_CHAR(DATE_TRUNC('month', e.created_at), 'YYYY-MM-DD') AS period,
               COUNT(DISTINCT e.ticket_id)::int AS resolved
        FROM ticket_lifecycle_events e
        INNER JOIN tickets t ON t.id = e.ticket_id
        ${whereSql(resolved)}
        GROUP BY 1
      )
      SELECT
        COALESCE(c.period, r.period) AS period,
        COALESCE(c.created, 0)::int AS created,
        COALESCE(r.resolved, 0)::int AS resolved
      FROM created c
      FULL OUTER JOIN resolved r ON r.period = c.period
      ORDER BY period
    `,
    params.values,
  );
  return rows.map((row) => ({
    period: row.period,
    created: Number(row.created),
    resolved: Number(row.resolved),
  }));
}

/** Ticket volume and SLA performance per department. */
export async function fetchDepartmentPerformance(filters, tx = null) {
  const params = new SqlParams();
  const volume = ticketConditions(filters, params);
  const runs = scopedRunsCte(filters, params);

  const { rows } = await run(
    tx,
    `
      WITH ${runs},
      ticket_volume AS (
        SELECT t.department_id, COUNT(*)::int AS tickets
        FROM tickets t
        ${whereSql(volume)}
        GROUP BY t.department_id
      ),
      sla AS (
        SELECT
          r.department_id,
          COUNT(*)::int AS runs,
          COUNT(*) FILTER (WHERE ${runMet()})::int AS met,
          COUNT(*) FILTER (WHERE ${runBreached()})::int AS breached,
          AVG(r.elapsed_business_minutes) FILTER (WHERE ${runResolved()}) AS avg_resolution
        FROM scoped_runs r
        GROUP BY r.department_id
      )
      SELECT
        d.id::text AS key,
        d.name AS label,
        COALESCE(tv.tickets, 0)::int AS tickets,
        COALESCE(s.runs, 0)::int AS runs,
        COALESCE(s.met, 0)::int AS met,
        COALESCE(s.breached, 0)::int AS breached,
        s.avg_resolution
      FROM departments d
      LEFT JOIN ticket_volume tv ON tv.department_id = d.id
      LEFT JOIN sla s ON s.department_id = d.id
      WHERE COALESCE(tv.tickets, 0) > 0 OR COALESCE(s.runs, 0) > 0
      ORDER BY tickets DESC, label ASC
    `,
    params.values,
  );

  return rows.map((row) => ({
    key: row.key,
    label: row.label,
    tickets: Number(row.tickets),
    runs: Number(row.runs),
    ...withCompliance(row),
    avgResolutionMinutes: toNumber(row.avg_resolution),
  }));
}

export default Object.freeze({
  fetchDemandByCategory,
  fetchThroughput,
  fetchDepartmentPerformance,
});
