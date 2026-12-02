import { pipeline } from "node:stream/promises";

import { ApiResponse } from "../../helpers/ApiResponse.js";
import defaultLogger from "../../config/logger.js";

import defaultService from "./reports.service.js";
import { enqueueReportGeneration } from "./jobs/reportGeneration.job.js";

const pageMeta = (query, total) => {
  const totalPages = Math.ceil(total / query.limit);
  return {
    page: query.page,
    limit: query.limit,
    total,
    totalPages,
    hasNextPage: query.page < totalPages,
    hasPreviousPage: query.page > 1,
  };
};

/** Wraps an async handler so rejections reach the error middleware. */
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (error) {
    next(error);
  }
};

/**
 * HTTP adapter for reports. Dependencies are injectable for tests.
 */
export function createReportsController({
  service = defaultService,
  enqueue = enqueueReportGeneration,
  logger = defaultLogger,
} = {}) {
  const definitions = handle(async (req, res) =>
    ApiResponse.success(
      res,
      await service.listDefinitions(),
      "Report definitions retrieved successfully.",
    ),
  );

  const definition = handle(async (req, res) =>
    ApiResponse.success(
      res,
      await service.getDefinition(req.params.reportCode),
      "Report definition retrieved successfully.",
    ),
  );

  const preview = handle(async (req, res) => {
    const data = await service.preview(req.params.reportCode, req.body);

    logger.info("report_previewed", {
      reportCode: req.params.reportCode,
      userId: req.auth.userId,
      requestId: res.locals.requestId,
    });

    return ApiResponse.success(res, data, "Report preview generated successfully.");
  });

  const generate = handle(async (req, res) => {
    const run = await service.createGenerationRun(
      req.params.reportCode,
      req.body,
      req.auth.userId,
    );

    // The run is durable in report_runs; this only wakes the worker early.
    enqueue(run.id);

    return ApiResponse.created(
      res,
      {
        id: run.id,
        reportId: run.report_id,
        status: run.status,
        reportCode: run.report_code,
      },
      "Report generation queued successfully.",
    );
  });

  const runs = handle(async (req, res) => {
    const result = await service.listRuns(req.validatedQuery);

    return ApiResponse.paginated(
      res,
      result.rows,
      pageMeta(req.validatedQuery, result.total),
      "Report runs retrieved successfully.",
    );
  });

  const run = handle(async (req, res) =>
    ApiResponse.success(
      res,
      await service.getRun(req.params.runId),
      "Report run retrieved successfully.",
    ),
  );

  const remove = handle(async (req, res) => {
    const deleted = await service.deleteRun(req.params.runId, req.auth.userId);

    return ApiResponse.success(res, deleted, "Report deleted successfully.");
  });

  /** Streams the artifact instead of loading the whole file into memory. */
  const download = handle(async (req, res, next) => {
    const { artifact, file } = await service.openArtifact(
      req.params.runId,
      req.params.artifactType,
    );

    logger.info("report_downloaded", {
      reportRunId: req.params.runId,
      artifactId: artifact.id,
      artifactType: artifact.artifact_type,
      userId: req.auth.userId,
      requestId: res.locals.requestId,
    });

    // res.attachment() encodes non-ASCII file names (RFC 6266 filename*).
    res.attachment(artifact.file_name);
    res.setHeader("Content-Type", artifact.mime_type);
    res.setHeader("Content-Length", file.size);
    res.setHeader("X-Report-SHA256", artifact.sha256);
    // Reports are confidential: never store them in shared caches.
    res.setHeader("Cache-Control", "private, no-store");

    try {
      await pipeline(file.createStream(), res);
    } catch (error) {
      if (!res.headersSent) return next(error);

      // Client went away or the disk read failed mid-transfer; the response
      // has already been destroyed by pipeline().
      logger.warn("report_download_interrupted", {
        reportRunId: req.params.runId,
        artifactId: artifact.id,
        error: error.message,
      });
    }
  });

  return Object.freeze({
    definitions,
    definition,
    preview,
    generate,
    runs,
    run,
    remove,
    download,
  });
}

export default createReportsController();
