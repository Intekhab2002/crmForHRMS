/**
 * Ticket counts, distributions and lists for the operational KPIs.
 */
import {
  SqlParams,
  run,
  statusCodeIn,
  ticketConditions,
  whereSql,
} from "./sqlFilters.js";

/**
 * Count tickets in scope, optionally narrowed to a status set and/or a
 * relationship with a user.
 *
 * @param {object} filters
 * @param {object} [options]
 * @param {string[]} [options.statusCodes]
 * @param {string} [options.assignedTo]  User the ticket is assigned to.
 * @param {string} [options.createdBy]   User who created the ticket.
 * @param {string} [options.relatedTo]   User who created OR is assigned.
 * @param {boolean} [options.unassigned]
 */
export async function countTickets(filters, options = {}, tx = null) {
  const params = new SqlParams();
  const conditions = ticketConditions(filters, params);
  const { statusCodes, assignedTo, createdBy, relatedTo, unassigned } = options;

  if (statusCodes?.length) conditions.push(statusCodeIn("t", params.add(statusCodes)));
  if (assignedTo) conditions.push(`t.assigned_user_id = ${params.add(assignedTo)}::uuid`);
  if (createdBy) conditions.push(`t.created_by_user_id = ${params.add(createdBy)}::uuid`);
  if (unassigned) conditions.push("t.assigned_user_id IS NULL");
  if (relatedTo) {
    const user = params.add(relatedTo);
    conditions.push(`(t.created_by_user_id = ${user}::uuid OR t.assigned_user_id = ${user}::uuid)`);
  }

  const result = await run(
    tx,
    `SELECT COUNT(*)::int AS count FROM tickets t ${whereSql(conditions)}`,
    params.values,
  );
  return Number(result.rows[0]?.count || 0);
}

/** Rows: `{ key: code, filterValue: id, label, value }`. */
async function distributionBy(lookupTable, column, filters, tx) {
  const params = new SqlParams();
  const result = await run(
    tx,
    `
      SELECT
        lookup.code AS key,
        lookup.id::text AS "filterValue",
        lookup.name AS label,
        COUNT(*)::int AS value
      FROM tickets t
      INNER JOIN ${lookupTable} lookup ON lookup.id = t.${column}
      ${whereSql(ticketConditions(filters, params))}
      GROUP BY lookup.id, lookup.code, lookup.name
      ORDER BY value DESC, label ASC
    `,
    params.values,
  );
  return result.rows.map((row) => ({ ...row, value: Number(row.value) }));
}

export const fetchStatusDistribution = (filters, tx = null) =>
  distributionBy("ticket_statuses", "status_id", filters, tx);

export const fetchSeverityDistribution = (filters, tx = null) =>
  distributionBy("ticket_severities", "severity_id", filters, tx);

/** Daily tickets created, and how many of those are now closed. */
export async function fetchCreatedClosedTrend(filters, tx = null) {
  const params = new SqlParams();
  const result = await run(
    tx,
    `
      SELECT
        TO_CHAR(DATE_TRUNC('day', t.created_at), 'YYYY-MM-DD') AS date,
        COUNT(*)::int AS created,
        COUNT(*) FILTER (WHERE s.code = 'CLOSED')::int AS closed
      FROM tickets t
      INNER JOIN ticket_statuses s ON s.id = t.status_id
      ${whereSql(ticketConditions(filters, params))}
      GROUP BY 1
      ORDER BY 1
    `,
    params.values,
  );
  return result.rows.map((row) => ({
    date: row.date,
    created: Number(row.created),
    closed: Number(row.closed),
  }));
}

export async function fetchMyTickets(filters, userId, tx = null, limit = 10) {
  const params = new SqlParams();
  const conditions = ticketConditions(filters, params);
  conditions.push(`t.assigned_user_id = ${params.add(userId)}::uuid`);

  const result = await run(
    tx,
    `
      SELECT
        t.id, t.ticket_number, t.subject,
        s.code AS status, s.name AS status_name,
        t.priority, t.created_at, t.updated_at
      FROM tickets t
      LEFT JOIN ticket_statuses s ON s.id = t.status_id
      ${whereSql(conditions)}
      ORDER BY t.updated_at DESC, t.id DESC
      LIMIT ${params.add(limit)}::int
    `,
    params.values,
  );
  return result.rows;
}

export default Object.freeze({
  countTickets,
  fetchStatusDistribution,
  fetchSeverityDistribution,
  fetchCreatedClosedTrend,
  fetchMyTickets,
});
