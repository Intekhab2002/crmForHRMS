import AppError from "../../helpers/AppError.js";
import repository from "./sla.repository.js";
import config from "./sla.config.js";
import { SLA_ERROR_CODES } from "./sla.constants.js";
import resolver from "./slaPolicyResolver.service.js";
import { executeTransaction } from "../../database/transaction.js";

function assertField(key) {
  if (!config.supportedFields.includes(key)) {
    throw new AppError({
      message: `Unsupported SLA field: ${key}`,
      statusCode: 422,
      code: SLA_ERROR_CODES.FIELD_NOT_SUPPORTED,
    });
  }
}

async function requirePolicy(id, tx = null) {
  const item = await repository.onePolicy(id, tx);
  if (!item)
    throw AppError.notFound("SLA policy not found.", {
      code: SLA_ERROR_CODES.POLICY_NOT_FOUND,
    });
  return item;
}

async function requireCalendar(calendarId, tx) {
  const calendar = await repository.oneCalendar(calendarId, tx);

  if (!calendar) {
    throw AppError.notFound("Selected SLA calendar was not found.", {
      code: SLA_ERROR_CODES.CALENDAR_NOT_FOUND,
    });
  }

  return calendar;
}

/** Normalizes machine keys of a (partial) policy payload. */
function normalizePolicyKeys(data) {
  const normalized = { ...data };

  if (normalized.triggerFieldKey) assertField(normalized.triggerFieldKey);
  if (normalized.durationFieldKey) assertField(normalized.durationFieldKey);

  if (normalized.code) {
    normalized.code = resolver.normalizeValueKey(normalized.code);
  }

  if (normalized.triggerValueKey) {
    normalized.triggerValueKey = resolver.normalizeValueKey(
      normalized.triggerValueKey,
    );
  }

  return normalized;
}

function toIsoOrNull(value) {
  return value ? new Date(value).toISOString() : null;
}

/**
 * Two active policies with the same trigger and priority must not be
 * effective at the same time, otherwise policy resolution is ambiguous.
 * A policy may be scheduled to take over once another one ends.
 */
async function assertNoOverlap(candidate, excludeId, tx) {
  if (!candidate.is_active) {
    return;
  }

  const from = toIsoOrNull(candidate.effective_from);
  const to = toIsoOrNull(candidate.effective_to);

  if (from && to && new Date(to) <= new Date(from)) {
    throw AppError.validation("Effective to must be later than effective from.");
  }

  await repository.lockPolicyTrigger(
    candidate.trigger_field_key,
    candidate.trigger_value_key,
    tx,
  );

  const overlapping = await repository.findOverlappingPolicy(
    {
      excludeId,
      field: candidate.trigger_field_key,
      value: candidate.trigger_value_key,
      priority: Number(candidate.priority),
      effectiveFrom: from,
      effectiveTo: to,
    },
    tx,
  );

  if (overlapping) {
    throw AppError.conflict(
      `Policy "${overlapping.name}" already applies to this trigger with the same priority during the selected effective period.`,
      { code: "SLA_POLICY_OVERLAP" },
    );
  }
}

/** Merges a partial update into the stored policy row for validation. */
function mergePolicy(current, data) {
  return {
    trigger_field_key: data.triggerFieldKey ?? current.trigger_field_key,
    trigger_value_key: data.triggerValueKey ?? current.trigger_value_key,
    priority: data.priority ?? current.priority,
    is_active: data.isActive ?? current.is_active,
    effective_from: data.effectiveFrom ?? current.effective_from,
    effective_to: Object.hasOwn(data, "effectiveTo")
      ? data.effectiveTo
      : current.effective_to,
  };
}

function newPolicyRow(data) {
  return {
    trigger_field_key: data.triggerFieldKey,
    trigger_value_key: data.triggerValueKey,
    priority: data.priority ?? 100,
    is_active: data.isActive ?? true,
    effective_from: data.effectiveFrom ?? new Date(),
    effective_to: data.effectiveTo ?? null,
  };
}

async function list(options = {}) {
  return repository.listPolicies(options);
}

async function getById(id) {
  return requirePolicy(id);
}

/** Creates the policy row inside an existing transaction. */
async function createInTransaction(data, actorUserId, tx) {
  await requireCalendar(data.calendarId, tx);
  await assertNoOverlap(newPolicyRow(data), null, tx);

  return repository.createPolicy({ ...data, actorUserId }, tx);
}

/** Updates the policy row inside an existing transaction. */
async function updateInTransaction(id, data, actorUserId, tx) {
  const current = await requirePolicy(id, tx);

  if (data.calendarId) {
    await requireCalendar(data.calendarId, tx);
  }

  await assertNoOverlap(mergePolicy(current, data), id, tx);

  const policy = await repository.updatePolicy(id, { ...data, actorUserId }, tx);

  if (!policy) {
    throw AppError.notFound("SLA policy not found.", {
      code: SLA_ERROR_CODES.POLICY_NOT_FOUND,
    });
  }

  return policy;
}

async function create(data, actorUserId) {
  assertField(data.triggerFieldKey);
  assertField(data.durationFieldKey);

  const normalized = normalizePolicyKeys(data);

  return executeTransaction((tx) =>
    createInTransaction(normalized, actorUserId, tx),
  );
}

