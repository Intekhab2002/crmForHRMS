import { ApiResponse } from "../../helpers/ApiResponse.js";
import service from "./sla.service.js";
import repository from "./sla.repository.js";
import { createHolidayTemplate } from "./slaHoliday.excel.js";

const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const pageMeta = (q, total) => {
  const totalPages = Math.ceil(total / q.limit);
  return {
    page: q.page,
    limit: q.limit,
    total,
    totalPages,
    hasNextPage: q.page < totalPages,
    hasPreviousPage: q.page > 1,
  };
};

/**
 * Builds an Express handler that runs `load(req)` and sends its result with
 * the given ApiResponse method. Errors are forwarded to the error middleware.
 */
function respond(method, message, load) {
  return async (req, res, next) => {
    try {
      return ApiResponse[method](res, await load(req), message);
    } catch (error) {
      return next(error);
    }
  };
}

/** Builds a paginated list handler. */
function respondPaginated(message, load) {
  return async (req, res, next) => {
    try {
      const result = await load(req);
      return ApiResponse.paginated(
        res,
        result.rows,
        pageMeta(req.validatedQuery, result.total),
        message,
      );
    } catch (error) {
      return next(error);
    }
  };
}

const policies = respondPaginated("SLA policies retrieved successfully.", (req) =>
  service.policy.list(req.validatedQuery),
);

const policy = respond("success", "SLA policy retrieved successfully.", (req) =>
  service.policy.getById(req.params.id),
);

const createPolicy = respond("created", "SLA policy created successfully.", (req) =>
  service.policy.create(req.body, req.auth.userId),
);

const updatePolicy = respond("updated", "SLA policy updated successfully.", (req) =>
  service.policy.update(req.params.id, req.body, req.auth.userId),
);

const createPolicyConfiguration = respond(
  "created",
  "SLA policy configuration created successfully.",
  (req) => service.policy.createConfiguration(req.body, req.auth.userId),
);

const updatePolicyConfiguration = respond(
  "updated",
  "SLA policy configuration updated successfully.",
  (req) =>
    service.policy.updateConfiguration(req.params.id, req.body, req.auth.userId),
);

const activatePolicy = respond("updated", "SLA policy activated successfully.", (req) =>
  service.policy.setActive(req.params.id, true, req.auth.userId),
);

const deactivatePolicy = respond(
  "updated",
  "SLA policy deactivated successfully.",
  (req) => service.policy.setActive(req.params.id, false, req.auth.userId),
);

const rules = respond("success", "SLA policy rules retrieved successfully.", async (req) => {
  await service.policy.requirePolicy(req.params.policyId);
  return repository.listRules(req.params.policyId);
});

const createRule = respond("created", "SLA rule created successfully.", (req) =>
  service.createRule(req.params.policyId, req.body),
);

const updateRule = respond("updated", "SLA rule updated successfully.", (req) =>
  service.updateRule(req.params.policyId, req.params.ruleId, req.body),
);

const deleteRule = respond("deleted", "SLA rule deactivated successfully.", (req) =>
  service.deleteRule(req.params.policyId, req.params.ruleId),
);

const calendars = respondPaginated("SLA calendars retrieved successfully.", (req) =>
  service.calendar.list(req.validatedQuery),
);

const calendar = respond("success", "SLA calendar retrieved successfully.", (req) =>
  service.calendar.getById(req.params.id),
);

const createCalendar = respond("created", "SLA calendar created successfully.", (req) =>
  service.calendar.create(req.body),
);

const updateCalendar = respond("updated", "SLA calendar updated successfully.", (req) =>
  service.calendar.update(req.params.id, req.body),
);

const activateCalendar = respond(
  "updated",
  "SLA calendar activated successfully.",
  (req) => service.calendar.setActive(req.params.id, true),
);

const deactivateCalendar = respond(
  "updated",
  "SLA calendar deactivated successfully.",
  (req) => service.calendar.setActive(req.params.id, false),
);

const holidays = respond("success", "SLA holidays retrieved successfully.", (req) =>
  service.holiday.list(req.params.calendarId, req.validatedQuery),
);

const createHoliday = respond("created", "SLA holiday created successfully.", (req) =>
  service.holiday.create(req.params.calendarId, req.body),
);

const updateHoliday = respond("updated", "SLA holiday updated successfully.", (req) =>
  service.holiday.update(req.params.calendarId, req.params.holidayId, req.body),
);

const deleteHoliday = respond("deleted", "SLA holiday deactivated successfully.", (req) =>
  service.holiday.remove(req.params.calendarId, req.params.holidayId),
);

const ticketSla = respond("success", "Ticket SLA retrieved successfully.", (req) =>
  service.getTicketSla(req.params.ticketId),
);

const history = respond("success", "Ticket SLA history retrieved successfully.", (req) =>
  service.getHistory(req.params.ticketId),
);

const recalc = respond("updated", "Ticket SLA recalculated successfully.", (req) =>
  service.recalculate(req.params.ticketId),
);

const preview = respond("success", "SLA preview calculated successfully.", (req) =>
  service.preview(req.body),
);

const importHolidays = respond("success", "SLA holidays imported successfully.", (req) =>
  service.holiday.importExcel(
    req.params.calendarId,
    req.validatedQuery.year,
    req.file,
  ),
);

async function downloadHolidayTemplate(req, res, next) {
  try {
    const { calendarId } = req.params;
    const { year } = req.validatedQuery;

    await service.calendar.requireCalendar(calendarId);

    const buffer = await createHolidayTemplate(year);

    res.setHeader("Content-Type", XLSX_CONTENT_TYPE);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="sla-holidays-${year}-template.xlsx"`,
    );
    res.setHeader("Content-Length", buffer.length);

    return res.status(200).send(buffer);
  } catch (error) {
    return next(error);
  }
}

export default Object.freeze({
  policies,
  policy,
  createPolicy,
  updatePolicy,
  createPolicyConfiguration,
  updatePolicyConfiguration,
  activatePolicy,
  deactivatePolicy,
  rules,
  createRule,
  updateRule,
  deleteRule,
  calendars,
  calendar,
  createCalendar,
  updateCalendar,
  activateCalendar,
  deactivateCalendar,
  holidays,
  createHoliday,
  updateHoliday,
  deleteHoliday,
  ticketSla,
  history,
  recalc,
  preview,
  downloadHolidayTemplate,
  importHolidays,
});
