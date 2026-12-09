/**
 * Shared SQL building blocks for every dashboard query.
 *
 * All placeholders are allocated through SqlParams, so clauses produced by
 * different builders can be combined freely without manual `$n` bookkeeping.
 * Filter values are always bound as parameters; only server-defined
 * identifiers are interpolated.
 */
import { getQueryExecutor } from "../../../database/queryExecutor.js";

export const run = (tx, text, values) => getQueryExecutor(tx).query(text, values);

export class SqlParams {
  constructor(initial = []) {
    this.values = [...initial];
  }

  /** Bind a value and return its placeholder, e.g. `$3`. */
  add(value) {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

export const whereSql = (conditions) =>
  conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

const hasValues = (values) => Array.isArray(values) && values.length > 0;

export const statusCodeIn = (alias, placeholder) => `EXISTS (
  SELECT 1 FROM ticket_statuses status_filter
  WHERE status_filter.id = ${alias}.status_id
    AND status_filter.code = ANY(${placeholder}::text[])
)`;

/** Ticket is not closed (the open backlog). */
export const isOpenTicket = (alias = "t") => `NOT EXISTS (
  SELECT 1 FROM ticket_statuses closed_status
  WHERE closed_status.id = ${alias}.status_id
    AND closed_status.code = 'CLOSED'
)`;

/**
 * Conditions for the global dashboard filters applied to a ticket alias.
 *
 * @param {object} filters Normalized dashboard filters.
 * @param {SqlParams} params
 * @param {object} [options]
 * @param {string} [options.alias="t"]
 * @param {string|null} [options.periodColumn] Column the period applies to;
 *   `null` skips the period (e.g. for "current state" metrics).
 */
export function ticketConditions(
  filters = {},
  params,
  { alias = "t", periodColumn = `${alias}.created_at` } = {},
) {
  const conditions = [];

  if (periodColumn && filters.periodStart) {
    conditions.push(`${periodColumn} >= ${params.add(filters.periodStart)}::timestamptz`);
  }
  if (periodColumn && filters.periodEnd) {
    conditions.push(`${periodColumn} < ${params.add(filters.periodEnd)}::timestamptz`);
  }

  const uuidColumns = {
    department_id: filters.departmentId,
    organization_id: filters.organizationId,
    assigned_user_id: filters.assignedUserId,
    severity_id: filters.severity,
    category_id: filters.category,
  };
  for (const [column, values] of Object.entries(uuidColumns)) {
    if (hasValues(values)) {
      conditions.push(`${alias}.${column} = ANY(${params.add(values)}::uuid[])`);
    }
  }

  if (hasValues(filters.priority)) {
    conditions.push(`${alias}.priority = ANY(${params.add(filters.priority)}::text[])`);
  }
  if (hasValues(filters.status)) {
    conditions.push(statusCodeIn(alias, params.add(filters.status)));
  }

  return conditions;
}

/** Conditions for SLA filters on a run/runtime alias (`ticket_sla*`). */
export function slaConditions(
  filters = {},
  params,
  { alias = "r", periodColumn = `${alias}.activated_at` } = {},
) {
  const conditions = [];

  if (periodColumn && filters.periodStart) {
    conditions.push(`${periodColumn} >= ${params.add(filters.periodStart)}::timestamptz`);
  }
  if (periodColumn && filters.periodEnd) {
    conditions.push(`${periodColumn} < ${params.add(filters.periodEnd)}::timestamptz`);
  }
  if (hasValues(filters.slaPolicyId)) {
    conditions.push(`${alias}.sla_policy_id = ANY(${params.add(filters.slaPolicyId)}::uuid[])`);
  }
  if (hasValues(filters.slaStatus)) {
    conditions.push(`${alias}.status = ANY(${params.add(filters.slaStatus)}::text[])`);
  }

  return conditions;
}

/**
 * `scoped_runs` CTE: SLA run history restricted by SLA filters (period on
 * activation) and by ticket filters (department, priority, ...).
 */
export function scopedRunsCte(filters, params) {
  const conditions = [
    ...slaConditions(filters, params, { alias: "r" }),
    ...ticketConditions(filters, params, { alias: "t", periodColumn: null }),
  ];

  return `scoped_runs AS (
    SELECT
      r.id, r.ticket_id, r.sla_policy_id, r.status, r.activated_at,
      r.target_resolution_minutes, r.elapsed_business_minutes, r.policy_snapshot,
      t.department_id, t.assigned_user_id
    FROM ticket_sla_run_history r
    INNER JOIN tickets t ON t.id = r.ticket_id
    ${whereSql(conditions)}
  )`;
}

/* SLA outcome predicates, parameterized by the run alias. */
export const runResolved = (r = "r") =>
  `${r}.status IN ('COMPLETED', 'STOPPED') AND ${r}.target_resolution_minutes IS NOT NULL`;

export const runMet = (r = "r") =>
  `${runResolved(r)} AND ${r}.elapsed_business_minutes <= ${r}.target_resolution_minutes`;

export const runBreached = (r = "r") =>
  `(${r}.status = 'BREACHED' OR (${runResolved(r)} AND ${r}.elapsed_business_minutes > ${r}.target_resolution_minutes))`;

export const userDisplayName = (u) => `COALESCE(
  NULLIF(TRIM(CONCAT_WS(' ', ${u}.first_name, ${u}.last_name)), ''),
  ${u}.username,
  ${u}.email
)`;

/** Round a nullable numeric column value. */
export const toNumber = (value) => (value == null ? null : Number(value));

/** Percentage with two decimals, or null when the denominator is zero. */
export const percent = (part, whole) =>
  Number(whole) > 0 ? Number(((Number(part) / Number(whole)) * 100).toFixed(2)) : null;

/** Adds met/breached/complianceRate fields from raw aggregate columns. */
export function withCompliance(row) {
  const met = Number(row.met || 0);
  const breached = Number(row.breached || 0);
  return { met, breached, complianceRate: percent(met, met + breached) };
}
