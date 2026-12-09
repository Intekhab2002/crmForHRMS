/**
 * Vocabulary for declaring dashboards.
 *
 * A dashboard is an ordered list of widgets. Each widget shows one metric
 * (by code) at a size preset. Widgets marked `hidden(...)` are available in
 * "Manage widgets" but not shown until the user enables them.
 *
 *   defineDashboard({
 *     code: DASHBOARD_TYPE.MANAGEMENT,
 *     name: "Management",
 *     widgets: [
 *       kpi("M001"),
 *       half("M003"),
 *       full("M017", { h: 6 }),     // override any size field
 *       hidden(kpi("M012")),
 *     ],
 *   });
 *
 * The default layout is computed from this order (left to right, wrapping
 * at 12 columns), so no coordinates are written by hand.
 */
import { getMetric } from "../metrics/metricRegistry.js";
import {
  DASHBOARD_LAYOUT_VERSION,
  DASHBOARD_PERMISSION,
} from "../dashboard.constants.js";

export const WIDGET_SIZE = Object.freeze({
  KPI: Object.freeze({ w: 3, h: 2, minW: 2, minH: 2 }),
  HALF: Object.freeze({ w: 6, h: 5, minW: 4, minH: 4 }),
  FULL: Object.freeze({ w: 12, h: 5, minW: 6, minH: 4 }),
});

const widget = (size) => (id, overrides = {}) =>
  Object.freeze({ id, ...WIDGET_SIZE[size], visible: true, ...overrides });

export const kpi = widget("KPI");
export const half = widget("HALF");
export const full = widget("FULL");

/** Available to the user but not shown by default. */
export const hidden = (definition) => Object.freeze({ ...definition, visible: false });

export function defineDashboard({ code, name, description = null, widgets = [] }) {
  const permission = DASHBOARD_PERMISSION[code];
  if (!permission) {
    throw new Error(`Dashboard '${code}' has no permission in DASHBOARD_PERMISSION.`);
  }

  const seen = new Set();
  for (const { id } of widgets) {
    if (seen.has(id)) throw new Error(`Dashboard '${code}' lists widget '${id}' twice.`);
    if (!getMetric(id)) throw new Error(`Dashboard '${code}' references unknown metric '${id}'.`);
    seen.add(id);
  }

  return Object.freeze({
    code,
    name,
    description,
    permission,
    layoutVersion: DASHBOARD_LAYOUT_VERSION,
    widgets: Object.freeze(
      widgets.map((item, index) => Object.freeze({ ...item, order: (index + 1) * 10 })),
    ),
  });
}
