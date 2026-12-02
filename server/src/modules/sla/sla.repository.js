import { getQueryExecutor } from "../../database/queryExecutor.js";

const POLICY_SELECT = `
SELECT p.*, c.code AS calendar_code, c.name AS calendar_name,
 c.timezone AS calendar_timezone, c.business_hours_per_day,
 c.workday_start_time, c.workday_end_time,
 c.include_saturday, c.include_sunday
FROM sla_policies p
JOIN sla_calendars c ON c.id = p.calendar_id
`;

const CALENDAR_SELECT = `
SELECT id, code, name, timezone, business_hours_per_day,
 workday_start_time, workday_end_time, include_saturday,
 include_sunday, is_active, created_at, updated_at
FROM sla_calendars
`;

const TICKET_SELECT = `
SELECT t.*,
 dc.code AS dependency_category_code,
 dc.name AS dependency_category_name,
 sv.code AS severity_code,
 sv.name AS severity_name,
 st.code AS status_code,
 st.name AS status_name
FROM tickets t
LEFT JOIN ticket_dependency_categories dc ON dc.id=t.dependency_category_id
LEFT JOIN ticket_severities sv ON sv.id=t.severity_id
LEFT JOIN ticket_statuses st ON st.id=t.status_id
`;

const SLA_SELECT = `
SELECT ts.*, p.code AS policy_code, p.name AS policy_name,
 c.code AS calendar_code, c.name AS calendar_name,
 c.timezone AS calendar_timezone, c.business_hours_per_day,
 c.workday_start_time, c.workday_end_time,
 c.include_saturday, c.include_sunday
FROM ticket_sla ts
LEFT JOIN sla_policies p ON p.id=ts.sla_policy_id
LEFT JOIN sla_calendars c ON c.id=p.calendar_id
`;

const ex = (tx) => getQueryExecutor(tx);

