import AppError from "../../helpers/AppError.js";
import repository from "./sla.repository.js";
import policyService from "./slaPolicy.service.js";
import calendarService from "./slaCalendar.service.js";
import holidayService from "./slaHoliday.service.js";
import engine from "./slaEngine.service.js";
import ticketSla from "./ticketSla.service.js";
import resolver from "./slaPolicyResolver.service.js";
import { SLA_ERROR_CODES } from "./sla.constants.js";

async function requireTicket(id) {
  const ticket = await repository.oneTicket(id);
  if (!ticket)
    throw AppError.notFound("Ticket not found.", {
      code: SLA_ERROR_CODES.TICKET_NOT_FOUND,
    });
  return ticket;
}

/** Loads a rule and verifies that it belongs to the policy in the URL. */
async function requireRule(policyId, ruleId) {
  const rule = await repository.findRuleById(ruleId);

  if (!rule || rule.sla_policy_id !== policyId) {
    throw AppError.notFound("SLA rule not found.", {
      code: SLA_ERROR_CODES.RULE_NOT_FOUND,
    });
  }

  return rule;
}

/** Rejects a rule value already used by another rule of the same policy. */
async function assertUniqueRuleValue(policyId, fieldValueKey, exceptRuleId = null) {
  const existing = await repository.findRule(policyId, fieldValueKey);

  if (existing && existing.id !== exceptRuleId) {
    throw AppError.conflict(`Duplicate SLA rule value: ${fieldValueKey}`, {
      code: "SLA_DUPLICATE_RULE_VALUE",
    });
  }
}

async function getTicketSla(id) {
  return ticketSla.get(id);
}

async function getHistory(id) {
  return ticketSla.history(id);
}

async function recalculate(id) {
  await requireTicket(id);
  return engine.syncTicket(id);
}

async function preview(d) {
  const calendar = await calendarService.requireCalendar(d.calendarId);
  const holidays = await repository.listHolidays(calendar.id, {});
  return engine.preview({
    startAt: d.startAt,
    durationMinutes: d.durationMinutes,
    calendar,
    holidays,
  });
}

async function createRule(policyId, data) {
  await policyService.requirePolicy(policyId);

  const fieldValueKey = resolver.normalizeValueKey(data.fieldValueKey);
  await assertUniqueRuleValue(policyId, fieldValueKey);

  return repository.createRule({ ...data, policyId, fieldValueKey });
}

async function updateRule(policyId, ruleId, data) {
  await requireRule(policyId, ruleId);

  const normalized = { ...data };

  if (Object.hasOwn(data, "fieldValueKey")) {
    normalized.fieldValueKey = resolver.normalizeValueKey(data.fieldValueKey);
    await assertUniqueRuleValue(policyId, normalized.fieldValueKey, ruleId);
  }

  return repository.updateRule(ruleId, normalized);
}

async function deleteRule(policyId, ruleId) {
  return updateRule(policyId, ruleId, { isEnabled: false });
}

export default Object.freeze({
  getTicketSla,
  getHistory,
  recalculate,
  preview,
  createRule,
  updateRule,
  deleteRule,
  policy: policyService,
  calendar: calendarService,
  holiday: holidayService,
});
