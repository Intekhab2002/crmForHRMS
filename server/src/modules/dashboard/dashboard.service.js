/**
 * Dashboard orchestration: access checks, layout resolution and metric
 * execution. What a dashboard contains lives in ./dashboards, what a metric
 * computes lives in ./metrics/catalog.
 */
import AppError from "../../helpers/AppError.js";
import logger from "../../config/logger.js";
import { DASHBOARDS, getDashboardDefinition } from "./dashboards/index.js";
import { buildDashboardWorkbook, exportFileName, XLSX_MIME_TYPE } from "./export/dashboardWorkbook.js";
import filterLabelsQuery from "./queries/filterLabels.query.js";
import layoutService from "./layout/layout.service.js";
import { createMetricContext } from "./metrics/metricContext.js";
import metricRegistry from "./metrics/metricRegistry.js";

const FILTER_KEYS = [
  "departmentId", "organizationId", "assignedUserId", "priority",
  "severity", "category", "status", "slaPolicyId", "slaStatus",
];

function normalizeFilters(input = {}) {
  const filters = {
    periodStart: input.periodStart || null,
    periodEnd: input.periodEnd || null,
  };
  for (const key of FILTER_KEYS) filters[key] = input[key] ?? [];
  return Object.freeze(filters);
}

function requireDashboard(dashboardType, permissions) {
  const dashboard = getDashboardDefinition(dashboardType);
  if (!dashboard) {
    throw AppError.notFound(`Dashboard '${dashboardType}' was not found.`);
  }
  if (!permissions.includes(dashboard.permission)) {
    throw AppError.forbidden("You do not have access to this dashboard.");
  }
  return dashboard;
}

const canSee = (permissions) => (metric) => metric && permissions.includes(metric.permission);

/** Add display fields and drop widgets whose metric the user cannot see. */
function presentLayout(dashboard, { source, layout }, permissions) {
  const visible = canSee(permissions);
  return {
    version: dashboard.layoutVersion,
    dashboardType: dashboard.code,
    source,
    layout: {
      version: layout.version,
      widgets: layout.widgets.flatMap((widget) => {
        const metric = metricRegistry.getMetric(widget.id);
        return visible(metric)
          ? [{ ...widget, label: metric.name, visualization: metric.visualization }]
          : [];
      }),
    },
  };
}

const dashboardSummary = (dashboard) => ({
  code: dashboard.code,
  name: dashboard.name,
  description: dashboard.description,
  permissions: [dashboard.permission],
});

export async function getAvailableDashboards({ permissions = [] }) {
  return Object.values(DASHBOARDS)
    .filter((dashboard) => permissions.includes(dashboard.permission))
    .map((dashboard) => ({
      code: dashboard.code,
      name: dashboard.name,
      permission: dashboard.permission,
    }));
}

/**
 * Compute a dashboard. By default only the visible widgets of the user's
 * layout are computed; `filters.widgets` requests a specific set instead
 * (used when the user enables a hidden widget).
 */
export async function getDashboard({ dashboardType, filters: input, permissions, actorUserId, tx = null }) {
  const dashboard = requireDashboard(dashboardType, permissions);
  const resolved = await layoutService.resolveLayout(dashboard, actorUserId, tx);
  const layout = presentLayout(dashboard, resolved, permissions);

  const available = new Set(layout.layout.widgets.map((widget) => widget.id));
  const requested = input?.widgets?.length
    ? input.widgets.filter((id) => available.has(id))
    : layout.layout.widgets.filter((widget) => widget.visible !== false).map((widget) => widget.id);

  const filters = normalizeFilters(input);
  const ctx = createMetricContext({ filters, actorUserId, tx });
  const startedAt = Date.now();

  const metrics = await Promise.all(
    requested.map((code) =>
      metricRegistry.executeMetricSafely(metricRegistry.getMetric(code), ctx, (definition, error) =>
        logger.error("dashboard_metric_failed", {
          dashboardType,
          metricCode: definition.code,
          actorUserId,
          error: error.message,
          stack: error.stack,
        }),
      ),
    ),
  );

  logger.info("dashboard_requested", {
    dashboardType,
    actorUserId,
    metricCount: metrics.length,
    durationMs: Date.now() - startedAt,
  });

  return {
    dashboard: dashboardSummary(dashboard),
    filters,
    generatedAt: new Date().toISOString(),
    metrics,
    layout,
  };
}

export async function getMetric({ dashboardType, metricCode, filters: input, permissions, actorUserId, tx = null }) {
  const dashboard = requireDashboard(dashboardType, permissions);
  const definition = metricRegistry.getMetric(metricCode);

  if (!definition || !dashboard.widgets.some((widget) => widget.id === metricCode)) {
    throw AppError.notFound(`Metric '${metricCode}' was not found for this dashboard.`);
  }
  if (!permissions.includes(definition.permission)) {
    throw AppError.forbidden("You do not have access to this metric.");
  }

  const filters = normalizeFilters(input);
  const ctx = createMetricContext({ filters, actorUserId, tx });

  return {
    dashboard: dashboardSummary(dashboard),
    filters,
    generatedAt: new Date().toISOString(),
    metric: await metricRegistry.executeMetric(definition, ctx),
  };
}

/* ---------------------------------------------------------------------------
 * Excel export: the computed metrics as tables (see export/dashboardWorkbook.js)
 * ------------------------------------------------------------------------- */

async function toExcel({ dashboard, filters, generatedAt, metrics }, { title, fileLabel, tx }) {
  const buffer = await buildDashboardWorkbook({
    dashboard,
    filters,
    generatedAt,
    metrics,
    title,
    filterLabels: await filterLabelsQuery.fetchFilterLabels(filters, tx),
  });
  return { fileName: exportFileName(fileLabel, generatedAt), mimeType: XLSX_MIME_TYPE, buffer };
}

/** The dashboard (visible widgets, or `filters.widgets`) as an Excel workbook. */
export async function exportDashboardExcel({ tx = null, ...request }) {
  const result = await getDashboard({ ...request, tx });
  return toExcel(result, { fileLabel: `${result.dashboard.name}-dashboard`, tx });
}

/** One metric as an Excel workbook. */
export async function exportMetricExcel({ tx = null, ...request }) {
  const result = await getMetric({ ...request, tx });
  return toExcel(
    { ...result, metrics: [result.metric] },
    { title: `${result.metric.label} (${result.dashboard.name} dashboard)`, fileLabel: result.metric.label, tx },
  );
}

export async function getLayout({ dashboardType, userId, permissions, tx = null }) {
  const dashboard = requireDashboard(dashboardType, permissions);
  return presentLayout(dashboard, await layoutService.resolveLayout(dashboard, userId, tx), permissions);
}

export async function saveLayout({ dashboardType, userId, permissions, layout, tx = null }) {
  const dashboard = requireDashboard(dashboardType, permissions);
  return presentLayout(dashboard, await layoutService.saveLayout(dashboard, userId, layout, tx), permissions);
}

export async function resetLayout({ dashboardType, userId, permissions, tx = null }) {
  const dashboard = requireDashboard(dashboardType, permissions);
  return presentLayout(dashboard, await layoutService.resetLayout(dashboard, userId, tx), permissions);
}

export default Object.freeze({
  getAvailableDashboards,
  getDashboard,
  getMetric,
  exportDashboardExcel,
  exportMetricExcel,
  getLayout,
  saveLayout,
  resetLayout,
});
