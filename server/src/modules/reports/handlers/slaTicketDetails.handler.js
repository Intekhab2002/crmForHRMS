import { slaTicketDetailsDefinition } from "../definitions/slaTicketDetails.definition.js";
import { listRuns } from "../queries/reportRun.query.js";
import { fetchBreachEpisodes } from "../queries/slaBreachEpisode.query.js";
import { buildSlaTicketDetails } from "../queries/slaTicketDetails.query.js";
import {
  ALWAYS_ELIGIBLE,
  assertWithinRowLimit,
  countTickets,
  previewHeader,
} from "./handler.utils.js";

/** Two queries in total: runs (with ticket fields) and breach episodes. */
export async function buildTicketDetailsDataset(input, tx = null) {
  const runs = await listRuns(input, tx);
  assertWithinRowLimit(runs.length);

  const breachEpisodes = runs.length
    ? await fetchBreachEpisodes(runs, input.dataCutoff, tx)
    : [];
  const ticketDetails = buildSlaTicketDetails(runs, breachEpisodes, input.dataCutoff);

  return {
    ticketDetails,
    // The run lifecycle reads dataset.runs; keep the common contract.
    runs: ticketDetails,
    scope: { ticketCount: countTickets(ticketDetails, (row) => row.ticketNumber) },
  };
}

export const slaTicketDetailsHandler = Object.freeze({
  definition: slaTicketDetailsDefinition,
  buildDataset: buildTicketDetailsDataset,
  getRecordCount: (dataset) => dataset.ticketDetails.length,
  getGenerationEligibility: () => ALWAYS_ELIGIBLE,

  buildPreview(dataset, input, definition) {
    const rows = dataset.ticketDetails.length;
    const tickets = dataset.scope.ticketCount;

    return {
      ...previewHeader(definition, input, rows),
      ticketCount: tickets,
      previewCards: [
        { label: "SLA Ticket Rows", value: rows },
        { label: "Tickets", value: tickets },
      ],
    };
  },
});

export default slaTicketDetailsHandler;
