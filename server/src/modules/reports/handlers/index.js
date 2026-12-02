import AppError from "../../../helpers/AppError.js";

import { slaComplianceHandler } from "./slaCompliance.handler.js";
import { slaTicketDetailsHandler } from "./slaTicketDetails.handler.js";

/**
 * Report handler registry. A handler owns one report type:
 *   definition                       static metadata
 *   buildDataset(input, tx?)         loads and computes the dataset
 *   getRecordCount(dataset)
 *   getGenerationEligibility(dataset) -> { canGenerate, reason, errorCode }
 *   buildPreview(dataset, input, definition)
 *
 * Adding a report = adding a handler here and its renderers.
 */
const HANDLERS = new Map(
  [slaComplianceHandler, slaTicketDetailsHandler].map((handler) => [
    handler.definition.code,
    handler,
  ]),
);

export function resolveHandler(code) {
  const handler = HANDLERS.get(code);

  if (!handler) {
    throw AppError.notFound(`Report definition '${code}' was not found.`);
  }

  return handler;
}

export const reportHandlers = HANDLERS;

export default Object.freeze({ resolveHandler, reportHandlers });
