import { z } from "zod";

const uuid = z.string().uuid();
const code = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(
    /^[a-z][a-z0-9_-]*$/,
    "Code must start with a letter and use lowercase letters, numbers, _ or -.",
  );
const name = z.string().trim().min(1).max(150);
const fieldKey = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z][a-z0-9_]*$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
// "24:00" marks a working window that runs until midnight.
const endTime = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/);

/**
 * Builds a create schema: `shape` plus default values for omitted fields.
 */
function createSchemaOf(shape, defaults = {}) {
  return z.object(
    Object.fromEntries(
      Object.entries(shape).map(([key, schema]) => [
        key,
        Object.hasOwn(defaults, key) ? schema.default(defaults[key]) : schema,
      ]),
    ),
  );
}

/**
 * Builds a PATCH schema: every field optional, no defaults (Zod 4 would
 * otherwise apply create defaults inside .partial() and silently overwrite
 * stored values), and at least one field required.
 */
function updateSchemaOf(shape) {
  return z
    .object(shape)
    .partial()
    .refine((v) => Object.keys(v).length > 0, "At least one field is required.");
}

export const uuidParamSchema = z.object({ id: uuid });
export const ticketSlaParamSchema = z.object({ ticketId: uuid });
export const calendarParamSchema = z.object({ calendarId: uuid });
export const policyRuleParamSchema = z.object({ policyId: uuid, ruleId: uuid });
export const calendarHolidayParamSchema = z.object({
  calendarId: uuid,
  holidayId: uuid,
});
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(150).optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const policyParamSchema = z.object({
  policyId: uuid,
});
export const holidayListQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2200).optional(),
});

// ---------------------------------------------------------------------------
// Calendars
// ---------------------------------------------------------------------------

const calendarShape = {
  code,
  name,
  timezone: z.string().trim().min(1).max(100),
  businessHoursPerDay: z.number().positive().max(24),
  workdayStartTime: time,
  workdayEndTime: endTime,
  includeSaturday: z.boolean(),
  includeSunday: z.boolean(),
  isActive: z.boolean(),
};

export const createCalendarSchema = createSchemaOf(calendarShape, {
  timezone: "Asia/Kolkata",
  businessHoursPerDay: 8,
  workdayStartTime: "09:00",
  workdayEndTime: "17:00",
  includeSaturday: false,
  includeSunday: false,
  isActive: true,
});
export const updateCalendarSchema = updateSchemaOf(calendarShape);

// ---------------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------------

const policyShape = {
  code,
  name,
  description: z.string().trim().max(5000).nullable().optional(),
  triggerFieldKey: fieldKey,
  triggerValueKey: z.string().trim().min(1).max(100),
  durationFieldKey: fieldKey,
  calendarId: uuid,
  priority: z.number().int().min(0),
  effectiveFrom: z.string().datetime({ offset: true }).optional(),
  effectiveTo: z.string().datetime({ offset: true }).nullable().optional(),
  isActive: z.boolean(),
};

const POLICY_DEFAULTS = Object.freeze({ priority: 100, isActive: true });

export const createPolicySchema = createSchemaOf(policyShape, POLICY_DEFAULTS);
export const updatePolicySchema = updateSchemaOf(policyShape);

const policyConfigurationRuleSchema = z.object({
  id: uuid.optional(),
  fieldValueKey: z.string().trim().min(1).max(100),
  resolutionMinutes: z.number().int().min(1).nullable(),
  isEnabled: z.boolean(),
});

const policyConfigurationRules = z
  .array(policyConfigurationRuleSchema)
  .default([])
  .superRefine((rules, ctx) => {
    const seen = new Set();

    rules.forEach((rule, index) => {
      const key = rule.fieldValueKey.trim().toLowerCase();

      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "fieldValueKey"],
          message: `Duplicate SLA rule value: ${key}`,
        });
      }

      seen.add(key);
    });
  });

/** Create: unspecified optional fields receive their defaults. */
export const policyConfigurationSchema = createPolicySchema.extend({
  rules: policyConfigurationRules,
});

/**
 * Update (PUT): the identity, trigger, duration and calendar are required as
 * on create; priority and isActive are optional without defaults, so
 * omitting them keeps the stored values (a deactivated policy is not
 * silently reactivated).
 */
export const policyConfigurationUpdateSchema = z
  .object(policyShape)
  .extend({
    priority: policyShape.priority.optional(),
    isActive: policyShape.isActive.optional(),
    rules: policyConfigurationRules,
  });

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const ruleShape = {
  fieldValueKey: z.string().trim().min(1).max(100),
  resolutionMinutes: z.number().int().min(1).nullable(),
  isEnabled: z.boolean(),
};

export const createRuleSchema = createSchemaOf(ruleShape, { isEnabled: true });
export const updateRuleSchema = updateSchemaOf(ruleShape);

// ---------------------------------------------------------------------------
// Holidays
// ---------------------------------------------------------------------------

const holidayShape = {
  holidayDate: z.string().date(),
  name: z.string().trim().min(1).max(200),
  isActive: z.boolean(),
};

export const createHolidaySchema = createSchemaOf(holidayShape, {
  isActive: true,
});
export const updateHolidaySchema = updateSchemaOf(holidayShape);

// ---------------------------------------------------------------------------
// Preview and import
// ---------------------------------------------------------------------------

export const previewSchema = z.object({
  startAt: z.string().datetime({ offset: true }),
  durationMinutes: z.number().int().min(1),
  calendarId: uuid,
});

export const holidayImportQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2200),
});

export default Object.freeze({
  uuidParamSchema,
  ticketSlaParamSchema,
  calendarParamSchema,
  policyRuleParamSchema,
  calendarHolidayParamSchema,
  listQuerySchema,
  holidayListQuerySchema,
  createCalendarSchema,
  updateCalendarSchema,
  createPolicySchema,
  updatePolicySchema,
  policyConfigurationSchema,
  policyConfigurationUpdateSchema,
  createRuleSchema,
  updateRuleSchema,
  createHolidaySchema,
  updateHolidaySchema,
  previewSchema,
  policyParamSchema,
  holidayImportQuerySchema,
});
