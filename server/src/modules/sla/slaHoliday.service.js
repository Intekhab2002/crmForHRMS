import AppError from "../../helpers/AppError.js";
import repository from "./sla.repository.js";
import calendarService from "./slaCalendar.service.js";
import { SLA_ERROR_CODES } from "./sla.constants.js";
import { executeTransaction } from "../../database/transaction.js";
import { parseHolidayWorkbook } from "./slaHoliday.excel.js";

/**
 * Loads a holiday and verifies that it belongs to the calendar addressed by
 * the request URL.
 */
async function requireHoliday(id, calendarId = null, tx = null) {
  const item = await repository.oneHoliday(id, tx);

  if (!item || (calendarId && item.calendar_id !== calendarId)) {
    throw AppError.notFound("SLA holiday not found.", {
      code: SLA_ERROR_CODES.HOLIDAY_NOT_FOUND,
    });
  }

  return item;
}

async function list(calendarId, options = {}) {
  await calendarService.requireCalendar(calendarId);
  return repository.listHolidays(calendarId, options);
}

async function create(calendarId, data) {
  await calendarService.requireCalendar(calendarId);

  const holiday = await repository.createHoliday({
    ...data,
    calendarId,
    name: data.name.trim(),
  });

  if (!holiday) {
    throw AppError.conflict(
      `A holiday already exists on ${data.holidayDate}.`,
      { code: "SLA_HOLIDAY_DUPLICATE_DATE" },
    );
  }

  return holiday;
}

async function update(calendarId, id, data) {
  await requireHoliday(id, calendarId);
  return repository.updateHoliday(id, { ...data, name: data.name?.trim() });
}

async function remove(calendarId, id) {
  await requireHoliday(id, calendarId);
  return repository.updateHoliday(id, { isActive: false });
}

async function importExcel(calendarId, year, file) {
  if (!file?.buffer) {
    throw AppError.badRequest("An Excel file is required.", {
      code: "SLA_HOLIDAY_IMPORT_FILE_REQUIRED",
    });
  }

  await calendarService.requireCalendar(calendarId);

  const rows = await parseHolidayWorkbook(file.buffer, year);

  // All rows are imported, or none are.
  return executeTransaction((tx) =>
    repository.importHolidays(calendarId, rows, tx),
  );
}

export default Object.freeze({
  list,
  create,
  update,
  remove,
  requireHoliday,
  importExcel,
});
