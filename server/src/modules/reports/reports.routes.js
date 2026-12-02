import { Router } from "express";

import authMiddleware from "../auth/auth.middleware.js";
import rbacMiddleware from "../rbac/rbac.middleware.js";

import defaultController from "./reports.controller.js";
import validator from "./reports.validator.js";
import { REPORT_PERMISSIONS } from "./reports.constants.js";

/**
 * Parses part of the request with a Zod schema. Express 5 exposes req.query
 * as a getter, so validated query strings are stored on req.validatedQuery.
 */
const validate = (schema, source) => (req, res, next) => {
  try {
    const parsed = schema.parse(req[source]);
    if (source === "query") req.validatedQuery = parsed;
    else req[source] = parsed;
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Builds the reports router. Authentication and authorization run before
 * any validation, so unauthenticated callers learn nothing about inputs.
 */
export function createReportsRouter({
  authenticate = authMiddleware.authenticate,
  requirePermission = rbacMiddleware.requirePermission,
  controller = defaultController,
} = {}) {
  const router = Router();

  const canRead = [authenticate, requirePermission(REPORT_PERMISSIONS.READ)];
  const canGenerate = [authenticate, requirePermission(REPORT_PERMISSIONS.GENERATE)];
  const canDownload = [authenticate, requirePermission(REPORT_PERMISSIONS.DOWNLOAD)];
  const canDelete = [authenticate, requirePermission(REPORT_PERMISSIONS.DELETE)];

  router.get("/", ...canRead, controller.definitions);

  router.get(
    "/runs",
    ...canRead,
    validate(validator.listRunsSchema, "query"),
    controller.runs,
  );

  router.get(
    "/runs/:runId",
    ...canRead,
    validate(validator.runIdParamSchema, "params"),
    controller.run,
  );

  router.delete(
    "/runs/:runId",
    ...canDelete,
    validate(validator.runIdParamSchema, "params"),
    controller.remove,
  );

  router.get(
    "/runs/:runId/artifacts/:artifactType",
    ...canDownload,
    validate(validator.artifactParamSchema, "params"),
    controller.download,
  );

  router.get(
    "/:reportCode",
    ...canRead,
    validate(validator.reportCodeParamSchema, "params"),
    controller.definition,
  );

  router.post(
    "/:reportCode/preview",
    ...canRead,
    validate(validator.reportCodeParamSchema, "params"),
    validate(validator.previewSchema, "body"),
    controller.preview,
  );

  router.post(
    "/:reportCode/generate",
    ...canGenerate,
    validate(validator.reportCodeParamSchema, "params"),
    validate(validator.generateSchema, "body"),
    controller.generate,
  );

  return router;
}

export default createReportsRouter();
