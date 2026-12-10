/**
 * Dashboard routes. Each dashboard type gets its own static routes so the
 * RBAC permission is bound at registration time:
 *
 *   GET  /dashboard/available
 *   GET  /dashboard/:type                       compute the dashboard
 *   GET  /dashboard/:type/metrics/:metricCode   compute one metric
 *   GET  /dashboard/:type/export/excel          the dashboard as an Excel workbook
 *   GET  /dashboard/:type/metrics/:metricCode/export/excel  one metric as Excel
 *   GET  /dashboard/:type/layout                the user's layout
 *   PUT  /dashboard/:type/layout                save the user's layout
 *   POST /dashboard/:type/layout/reset          restore the default layout
 */
import { Router } from "express";
import authMiddleware from "../auth/auth.middleware.js";
import rbacMiddleware from "../rbac/rbac.middleware.js";
import controller from "./dashboard.controller.js";
import validator from "./dashboard.validator.js";
import { DASHBOARD_PERMISSION, DASHBOARD_TYPES } from "./dashboard.constants.js";

const router = Router();
const { authenticate } = authMiddleware;
const { requirePermission } = rbacMiddleware;

const TARGETS = { query: "validatedQuery", params: "validatedParams", body: "validatedBody" };

/** Parse `req[target]` with a zod schema into `req.validated*`. */
const validate = (schema, target) => (req, res, next) => {
  try {
    req[TARGETS[target]] = schema.parse(req[target]);
    next();
  } catch (error) {
    next(error);
  }
};

/** The dashboard type is known from the route itself, not from the URL. */
const forDashboard = (dashboardType) => (req, res, next) => {
  req.dashboardType = dashboardType;
  next();
};

router.get("/available", authenticate, controller.available);

for (const dashboardType of DASHBOARD_TYPES) {
  const base = `/${dashboardType}`;
  const guard = [
    authenticate,
    requirePermission(DASHBOARD_PERMISSION[dashboardType]),
    forDashboard(dashboardType),
  ];
  const query = validate(validator.dashboardQuerySchema, "query");

  router.get(base, ...guard, query, controller.dashboard);
  router.get(
    `${base}/metrics/:metricCode`,
    ...guard,
    query,
    validate(validator.metricCodeParamSchema, "params"),
    controller.metric,
  );
  router.get(`${base}/export/excel`, ...guard, query, controller.exportDashboard);
  router.get(
    `${base}/metrics/:metricCode/export/excel`,
    ...guard,
    query,
    validate(validator.metricCodeParamSchema, "params"),
    controller.exportMetric,
  );
  router.get(`${base}/layout`, ...guard, controller.layout);
  router.put(`${base}/layout`, ...guard, validate(validator.layoutSchema, "body"), controller.updateLayout);
  router.post(`${base}/layout/reset`, ...guard, controller.resetLayout);
}

export default router;