/** Builds an ILIKE "contains" pattern with LIKE wildcards escaped. */
const containsPattern = (value) =>
  `%${String(value).replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

/**
 * Builds a WHERE clause for code/name search and the is_active filter, used
 * by every paginated SLA list query.
 */
function buildListFilter({ search = null, isActive = null }, alias = "") {
  const prefix = alias ? `${alias}.` : "";
  const where = [];
  const params = [];

  if (search) {
    params.push(containsPattern(search));
    where.push(
      `(${prefix}code ILIKE $${params.length} OR ${prefix}name ILIKE $${params.length})`,
    );
  }

  if (typeof isActive === "boolean") {
    params.push(isActive);
    where.push(`${prefix}is_active=$${params.length}`);
  }

  return {
    clause: where.length ? `WHERE ${where.join(" AND ")}` : "",
    params,
  };
}

async function paginate({ countSql, rowsSql, params, page, limit }, tx) {
  const executor = ex(tx);
  const offsetIndex = params.length + 2;
  const [count, rows] = await Promise.all([
    executor.query(countSql, params),
    executor.query(
      `${rowsSql} LIMIT $${params.length + 1} OFFSET $${offsetIndex}`,
      [...params, limit, (page - 1) * limit],
    ),
  ]);

  return { rows: rows.rows, total: Number(count.rows[0]?.total ?? 0) };
}

async function onePolicy(id, tx = null) {
  const r = await ex(tx).query(`${POLICY_SELECT} WHERE p.id=$1 LIMIT 1`, [id]);
  return r.rows[0] ?? null;
}
async function listPolicies(
  { page = 1, limit = 20, search = null, isActive = null } = {},
  tx = null,
) {
  const { clause, params } = buildListFilter({ search, isActive }, "p");

  return paginate(
    {
      countSql: `SELECT COUNT(*)::bigint total FROM sla_policies p ${clause}`,
      rowsSql: `${POLICY_SELECT} ${clause} ORDER BY p.priority DESC,p.effective_from DESC,p.name`,
      params,
      page,
      limit,
    },
    tx,
  );
}

const APPLICABLE_POLICY_FILTER = `
 p.is_active=TRUE AND c.is_active=TRUE
 AND p.effective_from <= $3
 AND (p.effective_to IS NULL OR p.effective_to > $3)`;

const APPLICABLE_POLICY_ORDER =
  "ORDER BY p.priority DESC,p.effective_from DESC,p.created_at DESC LIMIT 1";

async function applicablePolicy(field, value, at, tx = null) {
  return applicablePolicyForValues([{ field, value }], at, tx);
}

/**
 * Resolves the highest-precedence active policy for any of the supplied
 * (trigger field, trigger value) pairs in a single query.
 */
async function applicablePolicyForValues(pairs, at, tx = null) {
  const valid = (pairs ?? []).filter((pair) => pair?.field && pair?.value);

  if (!valid.length) {
    return null;
  }

  const r = await ex(tx).query(
    `${POLICY_SELECT}
 JOIN unnest($1::text[], $2::text[]) AS candidate(field_key, value_key)
   ON candidate.field_key = p.trigger_field_key
  AND candidate.value_key = p.trigger_value_key
 WHERE ${APPLICABLE_POLICY_FILTER}
 ${APPLICABLE_POLICY_ORDER}`,
    [valid.map((pair) => pair.field), valid.map((pair) => pair.value), at],
  );
  return r.rows[0] ?? null;
}

/**
 * Serializes policy writes for one trigger so the overlap check below cannot
 * race with a concurrent create/update.
 */
async function lockPolicyTrigger(field, value, tx) {
  await ex(tx).query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `sla_policy:${field}:${value}`,
  ]);
}

/**
 * Finds another active policy with the same trigger and priority whose
 * effective window overlaps [effectiveFrom, effectiveTo).
 */
async function findOverlappingPolicy(
  { excludeId = null, field, value, priority, effectiveFrom, effectiveTo },
  tx = null,
) {
  const r = await ex(tx).query(
    `SELECT id, code, name
       FROM sla_policies
      WHERE is_active = TRUE
        AND trigger_field_key = $1
        AND trigger_value_key = $2
        AND priority = $3
        AND ($4::uuid IS NULL OR id <> $4::uuid)
        AND tstzrange(effective_from, effective_to, '[)')
            && tstzrange(COALESCE($5::timestamptz, CURRENT_TIMESTAMP), $6::timestamptz, '[)')
      LIMIT 1`,
    [field, value, priority, excludeId, effectiveFrom ?? null, effectiveTo ?? null],
  );
  return r.rows[0] ?? null;
}
async function createPolicy(d, tx = null) {
  const r = await ex(tx).query(
    `INSERT INTO sla_policies
 (code,name,description,is_active,trigger_field_key,trigger_value_key,duration_field_key,calendar_id,priority,effective_from,effective_to,created_by_user_id,updated_by_user_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10,CURRENT_TIMESTAMP),$11,$12,$12) RETURNING id`,
    [
      d.code,
      d.name,
      d.description ?? null,
      d.isActive ?? true,
      d.triggerFieldKey,
      d.triggerValueKey,
      d.durationFieldKey,
      d.calendarId,
      d.priority ?? 100,
      d.effectiveFrom ?? null,
      d.effectiveTo ?? null,
      d.actorUserId ?? null,
    ],
  );
  return onePolicy(r.rows[0].id, tx);
}
async function updatePolicy(id, d, tx = null) {
  const r = await ex(tx).query(
    `UPDATE sla_policies SET
 code=COALESCE($2,code),name=COALESCE($3,name),description=CASE WHEN $4::boolean THEN $5 ELSE description END,
 is_active=COALESCE($6,is_active),trigger_field_key=COALESCE($7,trigger_field_key),
 trigger_value_key=COALESCE($8,trigger_value_key),duration_field_key=COALESCE($9,duration_field_key),
 calendar_id=COALESCE($10,calendar_id),priority=COALESCE($11,priority),
 effective_from=COALESCE($12,effective_from),effective_to=CASE WHEN $13::boolean THEN $14 ELSE effective_to END,
 updated_by_user_id=$15 WHERE id=$1 RETURNING id`,
    [
      id,
      d.code ?? null,
      d.name ?? null,
      Object.hasOwn(d, "description"),
      d.description ?? null,
      d.isActive ?? null,
      d.triggerFieldKey ?? null,
      d.triggerValueKey ?? null,
      d.durationFieldKey ?? null,
      d.calendarId ?? null,
      d.priority ?? null,
      d.effectiveFrom ?? null,
      Object.hasOwn(d, "effectiveTo"),
      d.effectiveTo ?? null,
      d.actorUserId ?? null,
    ],
  );
  return r.rows[0] ? onePolicy(id, tx) : null;
}
async function setPolicyActive(id, active, actor, tx = null) {
  const r = await ex(tx).query(
    `UPDATE sla_policies SET is_active=$2,updated_by_user_id=$3 WHERE id=$1 RETURNING id`,
    [id, active, actor ?? null],
  );
  return r.rows[0] ? onePolicy(id, tx) : null;
}
async function oneCalendar(id, tx = null) {
  const r = await ex(tx).query(`${CALENDAR_SELECT} WHERE id=$1 LIMIT 1`, [id]);
  return r.rows[0] ?? null;
}
async function listCalendars(
  { page = 1, limit = 20, search = null, isActive = null } = {},
  tx = null,
) {
  const { clause, params } = buildListFilter({ search, isActive });

  return paginate(
    {
      countSql: `SELECT COUNT(*)::bigint total FROM sla_calendars ${clause}`,
      rowsSql: `${CALENDAR_SELECT} ${clause} ORDER BY name`,
      params,
      page,
      limit,
    },
    tx,
  );
}
async function createCalendar(d, tx = null) {
  const r = await ex(tx).query(
    `INSERT INTO sla_calendars(code,name,timezone,business_hours_per_day,workday_start_time,workday_end_time,include_saturday,include_sunday,is_active)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [
      d.code,
      d.name,
      d.timezone,
      d.businessHoursPerDay,
      d.workdayStartTime,
      d.workdayEndTime,
      d.includeSaturday,
      d.includeSunday,
      d.isActive,
    ],
  );
  return oneCalendar(r.rows[0].id, tx);
}
async function updateCalendar(id, d, tx = null) {
  const r = await ex(tx).query(
    `UPDATE sla_calendars SET
 code=COALESCE($2,code),name=COALESCE($3,name),timezone=COALESCE($4,timezone),
 business_hours_per_day=COALESCE($5,business_hours_per_day),
 workday_start_time=COALESCE($6,workday_start_time),workday_end_time=COALESCE($7,workday_end_time),
 include_saturday=COALESCE($8,include_saturday),include_sunday=COALESCE($9,include_sunday),
 is_active=COALESCE($10,is_active) WHERE id=$1 RETURNING id`,
    [
      id,
      d.code ?? null,
      d.name ?? null,
      d.timezone ?? null,
      d.businessHoursPerDay ?? null,
      d.workdayStartTime ?? null,
      d.workdayEndTime ?? null,
      d.includeSaturday ?? null,
      d.includeSunday ?? null,
      d.isActive ?? null,
    ],
  );
  return r.rows[0] ? oneCalendar(id, tx) : null;
}
async function setCalendarActive(id, active, tx = null) {
  const r = await ex(tx).query(
    `UPDATE sla_calendars SET is_active=$2 WHERE id=$1 RETURNING id`,
    [id, active],
  );
  return r.rows[0] ? oneCalendar(id, tx) : null;
}
async function listHolidays(calendarId, { year = null } = {}, tx = null) {
  const params = [calendarId],
    where = ["calendar_id=$1", "is_active=TRUE"];
  if (year) {
    params.push(`${year}-01-01`, `${year + 1}-01-01`);
    where.push("holiday_date >= $2::date", "holiday_date < $3::date");
  }
  const r = await ex(tx).query(
    `SELECT
    id,
    calendar_id,
    holiday_date::text AS holiday_date,
    name,
    is_active,
    created_at,
    updated_at
   FROM sla_calendar_holidays
   WHERE ${where.join(" AND ")}
   ORDER BY holiday_date`,
    params,
  );
  return r.rows;
}
async function oneHoliday(id, tx = null) {
  const r = await ex(tx).query(
    `SELECT id, calendar_id, holiday_date::text AS holiday_date, name,
            is_active, created_at, updated_at
       FROM sla_calendar_holidays
      WHERE id=$1
      LIMIT 1`,
    [id],
  );
  return r.rows[0] ?? null;
}

