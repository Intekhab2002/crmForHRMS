/**
 * Ticket workload per agent. An agent is an active, visible user holding a
 * permission that lets them work tickets (see AGENT_PERMISSIONS); users who
 * can only read are not listed. Agents with no tickets are listed with
 * zeros, so idle capacity is visible.
 *
 * Row: { key, filterValue, label, assigned, created, breached, [statusCode]: count }
 */
import rbacConstants from "../../rbac/rbac.constants.js";
import { SLA_STATUS } from "../../sla/sla.constants.js";
import { TICKET_STATUS } from "../../tickets/ticket.constants.js";
import {
  SqlParams,
  run,
  ticketConditions,
  userDisplayName,
  whereSql,
} from "./sqlFilters.js";

const { RBAC_PERMISSIONS } = rbacConstants;

export const AGENT_PERMISSIONS = Object.freeze([
  RBAC_PERMISSIONS.TICKET_CREATE,
  RBAC_PERMISSIONS.TICKET_UPDATE,
]);

const STATUS_CODES = Object.values(TICKET_STATUS);

export async function fetchAgentWorkload(filters, tx = null) {
  const params = new SqlParams();
  const permissions = params.add(AGENT_PERMISSIONS);
  const conditions = ticketConditions(filters, params);
  const assignedTo = "sc.assigned_user_id = a.id";

  const statusColumns = STATUS_CODES.map(
    (code) => `COUNT(sc.id) FILTER (WHERE ${assignedTo} AND sc.status_code = '${code}')::int AS "${code}"`,
  ).join(",\n        ");

  const { rows } = await run(
    tx,
    `
      WITH agents AS (
        SELECT DISTINCT u.id
        FROM users u
        INNER JOIN user_roles ur ON ur.user_id = u.id
        INNER JOIN roles r ON r.id = ur.role_id AND r.is_active = TRUE
        INNER JOIN role_permissions rp ON rp.role_id = r.id
        INNER JOIN permissions p ON p.id = rp.permission_id AND p.is_active = TRUE
        WHERE p.code = ANY(${permissions}::text[])
          AND u.status = 'active'
          AND NOT crm_is_hidden_user(u.id)
      ),
      scoped AS (
        SELECT t.id, t.assigned_user_id, t.created_by_user_id, s.code AS status_code, ts.status AS sla_status
        FROM tickets t
        INNER JOIN ticket_statuses s ON s.id = t.status_id
        LEFT JOIN ticket_sla ts ON ts.ticket_id = t.id
        ${whereSql(conditions)}
      )
      SELECT
        a.id::text AS key,
        ${userDisplayName("du")} AS label,
        COUNT(sc.id) FILTER (WHERE ${assignedTo})::int AS assigned,
        COUNT(sc.id) FILTER (WHERE sc.created_by_user_id = a.id)::int AS created,
        COUNT(sc.id) FILTER (WHERE ${assignedTo} AND sc.sla_status = '${SLA_STATUS.BREACHED}')::int AS breached,
        ${statusColumns}
      FROM agents a
      INNER JOIN display_users du ON du.id = a.id
      LEFT JOIN scoped sc ON sc.assigned_user_id = a.id OR sc.created_by_user_id = a.id
      GROUP BY a.id, label
      ORDER BY assigned DESC, created DESC, label ASC
    `,
    params.values,
  );

  return rows.map((row) => ({
    key: row.key,
    filterValue: row.key,
    label: row.label,
    assigned: Number(row.assigned),
    created: Number(row.created),
    breached: Number(row.breached),
    ...Object.fromEntries(STATUS_CODES.map((code) => [code, Number(row[code])])),
  }));
}

export default Object.freeze({ fetchAgentWorkload });
