/**
 * Shared SQL building blocks for every dashboard query.
 *
 * All placeholders are allocated through SqlParams, so clauses produced by
 * different builders can be combined freely without manual `$n` bookkeeping.
 * Filter values are always bound as parameters; only server-defined
 * identifiers are interpolated.
 */
import { getQueryExecutor } from "../../../database/queryExecutor.js";
import { TICKET_STATUS } from "../../tickets/ticket.constants.js";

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

/* ---------------------------------------------------------------------------
 * Ticket status vocabulary
 * ------------------------------------------------------------------------- */

/** Status codes counted as "open" in KPIs such as "Open tickets created by me". */
export const OPEN_STATUS_CODES = Object.freeze([TICKET_STATUS.OPEN]);

/** Status codes that end a ticket's lifecycle. */
export const CLOSED_STATUS_CODES = Object.freeze([TICKET_STATUS.CLOSED]);

/** Every status except the closed ones: the active backlog. */
export const ACTIVE_STATUS_CODES = Object.freeze(
  Object.values(TICKET_STATUS).filter((code) => !CLOSED_STATUS_CODES.includes(code)),
);

const CLOSED_STATUS_IDS = `(
  SELECT closed_lookup.id::text FROM ticket_statuses closed_lookup
  WHERE closed_lookup.code IN (${CLOSED_STATUS_CODES.map((code) => `'${code}'`).join(", ")})
)`;

/**
 * Status transitions recorded in `ticket_lifecycle_events` (`new_value` and
 * `old_value` hold status ids): a ticket closing, and a closed ticket
 * reopening.
 */
export const closedTransition = (e = "e") =>
  `${e}.event_type = 'STATUS' AND ${e}.new_value IN ${CLOSED_STATUS_IDS}`;

export const reopenedTransition = (e = "e") =>
  `${e}.event_type = 'STATUS' AND ${e}.old_value IN ${CLOSED_STATUS_IDS} AND ${e}.new_value NOT IN ${CLOSED_STATUS_IDS}`;

/* ---------------------------------------------------------------------------
 * Time buckets
 * ------------------------------------------------------------------------- */

export const GRANULARITY = Object.freeze({ DAY: "day", WEEK: "week", MONTH: "month" });

/** Longest period (days) still shown per day / per week. */
const GRANULARITY_LIMITS = Object.freeze({ day: 45, week: 180 });
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Bucket size that keeps a trend readable: days for up to ~6 weeks, weeks
 * for up to ~6 months, months beyond (and when the period is open-ended).
 */
export function granularityFor({ periodStart, periodEnd } = {}, now = new Date()) {
  if (!periodStart) return GRANULARITY.MONTH;
  const days = ((periodEnd ? new Date(periodEnd) : now) - new Date(periodStart)) / DAY_MS;
  if (days <= GRANULARITY_LIMITS.day) return GRANULARITY.DAY;
  if (days <= GRANULARITY_LIMITS.week) return GRANULARITY.WEEK;
  return GRANULARITY.MONTH;
}

const GRANULARITIES = new Set(Object.values(GRANULARITY));

/** `YYYY-MM-DD` start of the bucket containing `column`. */
export function periodBucket(granularity, column) {
  if (!GRANULARITIES.has(granularity)) throw new Error(`Unknown granularity '${granularity}'.`);
  return `TO_CHAR(DATE_TRUNC('${granularity}', ${column}), 'YYYY-MM-DD')`;
}

/** Ticket is not closed (the open backlog). */
export const isOpenTicket = (alias = "t") => `${alias}.status_id::text NOT IN ${CLOSED_STATUS_IDS}`;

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