/**
 * Creates a holiday. A previously removed (inactive) holiday on the same
 * date is reactivated instead of violating the (calendar, date) unique key.
 * Returns null when an active holiday already exists for that date.
 */
async function createHoliday(d, tx = null) {
  const r = await ex(tx).query(
    `INSERT INTO sla_calendar_holidays(calendar_id,holiday_date,name,is_active)
     VALUES($1,$2::date,$3,$4)
     ON CONFLICT (calendar_id, holiday_date)
     DO UPDATE SET name = EXCLUDED.name,
                   is_active = EXCLUDED.is_active,
                   updated_at = CURRENT_TIMESTAMP
     WHERE sla_calendar_holidays.is_active = FALSE
     RETURNING id`,
    [d.calendarId, d.holidayDate, d.name, d.isActive ?? true],
  );
  return r.rows[0] ? oneHoliday(r.rows[0].id, tx) : null;
}
async function updateHoliday(id, d, tx = null) {
  const r = await ex(tx).query(
    `UPDATE sla_calendar_holidays SET holiday_date=COALESCE($2,holiday_date),name=COALESCE($3,name),is_active=COALESCE($4,is_active) WHERE id=$1 RETURNING id`,
    [id, d.holidayDate ?? null, d.name ?? null, d.isActive ?? null],
  );
  return r.rows[0] ? oneHoliday(id, tx) : null;
}
/**
 * Upserts holidays for one calendar in a single statement. Existing dates
 * (active or inactive) are renamed and reactivated.
 */
