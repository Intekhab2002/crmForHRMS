import repository from "./sla.repository.js";
import { SLA_FIELD_REGISTRY } from "./sla.constants.js";

/**
 * Normalize all SLA machine keys to the canonical format used by
 * SLA policies and runtime records.
 *
 * Canonical format:
 * - string
 * - trimmed
 * - lowercase
 */
function normalizeValueKey(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const normalized = String(value).trim().toLowerCase();

  return normalized || null;
}

export function getTicketFieldValue(ticket, key) {
  if (!SLA_FIELD_REGISTRY[key]) {
    return null;
  }

  return normalizeValueKey(ticket?.[`${key}_code`]);
}

/** Returns the ticket's duration value and the policy rule matching it. */
async function resolveRule(policy, ticket, tx = null) {
  const valueKey = getTicketFieldValue(ticket, policy.duration_field_key);

  return {
    valueKey,
    rule: valueKey ? await repository.findRule(policy.id, valueKey, tx) : null,
  };
}

/**
 * Resolves the highest-precedence active policy whose trigger matches any of
 * the ticket's SLA fields, using a single query.
 */
export async function resolve(ticket, at = new Date(), tx = null) {
  const pairs = Object.keys(SLA_FIELD_REGISTRY)
    .map((field) => ({ field, value: getTicketFieldValue(ticket, field) }))
    .filter((pair) => pair.value);

  return repository.applicablePolicyForValues(pairs, at, tx);
}

export default Object.freeze({
  resolve,
  resolveRule,
  getTicketFieldValue,
  normalizeValueKey,
});
