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
 * @param {string[]} [options.slaStatuses] Current SLA status of the ticket.
 */
export async function countTickets(filters, options = {}, tx = null) {
  const params = new SqlParams();
  const conditions = ticketConditions(filters, params);
  const { statusCodes, assignedTo, createdBy, relatedTo, unassigned, slaStatuses } = options;

  if (statusCodes?.length) conditions.push(statusCodeIn("t", params.add(statusCodes)));
  if (slaStatuses?.length) {
    conditions.push(`EXISTS (
      SELECT 1 FROM ticket_sla sla_filter
      WHERE sla_filter.ticket_id = t.id AND sla_filter.status = ANY(${params.add(slaStatuses)}::text[])
    )`);
  }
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
  fetchMyTickets,
});