async function importHolidays(calendarId, rows, tx = null) {
  if (!rows.length) {
    return { created: 0, updated: 0, total: 0 };
  }

  const r = await ex(tx).query(
    `
      INSERT INTO sla_calendar_holidays (calendar_id, holiday_date, name, is_active)
      SELECT $1, item.holiday_date, item.name, TRUE
        FROM unnest($2::date[], $3::text[]) AS item(holiday_date, name)
      ON CONFLICT (calendar_id, holiday_date)
      DO UPDATE SET
        name = EXCLUDED.name,
        is_active = TRUE,
        updated_at = CURRENT_TIMESTAMP
      RETURNING (xmax = 0) AS inserted
    `,
    [
      calendarId,
      rows.map((row) => row.holidayDate),
      rows.map((row) => row.name),
    ],
  );

  const created = r.rows.filter((row) => row.inserted).length;

  return {
    created,
    updated: r.rows.length - created,
    total: r.rows.length,
  };
}
async function oneTicket(id, tx = null) {
  const r = await ex(tx).query(`${TICKET_SELECT} WHERE t.id=$1 LIMIT 1`, [id]);
  return r.rows[0] ?? null;
}
async function oneTicketSla(ticketId, tx = null) {
  const r = await ex(tx).query(
    `
      ${SLA_SELECT}
      WHERE ts.ticket_id=$1
      ORDER BY ts.run_number DESC
      LIMIT 1
    `,
    [ticketId],
  );

  return r.rows[0] ?? null;
}

async function nextTicketSlaRunNumber(ticketId, tx = null) {
  const r = await ex(tx).query(
    `
      SELECT COALESCE(
        GREATEST(
          COALESCE(
            (
              SELECT MAX(run_number)
              FROM ticket_sla_run_history
              WHERE ticket_id=$1
            ),
            0
          ),
          COALESCE(
            (
              SELECT MAX(run_number)
              FROM ticket_sla
              WHERE ticket_id=$1
            ),
            0
          )
        ),
        0
      ) + 1 AS next_run_number
    `,
    [ticketId],
  );

  return Number(r.rows[0]?.next_run_number ?? 1);
}

async function runningSlas(limit = 500, tx = null) {
  const r = await ex(tx).query(
    `${SLA_SELECT}
 WHERE ts.status IN ('RUNNING', 'BREACHED')
 ORDER BY ts.last_calculated_at NULLS FIRST
 LIMIT $1`,
    [limit],
  );
  return r.rows;
}

async function oneTicketSlaById(id, tx = null) {
  const r = await ex(tx).query(`${SLA_SELECT} WHERE ts.id=$1 LIMIT 1`, [id]);

  return r.rows[0] ?? null;
}

