import AppError from "../../helpers/AppError.js";
import repository from "./sla.repository.js";
import { SLA_ERROR_CODES } from "./sla.constants.js";
import { parseTimeOfDay } from "./businessCalendar.service.js";

function assertTimezone(value) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
  } catch {
    throw AppError.validation("Invalid IANA timezone.");
  }
}

function toMinutes(value, label) {
  try {
    return parseTimeOfDay(value, label);
  } catch (error) {
    throw AppError.validation(error.message);
  }
}

/** Validates the working window and business hours of a calendar. */
function validateWindow({ workdayStartTime, workdayEndTime, businessHoursPerDay }) {
  const available =
    (toMinutes(workdayEndTime, "Workday end time") -
      toMinutes(workdayStartTime, "Workday start time")) /
    60;

  if (available <= 0) {
    throw AppError.validation(
      "Workday end time must be later than start time.",
    );
  }

  if (Number(businessHoursPerDay) > available) {
    throw AppError.validation(
      "Business hours per day cannot exceed the configured workday window.",
    );
  }
}

/** Converts a stored calendar row into the camelCase input shape. */
function toCalendarInput(row) {
  return {
    timezone: row.timezone,
    businessHoursPerDay: Number(row.business_hours_per_day),
    workdayStartTime: String(row.workday_start_time).slice(0, 5),
    workdayEndTime: String(row.workday_end_time).slice(0, 5),
  };
}

function validateCalendar(input) {
  assertTimezone(input.timezone);
  validateWindow(input);
}

async function requireCalendar(id, tx = null) {
  const item = await repository.oneCalendar(id, tx);
  if (!item)
    throw AppError.notFound("SLA calendar not found.", {
      code: SLA_ERROR_CODES.CALENDAR_NOT_FOUND,
    });
  return item;
}

async function list(options = {}) {
  return repository.listCalendars(options);
}

async function getById(id) {
  return requireCalendar(id);
}

async function create(data, tx = null) {
  validateCalendar(data);
  return repository.createCalendar(data, tx);
}

async function update(id, data, tx = null) {
  const current = await requireCalendar(id, tx);

  // Validate the values that will be stored: submitted fields override the
  // current row.
  const merged = { ...toCalendarInput(current) };

  for (const key of Object.keys(merged)) {
    if (data[key] !== undefined) {
      merged[key] = data[key];
    }
  }

  validateCalendar(merged);
  return repository.updateCalendar(id, data, tx);
}

async function setActive(id, active, tx = null) {
  await requireCalendar(id, tx);
  return repository.setCalendarActive(id, active, tx);
}

export default Object.freeze({
  list,
  getById,
  requireCalendar,
  create,
  update,
  setActive,
});
