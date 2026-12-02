import { DateTime } from "luxon";

import AppError from "../../helpers/AppError.js";
import logger from "../../config/logger.js";
import { executeTransaction } from "../../database/transaction.js";

import repository from "./reports.repository.js";
import reportsConfig from "./reports.config.js";
import storage from "./storage/reportStorage.js";
import { resolveHandler } from "./handlers/index.js";
import { normalizeReportInput } from "./services/reportPeriod.js";
import { createReportRunProcessor } from "./services/reportRunProcessor.js";
import { createReportDeletion } from "./services/reportDeletion.js";
import { generateReportPdf } from "./generators/pdf/reportPdf.generator.js";
import { generateReportExcel } from "./generators/excel/reportExcel.generator.js";
import { ARTIFACT_TYPE, REPORT_ERROR_CODES } from "./reports.constants.js";

const processor = createReportRunProcessor({
  repository,
  storage,
  resolveHandler,
  renderers: {
    [ARTIFACT_TYPE.PDF]: generateReportPdf,
    [ARTIFACT_TYPE.XLSX]: generateReportExcel,
  },
  runInTransaction: (work) => executeTransaction(work),
  logger,
  company: reportsConfig.company,
});

export async function preview(code, input) {
  const handler = resolveHandler(code);
  const normalized = normalizeReportInput(input);

  const dataset = await handler.buildDataset(normalized);
  const eligibility = handler.getGenerationEligibility(dataset);

  return {
    ...handler.buildPreview(dataset, normalized, handler.definition),
    capabilities: {
      canGenerate: eligibility.canGenerate,
      reason: eligibility.reason,
    },
  };
}

function formatReportId(reportNumber, periodStart, timezone) {
  const periodMonth = DateTime.fromISO(periodStart, { setZone: true })
    .setZone(timezone)
    .toFormat("yyyy-MM");

  return `SLA-RPT-${periodMonth}-${String(reportNumber).padStart(6, "0")}`;
}

export async function createGenerationRun(code, input, userId) {
  const { definition } = resolveHandler(code);
  const normalized = normalizeReportInput(input);

  // Check registration first so a rejected request does not consume a
  // report number.
  const persistedDefinition = await repository.findDefinition(definition.code);
  if (!persistedDefinition) {
    throw AppError.conflict("Report definition is not registered in the database.", {
      code: REPORT_ERROR_CODES.DEFINITION_NOT_REGISTERED,
    });
  }

  const reportNumber = await repository.nextReportNumber();

  const run = await repository.createRun({
    reportId: formatReportId(reportNumber, normalized.periodStart, normalized.timezone),
    definitionId: persistedDefinition.id,
    reportCode: definition.code,
    reportVersion: definition.version,
    calculationVersion: definition.calculationVersion,
    periodStart: normalized.periodStart,
    periodEnd: normalized.periodEnd,
    dataCutoff: normalized.dataCutoff,
    timezone: normalized.timezone,
    filters: {
      policyIds: normalized.policyIds,
      severityKeys: normalized.severityKeys,
      statuses: normalized.statuses,
    },
    parameters: {
      period: normalized.period,
      definitionConfiguration: {
        methodology: definition.methodology,
        filters: definition.filters,
      },
    },
    requestedByUserId: userId,
  });

  logger.info("report_requested", {
    reportCode: definition.code,
    reportRunId: run.id,
    reportId: run.report_id,
    userId,
  });

  return run;
}

const deletion = createReportDeletion({
  repository,
  storage,
  runInTransaction: (work) => executeTransaction(work),
  logger,
});

export function processRun(runId) {
  return processor.processRun(runId);
}

export function deleteRun(runId, userId) {
  return deletion.deleteRun(runId, userId);
}

export async function listRuns(input) {
  return repository.listRuns(input);
}

export async function getRun(runId) {
  const run = await repository.getRunWithArtifacts(runId);
  if (!run) throw AppError.notFound("Report run not found.");
  return run;
}

export async function getArtifact(runId, artifactType) {
  const artifact = await repository.findArtifact(runId, artifactType.toUpperCase());
  if (!artifact) throw AppError.notFound("Report artifact not found.");
  return artifact;
}

/**
 * Opens a completed artifact for streaming. The stored size must match the
 * size recorded at generation; otherwise the file was altered or truncated.
 */
export async function openArtifact(runId, artifactType) {
  const artifact = await getArtifact(runId, artifactType);
  const file = await storage.open(artifact.storage_key);

  if (file.size !== Number(artifact.file_size_bytes)) {
    logger.error("report_artifact_size_mismatch", {
      reportRunId: runId,
      artifactId: artifact.id,
      expected: Number(artifact.file_size_bytes),
      actual: file.size,
    });

    throw AppError.internal("Report artifact is unavailable.", {
      code: REPORT_ERROR_CODES.ARTIFACT_CORRUPTED,
    });
  }

  return { artifact, file };
}

export async function listDefinitions() {
  return repository.listDefinitions();
}

export async function getDefinition(code) {
  const definition = await repository.findDefinition(code);
  if (!definition) {
    throw AppError.notFound(`Report definition '${code}' was not found.`);
  }
  return definition;
}

export default Object.freeze({
  preview,
  createGenerationRun,
  processRun,
  deleteRun,
  listRuns,
  getDefinition,
  getRun,
  getArtifact,
  openArtifact,
  listDefinitions,
});