async function archiveTicketSlaRun(ticketSlaId, tx = null) {
  const runtime = await oneTicketSlaById(ticketSlaId, tx);

  if (!runtime) {
    return null;
  }

  await ex(tx).query(
    `
      INSERT INTO ticket_sla_run_history (
        ticket_id,
        run_number,
        sla_policy_id,
        status,
        activated_at,
        paused_at,
        stopped_at,
        completed_at,
        breached_at,
        breached_elapsed_business_minutes,
        breached_target_resolution_minutes,
        target_resolution_minutes,
        elapsed_business_minutes,
        elapsed_business_seconds,
        remaining_business_minutes,
        activation_field_key,
        activation_field_value_key,
        duration_field_key,
        duration_field_value_key,
        policy_snapshot
      )
      VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
        $11,$12,$13,$14,$15,$16,$17,$18,$19,$20
      )
      ON CONFLICT (ticket_id, run_number)
      DO UPDATE SET
      sla_policy_id = EXCLUDED.sla_policy_id,
      status = EXCLUDED.status,
      activated_at = EXCLUDED.activated_at,
      paused_at = EXCLUDED.paused_at,
      stopped_at = EXCLUDED.stopped_at,
      completed_at = EXCLUDED.completed_at,
      breached_at = EXCLUDED.breached_at,
      breached_elapsed_business_minutes =
  EXCLUDED.breached_elapsed_business_minutes,
      breached_target_resolution_minutes =
  EXCLUDED.breached_target_resolution_minutes,
      target_resolution_minutes = EXCLUDED.target_resolution_minutes,
      elapsed_business_minutes = EXCLUDED.elapsed_business_minutes,
      elapsed_business_seconds = EXCLUDED.elapsed_business_seconds,
      remaining_business_minutes = EXCLUDED.remaining_business_minutes,
      activation_field_key = EXCLUDED.activation_field_key,
      activation_field_value_key = EXCLUDED.activation_field_value_key,
      duration_field_key = EXCLUDED.duration_field_key,
      duration_field_value_key = EXCLUDED.duration_field_value_key,
      policy_snapshot = EXCLUDED.policy_snapshot,
      updated_at = CURRENT_TIMESTAMP
    `,
    [
      runtime.ticket_id,
      runtime.run_number,
      runtime.sla_policy_id,
      runtime.status,
      runtime.activated_at,
      runtime.paused_at,
      runtime.stopped_at,
      runtime.completed_at,
      runtime.breached_at,
      runtime.breached_elapsed_business_minutes,
      runtime.breached_target_resolution_minutes,
      runtime.target_resolution_minutes,
      runtime.elapsed_business_minutes,
      runtime.elapsed_business_seconds ??
        Number(runtime.elapsed_business_minutes ?? 0) * 60,
      runtime.remaining_business_minutes,
      runtime.activation_field_key,
      runtime.activation_field_value_key,
      runtime.duration_field_key,
      runtime.duration_field_value_key,
      runtime.policy_snapshot ?? {},
    ],
  );

  return runtime;
}

async function upsertTicketSla(d, tx = null) {
  const elapsedSeconds =
    d.elapsedBusinessSeconds ?? Number(d.elapsedBusinessMinutes ?? 0) * 60;

  await ex(tx).query(
    `
    INSERT INTO ticket_sla (
      ticket_id,
      run_number,
      sla_policy_id,
      status,
      activated_at,
      paused_at,
      stopped_at,
      completed_at,
      breached_at,
      breached_elapsed_business_minutes,
      breached_target_resolution_minutes,
      target_resolution_minutes,
      elapsed_business_minutes,
      elapsed_business_seconds,
      remaining_business_minutes,
      last_calculated_at,
      activation_field_key,
      activation_field_value_key,
      duration_field_key,
      duration_field_value_key,
      policy_snapshot
    )
    VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
      $12,$13,$14,$15,$16,$17,$18,$19,$20,$21
    )
    ON CONFLICT (ticket_id)
    DO UPDATE SET
      run_number = EXCLUDED.run_number,
      sla_policy_id = EXCLUDED.sla_policy_id,
      status = EXCLUDED.status,
      activated_at = EXCLUDED.activated_at,
      paused_at = EXCLUDED.paused_at,
      stopped_at = EXCLUDED.stopped_at,
      completed_at = EXCLUDED.completed_at,
      breached_at = EXCLUDED.breached_at,
      breached_elapsed_business_minutes =
        EXCLUDED.breached_elapsed_business_minutes,
      breached_target_resolution_minutes =
        EXCLUDED.breached_target_resolution_minutes,
      target_resolution_minutes =
        EXCLUDED.target_resolution_minutes,
      elapsed_business_minutes =
        EXCLUDED.elapsed_business_minutes,
      elapsed_business_seconds =
        EXCLUDED.elapsed_business_seconds,
      remaining_business_minutes =
        EXCLUDED.remaining_business_minutes,
      last_calculated_at = EXCLUDED.last_calculated_at,
      activation_field_key = EXCLUDED.activation_field_key,
      activation_field_value_key = EXCLUDED.activation_field_value_key,
      duration_field_key = EXCLUDED.duration_field_key,
      duration_field_value_key = EXCLUDED.duration_field_value_key,
      policy_snapshot = EXCLUDED.policy_snapshot
    RETURNING id
    `,
    [
      d.ticketId,
      d.runNumber ?? 1,
      d.slaPolicyId ?? null,
      d.status,
      d.activatedAt ?? null,
      d.pausedAt ?? null,
      d.stoppedAt ?? null,
      d.completedAt ?? null,
      d.breachedAt ?? null,
      d.breachedElapsedBusinessMinutes ?? null,
      d.breachedTargetResolutionMinutes ?? null,
      d.targetResolutionMinutes ?? null,
      d.elapsedBusinessMinutes ?? 0,
      elapsedSeconds,
      d.remainingBusinessMinutes ?? null,
      d.lastCalculatedAt ?? null,
      d.activationFieldKey ?? null,
      d.activationFieldValueKey ?? null,
      d.durationFieldKey ?? null,
      d.durationFieldValueKey ?? null,
      d.policySnapshot ?? {},
    ],
  );

  return oneTicketSla(d.ticketId, tx);
}

