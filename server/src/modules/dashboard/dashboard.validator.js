import { z } from "zod";
import {
  DASHBOARD_GRID_COLUMNS as COLUMNS,
  DASHBOARD_TYPES,
} from "./dashboard.constants.js";

/**
 * Express parses `?status=OPEN` as a string and `?status=A&status=B` as an
 * array; accept both as an array.
 */
const queryArray = (item) =>
  z.preprocess(
    (value) => (value === undefined || value === "" ? [] : [value].flat()),
    z.array(item),
  ).default([]);

const uuidArray = queryArray(z.string().uuid());
const textArray = queryArray(z.string().min(1).max(100));

export const dashboardTypeParamSchema = z.object({
  dashboardType: z.enum(DASHBOARD_TYPES),
});

export const metricCodeParamSchema = z.object({
  metricCode: z.string().min(1).max(120),
});

export const dashboardQuerySchema = z
  .object({
    periodStart: z.string().datetime({ offset: true }).optional(),
    periodEnd: z.string().datetime({ offset: true }).optional(),
    departmentId: uuidArray,
    organizationId: uuidArray,
    assignedUserId: uuidArray,
    priority: textArray,
    severity: uuidArray,
    category: uuidArray,
    status: textArray,
    slaPolicyId: uuidArray,
    slaStatus: textArray,
    /** Widgets to compute; defaults to the visible widgets of the user's layout. */
    widgets: queryArray(z.string().min(1).max(120)),
  })
  .refine(
    ({ periodStart, periodEnd }) =>
      !periodStart || !periodEnd || new Date(periodStart) < new Date(periodEnd),
    { path: ["periodEnd"], message: "periodEnd must be after periodStart." },
  );

const widgetSchema = z
  .object({
    id: z.string().min(1).max(120),
    x: z.number().int().min(0).max(COLUMNS - 1),
    y: z.number().int().min(0),
    w: z.number().int().min(1).max(COLUMNS),
    h: z.number().int().min(1).max(100),
    minW: z.number().int().min(1).max(COLUMNS).optional(),
    minH: z.number().int().min(1).max(100).optional(),
    visible: z.boolean(),
    order: z.number().int().min(0),
  })
  .refine((widget) => widget.x + widget.w <= COLUMNS, {
    path: ["w"],
    message: `Widget must fit within the ${COLUMNS}-column dashboard grid.`,
  });

export const layoutSchema = z
  .object({
    version: z.number().int().positive(),
    widgets: z.array(widgetSchema).max(200),
  })
  .refine(
    (layout) => new Set(layout.widgets.map((widget) => widget.id)).size === layout.widgets.length,
    { path: ["widgets"], message: "Widget IDs must be unique." },
  );

export default Object.freeze({
  dashboardTypeParamSchema,
  metricCodeParamSchema,
  dashboardQuerySchema,
  layoutSchema,
});
