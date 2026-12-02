import { z } from "zod";
import { IANAZone } from "luxon";

import {
  ARTIFACT_FORMATS,
  REPORT_PERIOD,
  REPORT_RUN_STATUSES,
  REPORT_STATUS,
} from "./reports.constants.js";

const uuid = z.string().uuid();
const dateTime = z.string().datetime({ offset: true });

/** Upper-case codes such as SLA_COMPLIANCE; anything else is rejected early. */
const reportCode = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Z][A-Z0-9_]*$/, "Invalid report code.");

/** Optional array, trimmed of duplicates, defaulting to []. */
const uniqueList = (item, max) =>
  z
    .array(item)
    .max(max)
    .optional()
    .default([])
    .transform((values) => [...new Set(values)]);

export const previewSchema = z
  .object({
    period: z.enum(Object.values(REPORT_PERIOD)),
    periodStart: dateTime.optional(),
    periodEnd: dateTime.optional(),
    dataCutoff: dateTime.optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((zone) => IANAZone.isValidZone(zone), "Invalid IANA timezone.")
      .optional(),
    policyIds: uniqueList(uuid, 100),
    severityKeys: uniqueList(z.string().trim().min(1).max(100), 100),
    statuses: uniqueList(z.enum(REPORT_RUN_STATUSES), REPORT_RUN_STATUSES.length),
  })
  .superRefine((value, context) => {
    if (value.period !== REPORT_PERIOD.CUSTOM) return;

    for (const field of ["periodStart", "periodEnd"]) {
      if (!value[field]) {
        context.addIssue({
          code: "custom",
          path: [field],
          message: `${field} is required for a CUSTOM period.`,
        });
      }
    }
  });

export const generateSchema = previewSchema;

export const listRunsSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  reportCode: reportCode.optional(),
  status: z.enum(Object.values(REPORT_STATUS)).optional(),
});

export const reportCodeParamSchema = z.object({ reportCode });

export const runIdParamSchema = z.object({ runId: uuid });

export const artifactParamSchema = z.object({
  runId: uuid,
  artifactType: z.enum(ARTIFACT_FORMATS.map((format) => format.extension)),
});

export default Object.freeze({
  previewSchema,
  generateSchema,
  listRunsSchema,
  reportCodeParamSchema,
  runIdParamSchema,
  artifactParamSchema,
});