async function updateTicketSla(id, d, tx = null) {
  const map = [
    ["status", d.status],
    ["activated_at", d.activatedAt],
    ["paused_at", d.pausedAt],
    ["stopped_at", d.stoppedAt],
    ["completed_at", d.completedAt],
    ["breached_at", d.breachedAt],
    ["target_resolution_minutes", d.targetResolutionMinutes],
    ["elapsed_business_minutes", d.elapsedBusinessMinutes],
    ["elapsed_business_seconds", d.elapsedBusinessSeconds],
    ["remaining_business_minutes", d.remainingBusinessMinutes],
    ["last_calculated_at", d.lastCalculatedAt],
    ["activation_field_key", d.activationFieldKey],
    ["activation_field_value_key", d.activationFieldValueKey],
    ["duration_field_key", d.durationFieldKey],
    ["duration_field_value_key", d.durationFieldValueKey],
    ["policy_snapshot", d.policySnapshot],
    ["breached_elapsed_business_minutes", d.breachedElapsedBusinessMinutes],
    ["breached_target_resolution_minutes", d.breachedTargetResolutionMinutes],
  ];
  const set = [],
    params = [id];
  let i = 2;
  for (const [col, v] of map)
    if (v !== undefined) {
      set.push(`${col}=$${i++}`);
      params.push(col === "policy_snapshot" ? JSON.stringify(v) : v);
    }
  if (!set.length) return null;
  const r = await ex(tx).query(
    `UPDATE ticket_sla SET ${set.join(",")} WHERE id=$1 RETURNING ticket_id`,
    params,
  );
  return r.rows[0] ? oneTicketSla(r.rows[0].ticket_id, tx) : null;
}

async function createSegment(d, tx = null) {
  const consumedSeconds =
    d.consumedBusinessSeconds ?? Number(d.consumedMinutes ?? 0) * 60;

  const result = await ex(tx).query(
    `
    INSERT INTO ticket_sla_segments (
      ticket_sla_id,
      run_number,
      started_at,
      ended_at,
      trigger_value_key,
      duration_value_key,
      target_minutes,
      consumed_minutes,
      consumed_business_seconds,
      status,
      end_reason
    )
    VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11
    )
    RETURNING *
    `,
    [
      d.ticketSlaId,
      d.runNumber,
      d.startedAt,
      d.endedAt ?? null,
      d.triggerValueKey,
      d.durationValueKey,
      d.targetMinutes,
      d.consumedMinutes ?? 0,
      consumedSeconds,
      d.status ?? "RUNNING",
      d.endReason ?? null,
    ],
  );

  return result.rows[0];
}

/**
 * Closes the open segment of a run.
 *
 * @param {object} options
 * @param {string} options.ticketSlaId
 * @param {number} options.runNumber
 * @param {Date} options.endedAt
 * @param {number} options.consumedSeconds Business seconds consumed by the segment.
 * @param {string} options.status
 * @param {string|null} [options.endReason]
 */
