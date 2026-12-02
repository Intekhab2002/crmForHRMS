import { getQueryExecutor } from "../../../database/queryExecutor.js";
import { calculateBusinessSeconds } from "../../sla/businessTime.service.js";

const ex = (tx) => getQueryExecutor(tx);

/**
 * SLA runs in report scope, each evaluated AS AT THE DATA CUT-OFF.
 *
 * Sources
 *   HISTORY  ticket_sla_run_history: runs archived when they finished.
 *   RUNTIME  ticket_sla: the current run, while it is not yet archived.
 *
 * A run is archived with its FINAL state. When that state was reached after
 * the cut-off (e.g. a November run completed on 3 December, reported for
 * November), the archived values describe the future, not the cut-off. Such
 * runs, and every runtime run, are therefore re-evaluated from their
 * execution segments, exactly as the live run is. Only history rows that
 * finished by the cut-off use their recorded values.
 *
 * This keeps a report reproducible: regenerating it later returns the same
 * numbers whether or not its runs have been archived in the meantime.
 *
 * Parameters: $1 periodStart, $2 periodEnd, $3 dataCutoff, then optional
 * policy ids and statuses.
 */
export function buildRunScopeQuery(input = {}) {
  const params = [input.periodStart, input.periodEnd, input.dataCutoff];
  const policyClause = (alias) =>
    input.policyIds?.length ? `AND ${alias}.sla_policy_id = ANY($4::uuid[])` : "";

  if (input.policyIds?.length) params.push(input.policyIds);

  let statusClause = "";
  if (input.statuses?.length) {
    params.push(input.statuses);
    statusClause = `WHERE evaluated.status = ANY($${params.length}::text[])`;
  }

  const scope = (alias) => `
        ${alias}.activated_at >= $1::timestamptz
        AND ${alias}.activated_at < $2::timestamptz
        AND ${alias}.activated_at <= $3::timestamptz
        ${policyClause(alias)}`;

  const text = `
    WITH scoped_runs AS (
      SELECT
        'HISTORY'::text AS source,
        h.id,
        tsx.id AS ticket_sla_id,
        h.ticket_id,
        h.run_number,
        h.sla_policy_id,
        h.status AS recorded_status,
        h.activated_at,
        h.paused_at,
        h.stopped_at,
        h.completed_at,
        h.breached_at,
        h.breached_elapsed_business_minutes,
        h.breached_target_resolution_minutes,
        h.target_resolution_minutes,
        h.elapsed_business_minutes AS recorded_elapsed_business_minutes,
        h.remaining_business_minutes AS recorded_remaining_business_minutes,
        h.activation_field_key,
        h.activation_field_value_key,
        h.duration_field_key,
        h.duration_field_value_key,
        h.policy_snapshot,
        COALESCE(
          COALESCE(h.completed_at, h.stopped_at) <= $3::timestamptz,
          FALSE
        ) AS final_at_cutoff
      FROM ticket_sla_run_history h
      LEFT JOIN ticket_sla tsx ON tsx.ticket_id = h.ticket_id
      WHERE ${scope("h")}

      UNION ALL

      SELECT
        'RUNTIME'::text,
        ts.id,
        ts.id,
        ts.ticket_id,
        ts.run_number,
        ts.sla_policy_id,
        ts.status,
        ts.activated_at,
        ts.paused_at,
        ts.stopped_at,
        ts.completed_at,
        ts.breached_at,
        ts.breached_elapsed_business_minutes,
        ts.breached_target_resolution_minutes,
        ts.target_resolution_minutes,
        ts.elapsed_business_minutes,
        ts.remaining_business_minutes,
        ts.activation_field_key,
        ts.activation_field_value_key,
        ts.duration_field_key,
        ts.duration_field_value_key,
        ts.policy_snapshot,
        FALSE
      FROM ticket_sla ts
      WHERE ${scope("ts")}
        AND NOT EXISTS (
          SELECT 1
          FROM ticket_sla_run_history archived
          WHERE archived.ticket_id = ts.ticket_id
            AND archived.run_number = ts.run_number
        )
    ),
    evaluated AS (
      SELECT
        s.source,
        s.id,
        s.ticket_id,
        t.ticket_number,
        t.created_at AS ticket_created_at,
        t.updated_at AS ticket_updated_at,
        s.run_number,
        s.sla_policy_id,
        COALESCE(s.policy_snapshot->'policy'->>'code', p.code) AS policy_code,
        COALESCE(s.policy_snapshot->'policy'->>'name', p.name) AS policy_name,

        CASE
          WHEN s.final_at_cutoff THEN s.recorded_status
          WHEN s.completed_at <= $3::timestamptz THEN 'COMPLETED'
          WHEN s.breached_at <= $3::timestamptz THEN 'BREACHED'
          WHEN s.stopped_at <= $3::timestamptz THEN 'STOPPED'
          WHEN COALESCE(seg.open_segment_count, 0) > 0 THEN 'RUNNING'
          WHEN COALESCE(seg.has_paused_segment, FALSE) THEN 'PAUSED'
          WHEN s.source = 'RUNTIME' THEN s.recorded_status
          -- Archived run that finished after the cut-off and had no running
          -- segment at the cut-off: its clock was not running.
          ELSE 'PAUSED'
        END AS status,

        s.activated_at,
        -- Timestamps after the cut-off are not part of the reported state.
        CASE WHEN s.paused_at <= $3::timestamptz THEN s.paused_at END AS paused_at,
        CASE WHEN s.stopped_at <= $3::timestamptz THEN s.stopped_at END AS stopped_at,
        CASE WHEN s.completed_at <= $3::timestamptz THEN s.completed_at END AS completed_at,
        CASE WHEN s.breached_at <= $3::timestamptz THEN s.breached_at END AS breached_at,
        CASE WHEN s.breached_at <= $3::timestamptz
          THEN s.breached_elapsed_business_minutes END AS breached_elapsed_business_minutes,
        CASE WHEN s.breached_at <= $3::timestamptz
          THEN s.breached_target_resolution_minutes END AS breached_target_resolution_minutes,

        s.target_resolution_minutes,
        s.recorded_elapsed_business_minutes,
        s.recorded_remaining_business_minutes,
        s.activation_field_key,
        s.activation_field_value_key,
        s.duration_field_key,
        s.duration_field_value_key,
        s.policy_snapshot,
        s.final_at_cutoff,

        COALESCE(seg.closed_consumed_seconds, 0) AS closed_consumed_seconds,
        COALESCE(seg.open_segment_count, 0) AS open_segment_count,
        seg.active_segment_started_at,

        t.assigned_user_id,
        t.department_id,
        t.organization_id,
        u.username AS assigned_username,
        d.name AS department_name,
        o.name AS organization_name
      FROM scoped_runs s
      JOIN tickets t ON t.id = s.ticket_id
      LEFT JOIN sla_policies p ON p.id = s.sla_policy_id
      LEFT JOIN display_users u ON u.id = t.assigned_user_id
      LEFT JOIN departments d ON d.id = t.department_id
      LEFT JOIN organizations o ON o.id = t.organization_id
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*) FILTER (
            WHERE seg.ended_at IS NULL OR seg.ended_at > $3::timestamptz
          ) AS open_segment_count,
          BOOL_OR(
            seg.status = 'PAUSED'
            AND seg.ended_at IS NOT NULL
            AND seg.ended_at <= $3::timestamptz
          ) AS has_paused_segment,
          MAX(seg.started_at) FILTER (
            WHERE seg.ended_at IS NULL OR seg.ended_at > $3::timestamptz
          ) AS active_segment_started_at,
          SUM(
            CASE
              WHEN seg.ended_at IS NOT NULL AND seg.ended_at <= $3::timestamptz
              THEN COALESCE(seg.consumed_business_seconds, seg.consumed_minutes * 60, 0)
              ELSE 0
            END
          ) AS closed_consumed_seconds
        FROM ticket_sla_segments seg
        WHERE NOT s.final_at_cutoff
          AND seg.ticket_sla_id = s.ticket_sla_id
          AND seg.run_number = s.run_number
          AND seg.started_at <= $3::timestamptz
      ) seg ON TRUE
    )
    SELECT *
    FROM evaluated
    ${statusClause}
    ORDER BY activated_at, ticket_id, run_number
  `;

  return { text, params };
}

