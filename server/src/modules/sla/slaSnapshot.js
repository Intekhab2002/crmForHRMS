/**
 * Shared SLA runtime snapshot helpers.
 *
 * A runtime stores the policy, calendar, holiday and rule configuration that
 * applied when its run started. Every calculation (engine, live read,
 * reports) must read the snapshot through these helpers so they agree.
 */

/** Normalizes a persisted seconds value with a legacy minutes fallback. */
export function persistedSeconds(seconds, minutes) {
  return Math.max(0, Number(seconds ?? Number(minutes ?? 0) * 60) || 0);
}

export function runtimeElapsedSeconds(runtime) {
  return persistedSeconds(
    runtime?.elapsed_business_seconds,
    runtime?.elapsed_business_minutes,
  );
}

export function segmentConsumedSeconds(segment) {
  return persistedSeconds(
    segment?.consumed_business_seconds,
    segment?.consumed_minutes,
  );
}

export function toWholeMinutes(seconds) {
  return Math.floor(Math.max(0, Number(seconds) || 0) / 60);
}

export function remainingMinutes(targetMinutes, elapsedSeconds) {
  return toWholeMinutes(
    Number(targetMinutes ?? 0) * 60 - Math.max(0, Number(elapsedSeconds) || 0),
  );
}

/** Extracts YYYY-MM-DD keys from holiday rows or strings. */
export function holidayKeys(holidays = []) {
  return (holidays ?? [])
    .map((holiday) =>
      typeof holiday === "string"
        ? holiday
        : (holiday?.holiday_date ?? holiday?.holidayDate),
    )
    .filter(Boolean)
    .map((value) => String(value).slice(0, 10));
}

/**
 * Returns the holidays frozen into the runtime snapshot as holiday rows, or
 * null when the runtime predates holiday snapshots.
 */
export function readHolidaySnapshot(runtime) {
  const values = runtime?.policy_snapshot?.policy?.holidays;

  if (!Array.isArray(values)) {
    return null;
  }

  return values.map((holiday) => ({ holiday_date: holiday }));
}

/** Converts a runtime snapshot into the policy row shape used by the engine. */
export function policyFromSnapshot(runtime, normalizeKey = (value) => value) {
  const policy = runtime?.policy_snapshot?.policy;

  if (!policy) {
    return null;
  }

  return {
    id: policy.id,
    code: policy.code,
    name: policy.name,
    trigger_field_key: policy.triggerFieldKey,
    trigger_value_key: normalizeKey(policy.triggerValueKey),
    duration_field_key: policy.durationFieldKey,
    calendar_id: policy.calendarId,
    calendar_code: policy.calendarCode,
    calendar_timezone: policy.timezone,
    business_hours_per_day: policy.businessHoursPerDay,
    workday_start_time: policy.workdayStartTime,
    workday_end_time: policy.workdayEndTime,
    include_saturday: policy.includeSaturday,
    include_sunday: policy.includeSunday,
  };
}

/** Converts a policy row (live or snapshot) into a business calendar. */
export function calendarFromPolicy(policy) {
  return {
    timezone: policy.calendar_timezone,
    business_hours_per_day: Number(policy.business_hours_per_day),
    workday_start_time: policy.workday_start_time,
    workday_end_time: policy.workday_end_time,
    include_saturday: policy.include_saturday,
    include_sunday: policy.include_sunday,
  };
}

/** Builds the immutable policy/calendar/holiday/rule snapshot of a run. */
export function buildPolicySnapshot(policy, rule, holidays = []) {
  return {
    policy: {
      id: policy.id,
      code: policy.code,
      name: policy.name,
      triggerFieldKey: policy.trigger_field_key,
      triggerValueKey: policy.trigger_value_key,
      durationFieldKey: policy.duration_field_key,
      calendarId: policy.calendar_id,
      calendarCode: policy.calendar_code,
      timezone: policy.calendar_timezone,
      businessHoursPerDay: Number(policy.business_hours_per_day),
      workdayStartTime: policy.workday_start_time,
      workdayEndTime: policy.workday_end_time,
      includeSaturday: policy.include_saturday,
      includeSunday: policy.include_sunday,
      holidays: holidayKeys(holidays),
    },
    rule: {
      id: rule?.id ?? null,
      fieldValueKey: rule?.field_value_key ?? null,
      resolutionMinutes: rule?.resolution_minutes ?? null,
    },
  };
}

export default Object.freeze({
  persistedSeconds,
  runtimeElapsedSeconds,
  segmentConsumedSeconds,
  toWholeMinutes,
  remainingMinutes,
  holidayKeys,
  readHolidaySnapshot,
  policyFromSnapshot,
  calendarFromPolicy,
  buildPolicySnapshot,
});
