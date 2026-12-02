import { Router } from "express";
import authMiddleware from "../auth/auth.middleware.js";
import rbacMiddleware from "../rbac/rbac.middleware.js";
import { RBAC_PERMISSIONS } from "../rbac/rbac.constants.js";
import controller from "./sla.controller.js";
import { ticketSlaParamSchema } from "./sla.validator.js";

const router = Router();
const { authenticate } = authMiddleware;
const { requirePermission } = rbacMiddleware;

const validateParams = (req, res, next) => {
  try {
    req.params = ticketSlaParamSchema.parse(req.params);
    next();
  } catch (error) {
    next(error);
  }
};

router.get(
  "/:ticketId/sla",
  authenticate,
  requirePermission(RBAC_PERMISSIONS.SLA_READ),
  validateParams,
  controller.ticketSla,
);

router.get(
  "/:ticketId/sla/history",
  authenticate,
  requirePermission(RBAC_PERMISSIONS.SLA_READ),
  validateParams,
  controller.history,
);

router.post(
  "/:ticketId/sla/recalculate",
  authenticate,
  requirePermission(RBAC_PERMISSIONS.SLA_RECALCULATE),
  validateParams,
  controller.recalc,
);

export default router;