function resolveRunCalendar(policySnapshot) {
  const policy = policySnapshot?.policy;

  if (
    !policy?.timezone ||
    !policy?.workdayStartTime ||
    !policy?.workdayEndTime ||
    !Array.isArray(policy.holidays)
  ) {
    return null;
  }

  return {
    calendar: {
      timezone: policy.timezone,
      business_hours_per_day: policy.businessHoursPerDay,
      workday_start_time: policy.workdayStartTime,
      workday_end_time: policy.workdayEndTime,
      include_saturday: Boolean(policy.includeSaturday),
      include_sunday: Boolean(policy.includeSunday),
    },
    holidays: policy.holidays
      .map((holiday) => {
        const date =
          typeof holiday === "string"
            ? holiday
            : (holiday?.holiday_date ?? holiday?.holidayDate);
        return date ? { holiday_date: date } : null;
      })
      .filter(Boolean),
  };
}

export { resolveRunCalendar };

function runLabel(row) {
  return `${row.ticket_id}:${row.run_number}`;
}

/** Business seconds consumed by the run up to the cut-off. */
export function elapsedSecondsAtCutoff(row, dataCutoff) {
  const closedSeconds = Number(row.closed_consumed_seconds || 0);

  if (!Number.isFinite(closedSeconds) || closedSeconds < 0) {
    throw new Error(`Invalid closed segment consumption for SLA run ${runLabel(row)}.`);
  }

  const openCount = Number(row.open_segment_count || 0);

  if (openCount > 1) {
    throw new Error(`Multiple active segments found for SLA run ${runLabel(row)}.`);
  }

  if (openCount === 0) return closedSeconds;

  const resolved = resolveRunCalendar(row.policy_snapshot);
  const start = new Date(row.active_segment_started_at).getTime();
  const end = new Date(dataCutoff).getTime();

  if (!resolved || !Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    throw new Error(
      `Unable to calculate cutoff elapsed time because calendar snapshot is incomplete for SLA run ${runLabel(row)}.`,
    );
  }

  return (
    closedSeconds +
    calculateBusinessSeconds({
      startAt: row.active_segment_started_at,
      endAt: dataCutoff,
      calendar: resolved.calendar,
      holidays: resolved.holidays,
    })
  );
}

