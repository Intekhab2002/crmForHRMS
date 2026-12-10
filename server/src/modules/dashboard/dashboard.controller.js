import rbacService from "../rbac/rbac.service.js";
import service from "./dashboard.service.js";

/**
 * Permissions are resolved through the central RBAC service; the
 * authentication middleware only establishes identity.
 */
async function requestContext(req) {
  const userId = req.auth?.userId ?? null;
  if (!userId) return { userId: null, permissions: [] };

  const authorization = await rbacService.getAuthorizationContext(userId);
  return {
    userId,
    permissions: authorization.permissions.map((permission) => permission.code),
  };
}

/** Wrap a service call in the standard JSON envelope. */
const handle = (message, call) => async (req, res, next) => {
  try {
    const { userId, permissions } = await requestContext(req);
    const data = await call({ req, userId, permissions, dashboardType: req.dashboardType });
    res.json({ success: true, statusCode: 200, message, data });
  } catch (error) {
    next(error);
  }
};

/** Send a generated file; reports may hold confidential data, so never cache it. */
const download = (call) => async (req, res, next) => {
  try {
    const { userId, permissions } = await requestContext(req);
    const file = await call({ req, userId, permissions, dashboardType: req.dashboardType });
    res.attachment(file.fileName);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Length", file.buffer.length);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(file.buffer);
  } catch (error) {
    next(error);
  }
};

export const available = handle("Dashboards retrieved successfully.", ({ permissions }) =>
  service.getAvailableDashboards({ permissions }),
);

export const dashboard = handle("Dashboard retrieved successfully.", ({ req, userId, permissions, dashboardType }) =>
  service.getDashboard({ dashboardType, filters: req.validatedQuery, permissions, actorUserId: userId }),
);

export const metric = handle("Metric retrieved successfully.", ({ req, userId, permissions, dashboardType }) =>
  service.getMetric({
    dashboardType,
    metricCode: req.validatedParams.metricCode,
    filters: req.validatedQuery,
    permissions,
    actorUserId: userId,
  }),
);

export const exportDashboard = download(({ req, userId, permissions, dashboardType }) =>
  service.exportDashboardExcel({ dashboardType, filters: req.validatedQuery, permissions, actorUserId: userId }),
);

export const exportMetric = download(({ req, userId, permissions, dashboardType }) =>
  service.exportMetricExcel({
    dashboardType,
    metricCode: req.validatedParams.metricCode,
    filters: req.validatedQuery,
    permissions,
    actorUserId: userId,
  }),
);

export const layout = handle("Dashboard layout retrieved successfully.", ({ userId, permissions, dashboardType }) =>
  service.getLayout({ dashboardType, userId, permissions }),
);

export const updateLayout = handle("Dashboard layout saved successfully.", ({ req, userId, permissions, dashboardType }) =>
  service.saveLayout({ dashboardType, userId, permissions, layout: req.validatedBody }),
);

export const resetLayout = handle("Dashboard layout reset successfully.", ({ userId, permissions, dashboardType }) =>
  service.resetLayout({ dashboardType, userId, permissions }),
);

export default Object.freeze({
  available,
  dashboard,
  metric,
  exportDashboard,
  exportMetric,
  layout,
  updateLayout,
  resetLayout,
});
