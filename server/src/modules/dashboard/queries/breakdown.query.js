/**
 * Ticket counts per value of one dimension (status, severity, SLA status),
 * with the share the requesting user created and the share assigned to them,
 * in a single pass:
 *
 *   { key, filterValue, label, value, created, assigned }
 *
 * Every value of the dimension is listed, in its configured display order,
 * even when its count is zero, so charts keep a stable shape; a dashboard
 * filter on the same field limits the values listed (so every bucket stays
 * inside the filter, as the drill-down contract requires).
 *
 * The SLA status is ticket-centric: a ticket without an SLA record is
 * NOT_TRACKED, matching the ticket list's `slaStatus` filter.
 */
import { SLA_STATUS } from "../../sla/sla.constants.js";
import { humanizeCode } from "../dashboard.format.js";
import {
  SqlParams,
  run,
  ticketConditions,
  whereSql,
} from "./sqlFilters.js";

const TICKET_SLA_STATUS = `COALESCE(ts.status, '${SLA_STATUS.NOT_TRACKED}')`;

/** SLA statuses in display order (lifecycle order, not tracked last). */
const SLA_STATUS_DOMAIN = [
  SLA_STATUS.RUNNING,
  SLA_STATUS.PAUSED,
  SLA_STATUS.BREACHED,
  SLA_STATUS.COMPLETED,
  SLA_STATUS.STOPPED,
  SLA_STATUS.NOT_TRACKED,
];

/** A lookup table: active rows, ordered by `display_order`. */
const lookupDomain = (table, ticketColumn, filterColumn, ownFilter) =>
  Object.freeze({
    ownFilter,
    domain: `SELECT id::text AS match, code AS key, ${filterColumn}::text AS filter_value, name AS label, display_order AS position
             FROM ${table} WHERE is_active = TRUE`,
    ticketValue: `t.${ticketColumn}::text`,
  });

export const BREAKDOWN = Object.freeze({
  status: lookupDomain("ticket_statuses", "status_id", "code", "status"),
  severity: lookupDomain("ticket_severities", "severity_id", "id", "severity"),
  slaStatus: Object.freeze({
    ownFilter: "slaStatus",
    domain: `SELECT code AS match, code AS key, code AS filter_value, label, position
             FROM (VALUES ${SLA_STATUS_DOMAIN.map((code, index) => `('${code}', '${humanizeCode(code)}', ${index})`).join(", ")})
             AS sla_domain(code, label, position)`,
    ticketValue: TICKET_SLA_STATUS,
  }),
});

/**
 * @param {keyof BREAKDOWN} dimensionKey
 * @param {object} filters Dashboard filters (ticket period on creation).
 * @param {object} [options]
 * @param {string} [options.actorUserId] User for the created / assigned split.
 */
export async function fetchBreakdown(dimensionKey, filters, { actorUserId = null } = {}, tx = null) {
  const dimension = BREAKDOWN[dimensionKey];
  if (!dimension) throw new Error(`Unknown breakdown dimension '${dimensionKey}'.`);

  const params = new SqlParams();
  const conditions = ticketConditions(filters, params);
  if (filters.slaPolicyId?.length) {
    conditions.push(`ts.sla_policy_id = ANY(${params.add(filters.slaPolicyId)}::uuid[])`);
  }
  if (filters.slaStatus?.length) {
    conditions.push(`${TICKET_SLA_STATUS} = ANY(${params.add(filters.slaStatus)}::text[])`);
  }
  const user = params.add(actorUserId);
  const allowed = filters[dimension.ownFilter];
  const domainFilter = allowed?.length ? `WHERE listed.filter_value = ANY(${params.add(allowed)}::text[])` : "";

  const { rows } = await run(
    tx,
    `
      WITH scoped AS (
        SELECT ${dimension.ticketValue} AS match, t.created_by_user_id, t.assigned_user_id
        FROM tickets t
        LEFT JOIN ticket_sla ts ON ts.ticket_id = t.id
        ${whereSql(conditions)}
      ),
      domain AS (SELECT * FROM (${dimension.domain}) listed ${domainFilter})
      SELECT
        d.key,
        d.filter_value AS "filterValue",
        d.label,
        COUNT(s.match)::int AS value,
        COUNT(s.match) FILTER (WHERE s.created_by_user_id = ${user}::uuid)::int AS created,
        COUNT(s.match) FILTER (WHERE s.assigned_user_id = ${user}::uuid)::int AS assigned
      FROM domain d
      LEFT JOIN scoped s ON s.match = d.match
      GROUP BY d.key, d.filter_value, d.label, d.position
      ORDER BY d.position, d.label
    `,
    params.values,
  );

  return rows.map((row) => ({
    key: row.key,
    filterValue: row.filterValue,
    label: row.label,
    value: Number(row.value),
    created: Number(row.created),
    assigned: Number(row.assigned),
  }));
}

export default Object.freeze({ fetchBreakdown });
