/** Default values of a new SLA working calendar. */
export const EMPTY_SLA_CALENDAR = Object.freeze({
  code: "",
  name: "",
  timezone: "Asia/Kolkata",
  businessHoursPerDay: 8,
  workdayStartTime: "09:00",
  workdayEndTime: "17:00",
  includeSaturday: false,
  includeSunday: false,
  isActive: true,
});

/** Maps an API calendar row to SlaCalendarForm's camelCase values. */
export function toSlaCalendarFormValues(row) {
  return {
    code: row.code,
    name: row.name,
    timezone: row.timezone,
    businessHoursPerDay: Number(row.business_hours_per_day),
    workdayStartTime: row.workday_start_time?.slice(0, 5) ?? "09:00",
    workdayEndTime: row.workday_end_time?.slice(0, 5) ?? "17:00",
    includeSaturday: row.include_saturday,
    includeSunday: row.include_sunday,
    isActive: row.is_active,
  };
}
