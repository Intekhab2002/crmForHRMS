/**
 * Ticket distributions by a single dimension (Professional dashboard).
 *
 * The dimension registry is server-side so SQL identifiers are never taken
 * from the request. Filters use the same builder as every other dashboard
 * query, so the period and filter semantics are identical across dashboards.
 */
import { TICKET_STATUS } from "../../tickets/ticket.constants.js";
import {
  SqlParams,
  run,
  ticketConditions,
  userDisplayName,
  whereSql,
} from "./sqlFilters.js";

/**
 * A lookup-table dimension joined on a ticket column.
 * `ownFilter` names the dashboard filter on this same dimension; it is
 * ignored so the distribution always shows all of its buckets.
 */
const lookup = (table, column, { ownFilter = null, keyColumn = "id", via = "t" } = {}) =>
  Object.freeze({
    ownFilter,
    join: `LEFT JOIN ${table} dim ON dim.id = ${via}.${column}`,
    keyExpression: keyColumn === "id" ? "dim.id::text" : `dim.${keyColumn}`,
    labelExpression: "dim.name",
  });

/** A user dimension, read through the identity-masking `display_users` view. */
const user = (column, { ownFilter = null } = {}) =>
  Object.freeze({
    ownFilter,
    join: `LEFT JOIN display_users dim ON dim.id = t.${column}`,
    keyExpression: "dim.id::text",
    labelExpression: userDisplayName("dim"),
  });

const DIMENSIONS = Object.freeze({
  serviceType: lookup("service_types", "service_type_id"),
  district: lookup("districts", "district_id", { via: "contact" }),
  department: lookup("departments", "department_id", { ownFilter: "departmentId" }),
  category: lookup("ticket_categories", "category_id", { ownFilter: "category" }),
  problemStatement: lookup("problem_statements", "problem_statement_id"),
  currentBillStatus: lookup("current_bill_statuses", "current_bill_status_id"),
  status: lookup("ticket_statuses", "status_id", { ownFilter: "status", keyColumn: "code" }),
  assignedTo: user("assigned_user_id", { ownFilter: "assignedUserId" }),
  severity: lookup("ticket_severities", "severity_id", { ownFilter: "severity" }),
  dependencyCategory: lookup("ticket_dependency_categories", "dependency_category_id"),
  issueCategory: lookup("ticket_issue_categories", "issue_category_id"),
  createdBy: user("created_by_user_id"),
});

const STATUS_CODES = Object.values(TICKET_STATUS);

/**
 * Tickets per value of a dimension, split by current status.
 *
 * Row: `{ key, filterValue, label, value, [statusCode]: count }`; `value` is
 * the total, and `filterValue` is null for the "Not specified" bucket.
 */
export async function fetchDimensionDistribution(dimensionKey, filters = {}, tx = null) {
  const dimension = DIMENSIONS[dimensionKey];
  if (!dimension) {
    throw new Error(`Unknown Professional Dashboard dimension: ${dimensionKey}`);
  }

  const scope = dimension.ownFilter ? { ...filters, [dimension.ownFilter]: [] } : filters;
  const params = new SqlParams();
  const label = `COALESCE(NULLIF(TRIM(${dimension.labelExpression}), ''), 'Not specified')`;

  const { rows } = await run(
    tx,
    `
      SELECT
        ${dimension.keyExpression} AS key,
        ${label} AS label,
        COUNT(*)::int AS value,
        ${STATUS_CODES.map((code) => `COUNT(*) FILTER (WHERE status.code = '${code}')::int AS "${code}"`).join(", ")}
      FROM tickets t
      INNER JOIN ticket_statuses status ON status.id = t.status_id
      LEFT JOIN contacts contact ON contact.id = t.contact_id
      ${dimension.join}
      ${whereSql(ticketConditions(scope, params))}
      GROUP BY 1, 2
      ORDER BY value DESC, label ASC
    `,
    params.values,
  );

  return rows.map((row) => ({
    key: row.key ?? "__NULL__",
    label: row.label,
    value: Number(row.value ?? 0),
    filterValue: row.key ?? null,
    ...Object.fromEntries(STATUS_CODES.map((code) => [code, Number(row[code] ?? 0)])),
  }));
}

export const PROFESSIONAL_DIMENSION_KEYS = Object.freeze(Object.keys(DIMENSIONS));

export default Object.freeze({ fetchDimensionDistribution });