async function update(id, data, actorUserId) {
  const normalized = normalizePolicyKeys(data);

  return executeTransaction((tx) =>
    updateInTransaction(id, normalized, actorUserId, tx),
  );
}

async function setActive(id, active, actorUserId) {
  return executeTransaction(async (tx) => {
    const current = await requirePolicy(id, tx);

    await assertNoOverlap({ ...current, is_active: active }, id, tx);

    return repository.setPolicyActive(id, active, actorUserId, tx);
  });
}

async function resolve(field, value, at, tx = null) {
  assertField(field);

  const normalizedValue = resolver.normalizeValueKey(value);

  if (!normalizedValue) {
    return null;
  }

  return repository.applicablePolicy(field, normalizedValue, at, tx);
}

/**
 * Validate and normalize the complete policy configuration.
 */
function normalizeConfiguration(data) {
  assertField(data.triggerFieldKey);
  assertField(data.durationFieldKey);

  const normalizedRules = [];
  const seenValues = new Set();

  for (const rule of data.rules ?? []) {
    const fieldValueKey = resolver.normalizeValueKey(rule.fieldValueKey);

    if (!fieldValueKey) {
      throw AppError.badRequest(
        "Every SLA rule must have a valid field value.",
      );
    }

    if (seenValues.has(fieldValueKey)) {
      throw AppError.conflict(`Duplicate SLA rule value: ${fieldValueKey}`, {
        code: "SLA_DUPLICATE_RULE_VALUE",
      });
    }

    seenValues.add(fieldValueKey);

    normalizedRules.push({
      ...rule,
      fieldValueKey,
      resolutionMinutes: rule.resolutionMinutes ?? null,
      isEnabled: rule.isEnabled ?? true,
    });
  }

  return {
    ...normalizePolicyKeys(data),
    rules: normalizedRules,
  };
}

/**
 * Synchronize all rules belonging to a policy.
 *
 * Existing rules are matched by their normalized business key.
 * This also reactivates previously disabled rules instead of
 * attempting duplicate inserts.
 */
async function synchronizeConfigurationRules(policyId, submittedRules, tx) {
  const existingRules = await repository.listRules(policyId, tx);

  const existingById = new Map(existingRules.map((rule) => [rule.id, rule]));

  const existingByValue = new Map(
    existingRules.map((rule) => [
      resolver.normalizeValueKey(rule.field_value_key),
      rule,
    ]),
  );

  const retainedIds = new Set();

  for (const submitted of submittedRules) {
    const fieldValueKey = submitted.fieldValueKey;

    // An explicitly supplied ID must belong to this policy.
    if (submitted.id && !existingById.has(submitted.id)) {
      throw AppError.badRequest(
        "An SLA rule does not belong to the selected policy.",
        { code: "SLA_INVALID_RULE_REFERENCE" },
      );
    }

    // Prefer the natural business key. This handles previously
    // disabled rules and prevents duplicate-key insertions.
    const matchingRule = existingByValue.get(fieldValueKey);

    // If no rule exists for this key, an existing ID can be
    // retained while its business key is changed.
    const targetRule =
      matchingRule ?? (submitted.id ? existingById.get(submitted.id) : null);

    const ruleData = {
      fieldValueKey,
      resolutionMinutes: submitted.resolutionMinutes,
      isEnabled: submitted.isEnabled,
    };

    if (targetRule) {
      await repository.updateRule(targetRule.id, ruleData, tx);

      retainedIds.add(targetRule.id);
    } else {
      const created = await repository.createRule(
        {
          ...ruleData,
          policyId,
        },
        tx,
      );

      retainedIds.add(created.id);
    }
  }

  // Removed rules are disabled, not physically deleted.
  // This preserves existing historical references and behaviour.
  for (const existing of existingRules) {
    if (retainedIds.has(existing.id)) {
      continue;
    }

    await repository.updateRule(existing.id, { isEnabled: false }, tx);
  }

  return repository.listRules(policyId, tx);
}

/**
 * Create a policy and its rules in one transaction.
 */
async function createConfiguration(data, actorUserId) {
  const normalized = normalizeConfiguration(data);

  return executeTransaction(async (tx) => {
    const policy = await createInTransaction(normalized, actorUserId, tx);

    const rules = await synchronizeConfigurationRules(
      policy.id,
      normalized.rules,
      tx,
    );

    return { ...policy, rules };
  });
}

/**
 * Update a policy and all its rules atomically. Omitted optional fields
 * (priority, isActive, effective dates, description) keep their stored values.
 */
async function updateConfiguration(policyId, data, actorUserId) {
  const normalized = normalizeConfiguration(data);

  return executeTransaction(async (tx) => {
    const policy = await updateInTransaction(
      policyId,
      normalized,
      actorUserId,
      tx,
    );

    const rules = await synchronizeConfigurationRules(
      policyId,
      normalized.rules,
      tx,
    );

    return { ...policy, rules };
  });
}

export default Object.freeze({
  list,
  getById,
  requirePolicy,
  create,
  update,
  setActive,
  resolve,
  createConfiguration,
  updateConfiguration,
});