/** Maps an evaluated SQL row to the report run contract. */
export function toReportRun(row, dataCutoff) {
  const {
    closed_consumed_seconds: _closed,
    open_segment_count: _open,
    active_segment_started_at: _active,
    recorded_elapsed_business_minutes: recordedElapsed,
    recorded_remaining_business_minutes: recordedRemaining,
    final_at_cutoff: finalAtCutoff,
    ...run
  } = row;

  if (finalAtCutoff) {
    return {
      ...run,
      elapsed_business_minutes: recordedElapsed,
      remaining_business_minutes: recordedRemaining,
    };
  }

  const elapsedSeconds = elapsedSecondsAtCutoff(row, dataCutoff);
  const targetSeconds = Number(run.target_resolution_minutes || 0) * 60;

  return {
    ...run,
    elapsed_business_seconds: elapsedSeconds,
    elapsed_business_minutes: Math.floor(elapsedSeconds / 60),
    remaining_business_minutes:
      targetSeconds > 0
        ? Math.floor(Math.max(targetSeconds - elapsedSeconds, 0) / 60)
        : null,
  };
}

/** All SLA runs in report scope, evaluated as at input.dataCutoff. */
export async function listRuns(input, tx = null) {
  const { text, params } = buildRunScopeQuery(input);
  const result = await ex(tx).query(text, params);

  return result.rows.map((row) => toReportRun(row, input.dataCutoff));
}

export default Object.freeze({
  buildRunScopeQuery,
  elapsedSecondsAtCutoff,
  toReportRun,
  listRuns,
});