async function closeSegment(
  { ticketSlaId, runNumber, endedAt, consumedSeconds, status, endReason = null },
  tx = null,
) {
  const seconds = Math.max(0, Math.floor(Number(consumedSeconds) || 0));
  const r = await ex(tx).query(
    `UPDATE ticket_sla_segments
SET
  ended_at=$3,
consumed_minutes=GREATEST($4,0),
consumed_business_seconds = GREATEST($7, 0),
  status=$5,
  end_reason=$6
WHERE id=(
  SELECT id
  FROM ticket_sla_segments
  WHERE ticket_sla_id=$1
    AND run_number=$2
    AND ended_at IS NULL
  ORDER BY started_at DESC
  LIMIT 1
)
RETURNING *`,
    [
      ticketSlaId,
      runNumber,
      endedAt,
      Math.floor(seconds / 60),
      status,
      endReason,
      seconds,
    ],
  );
  return r.rows[0] ?? null;
}
async function listSegments(id, runNumber = null, tx = null) {
  if (runNumber === null) {
    const r = await ex(tx).query(
      `
      SELECT *
      FROM ticket_sla_segments
      WHERE ticket_sla_id=$1
      ORDER BY started_at DESC
    `,
      [id],
    );

    return r.rows;
  }

  const r = await ex(tx).query(
    `
    SELECT *
    FROM ticket_sla_segments
    WHERE ticket_sla_id=$1
      AND run_number=$2
    ORDER BY started_at DESC
  `,
    [id, runNumber],
  );

  return r.rows;
}

async function findRule(policyId, value, tx = null) {
  const r = await ex(tx).query(
    `SELECT *
         FROM sla_policy_rules
         WHERE sla_policy_id = $1
           AND LOWER(field_value_key) = LOWER($2)
         LIMIT 1`,
    [policyId, value],
  );

  return r.rows[0] ?? null;
}

async function findRuleById(id, tx = null) {
  const r = await ex(tx).query(
    `
      SELECT *
      FROM sla_policy_rules
      WHERE id = $1
      LIMIT 1
    `,
    [id],
  );

  return r.rows[0] ?? null;
}
async function listRules(policyId, tx = null) {
  const r = await ex(tx).query(
    `SELECT * FROM sla_policy_rules WHERE sla_policy_id=$1 ORDER BY field_value_key`,
    [policyId],
  );
  return r.rows;
}
async function createRule(d, tx = null) {
  const r = await ex(tx).query(
    `INSERT INTO sla_policy_rules(sla_policy_id,field_value_key,resolution_minutes,is_enabled) VALUES($1,$2,$3,$4) RETURNING *`,
    [d.policyId, d.fieldValueKey, d.resolutionMinutes, d.isEnabled ?? true],
  );
  return r.rows[0];
}
async function updateRule(id, d, tx = null) {
  const r = await ex(tx).query(
    `UPDATE sla_policy_rules SET field_value_key=COALESCE($2,field_value_key),resolution_minutes=CASE WHEN $3::boolean THEN $4 ELSE resolution_minutes END,is_enabled=COALESCE($5,is_enabled) WHERE id=$1 RETURNING *`,
    [
      id,
      d.fieldValueKey ?? null,
      Object.hasOwn(d, "resolutionMinutes"),
      d.resolutionMinutes ?? null,
      d.isEnabled ?? null,
    ],
  );
  return r.rows[0] ?? null;
}

async function oneOpenSegmentForRun(ticketSlaId, runNumber, tx = null) {
  const r = await ex(tx).query(
    `
      SELECT *
      FROM ticket_sla_segments
      WHERE ticket_sla_id=$1
        AND run_number=$2
        AND ended_at IS NULL
      ORDER BY started_at DESC
      LIMIT 1
    `,
    [ticketSlaId, runNumber],
  );

  return r.rows[0] ?? null;
}

/**
 * Returns the open breach episode of a run. By default the row is locked only
 * inside a transaction (write path); read-only callers pass
 * `forUpdate: false` and never take row locks.
 */
async function activeBreachEpisode(
  ticketSlaId,
  runNumber,
  tx = null,
  { forUpdate = Boolean(tx) } = {},
) {
  const result = await ex(tx).query(
    `
      SELECT *
      FROM ticket_sla_breach_episodes
      WHERE ticket_sla_id = $1
        AND run_number = $2
        AND cleared_at IS NULL
      LIMIT 1
      ${forUpdate ? "FOR UPDATE" : ""}
    `,
    [ticketSlaId, runNumber],
  );

  return result.rows[0] ?? null;
}

async function listBreachEpisodes(ticketSlaId, runNumber = null, tx = null) {
  const result = await ex(tx).query(
    `
      SELECT *
      FROM ticket_sla_breach_episodes
      WHERE ticket_sla_id = $1
        AND ($2::integer IS NULL OR run_number = $2)
      ORDER BY run_number, episode_number
    `,
    [ticketSlaId, runNumber],
  );

  return result.rows;
}

async function createBreachEpisode(data, tx = null) {
  const result = await ex(tx).query(
    `
      INSERT INTO ticket_sla_breach_episodes (
        ticket_sla_id,
        ticket_id,
        run_number,
        episode_number,
        segment_id,
        breached_at,
        target_resolution_minutes,
        elapsed_business_seconds_at_breach
      )
      SELECT
        $1,
        $2,
        $3,
        COALESCE(MAX(episode_number), 0) + 1,
        $4,
        $5,
        $6,
        $7
      FROM ticket_sla_breach_episodes
      WHERE ticket_sla_id = $1
        AND run_number = $3
      RETURNING *
    `,
    [
      data.ticketSlaId,
      data.ticketId,
      data.runNumber,
      data.segmentId ?? null,
      data.breachedAt,
      data.targetResolutionMinutes,
      data.elapsedBusinessSecondsAtBreach,
    ],
  );

  return result.rows[0] ?? null;
}

async function clearActiveBreachEpisode(
  {
    ticketSlaId,
    runNumber,
    clearedAt,
    clearReason,
    elapsedBusinessSecondsAtClear,
  },
  tx = null,
) {
  if (!ticketSlaId || !Number.isSafeInteger(runNumber) || runNumber < 1) {
    throw new TypeError("A valid SLA runtime identity is required.");
  }

  if (!clearedAt || !clearReason) {
    throw new TypeError("Clearance timestamp and reason are required.");
  }

  if (
    !Number.isSafeInteger(elapsedBusinessSecondsAtClear) ||
    elapsedBusinessSecondsAtClear < 0
  ) {
    throw new TypeError(
      "Clearance elapsed business seconds must be a non-negative integer.",
    );
  }

  const result = await ex(tx).query(
    `
      UPDATE ticket_sla_breach_episodes
      SET
        cleared_at = $3,
        clear_reason = $4,
        elapsed_business_seconds_at_clear = $5
      WHERE ticket_sla_id = $1
        AND run_number = $2
        AND cleared_at IS NULL
      RETURNING *
    `,
    [
      ticketSlaId,
      runNumber,
      clearedAt,
      clearReason,
      elapsedBusinessSecondsAtClear,
    ],
  );

  return result.rows[0] ?? null;
}

async function lockTicketForUpdate(ticketId, tx = null) {
  const result = await ex(tx).query(
    `
      SELECT id
      FROM tickets
      WHERE id = $1::UUID
      FOR UPDATE
    `,
    [ticketId],
  );

  return Boolean(result.rows[0]);
}

export default Object.freeze({
  onePolicy,
  listPolicies,
  applicablePolicy,
  applicablePolicyForValues,
  lockPolicyTrigger,
  findOverlappingPolicy,
  createPolicy,
  updatePolicy,
  setPolicyActive,
  oneCalendar,
  listCalendars,
  createCalendar,
  updateCalendar,
  setCalendarActive,
  listHolidays,
  oneHoliday,
  createHoliday,
  updateHoliday,
  importHolidays,
  oneTicket,
  oneTicketSla,
  runningSlas,
  upsertTicketSla,
  updateTicketSla,
  createSegment,
  closeSegment,
  listSegments,
  findRule,
  findRuleById,
  listRules,
  createRule,
  updateRule,
  archiveTicketSlaRun,
  oneTicketSlaById,
  nextTicketSlaRunNumber,
  oneOpenSegmentForRun,
  lockTicketForUpdate,
  activeBreachEpisode,
  listBreachEpisodes,
  createBreachEpisode,
  clearActiveBreachEpisode,
});
