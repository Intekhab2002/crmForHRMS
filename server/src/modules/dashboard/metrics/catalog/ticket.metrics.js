/**
 * Ticket volume metrics: counts by status and by the user's relationship
 * to the ticket, plus status/severity distributions.
 */
import ticketQuery from "../../queries/ticket.query.js";
import {
  FILTERS,
  PERMISSION,
  TIME_PERIOD,
  UNIT,
  VIZ,
  actor,
  bucket,
  column,
  defineMetric,
  drillToTickets,
  lowerIsBetter,
  series,
  TONE,
} from "../metricKit.js";

/**
 * How the authenticated user relates to the counted tickets: the count
 * option for ticket.query and the matching ticket list criteria.
 */
const RELATION = Object.freeze({
  assigned: { option: (ctx) => ({ assignedTo: ctx.actorUserId }), criteria: { assignedUserId: actor } },
  created: { option: (ctx) => ({ createdBy: ctx.actorUserId }), criteria: { createdByUserId: actor } },
  related: { option: (ctx) => ({ relatedTo: ctx.actorUserId }), criteria: { involvedUserId: actor } },
  unassigned: { option: () => ({ unassigned: true }), criteria: { assignment: "UNASSIGNED" } },
});

const NO_RELATION = Object.freeze({ option: () => ({}), criteria: {} });

/** A KPI counting tickets in scope, optionally by status and relation. */
function ticketCount({ code, name, description, status, relation, targets = null }) {
  const scope = relation ? RELATION[relation] : NO_RELATION;

  return defineMetric({
    code,
    name,
    description,
    permission: PERMISSION.TICKET,
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    targets,
    resolve: (ctx) =>
      ticketQuery.countTickets(ctx.filters, { statusCodes: status, ...scope.option(ctx) }, ctx.tx),
    drillDown: drillToTickets({ ...scope.criteria, ...(status ? { statusCode: status } : {}) }),
  });
}

export default [
  ticketCount({
    code: "tickets.total",
    name: "Total Tickets",
    description: "Tickets created within the selected reporting scope.",
  }),
  ticketCount({
    code: "tickets.open",
    name: "Open Tickets",
    description: "Tickets currently in Open status within the selected scope.",
    status: ["OPEN"],
  }),
  ticketCount({
    code: "tickets.in_progress",
    name: "In Progress",
    description: "Tickets currently in In Progress status.",
    status: ["IN_PROGRESS"],
  }),
  ticketCount({
    code: "tickets.waiting",
    name: "Waiting",
    description: "Tickets currently waiting for response.",
    status: ["WAIT_FOR_RESPONSE"],
  }),
  ticketCount({
    code: "tickets.closed",
    name: "Closed Tickets",
    description: "Tickets currently in Closed status.",
    status: ["CLOSED"],
  }),
  ticketCount({
    code: "tickets.unassigned",
    name: "Unassigned Tickets",
    description: "Tickets with no assigned user.",
    relation: "unassigned",
    targets: lowerIsBetter({ good: 0, warning: 2, idealValue: 0, minimum: 0, target: 0 }),
  }),

  ticketCount({
    code: "tickets.my_created",
    name: "Created by Me",
    description: "Tickets you created.",
    relation: "created",
  }),
  ticketCount({
    code: "tickets.my_assigned",
    name: "Assigned to Me",
    description: "Tickets currently assigned to you.",
    relation: "assigned",
  }),
  ticketCount({
    code: "tickets.my_open",
    name: "My Open Tickets",
    description: "Open tickets assigned to you.",
    relation: "assigned",
    status: ["OPEN"],
  }),
  ticketCount({
    code: "tickets.my_in_progress",
    name: "My In Progress",
    description: "In-progress tickets assigned to you.",
    relation: "assigned",
    status: ["IN_PROGRESS"],
  }),
  ticketCount({
    code: "tickets.my_waiting",
    name: "My Waiting Tickets",
    description: "Tickets waiting for response and assigned to you.",
    relation: "assigned",
    status: ["WAIT_FOR_RESPONSE"],
  }),
  ticketCount({
    code: "tickets.my_closed",
    name: "My Closed Tickets",
    description: "Closed tickets that you created or that are assigned to you.",
    relation: "related",
    status: ["CLOSED"],
  }),

  defineMetric({
    code: "tickets.my_tickets",
    name: "My Tickets",
    description: "Your 10 most recently updated assigned tickets.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.TABLE,
    timePeriod: TIME_PERIOD.CREATED,
    table: {
      columns: [
        column("ticket_number", "Ticket"),
        column("subject", "Subject"),
        column("status_name", "Status"),
        column("priority", "Priority"),
        column("updated_at", "Updated", "datetime"),
      ],
    },
    resolve: (ctx) => ticketQuery.fetchMyTickets(ctx.filters, ctx.actorUserId, ctx.tx, 10),
    drillDown: drillToTickets({ assignedUserId: actor }),
  }),

  defineMetric({
    code: "tickets.status_distribution",
    name: "Ticket Status",
    description: "Ticket distribution across statuses.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.DONUT,
    timePeriod: TIME_PERIOD.CREATED,
    resolve: (ctx) => ticketQuery.fetchStatusDistribution(ctx.filters, ctx.tx),
    drillDown: drillToTickets({}, { bucket: bucket("statusCode", "key") }),
  }),
  defineMetric({
    code: "tickets.severity_distribution",
    name: "Ticket Severity",
    description: "Ticket distribution by severity.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.BAR,
    timePeriod: TIME_PERIOD.CREATED,
    chart: { xAxisKey: "label", series: [series("value", "Tickets")] },
    resolve: (ctx) => ticketQuery.fetchSeverityDistribution(ctx.filters, ctx.tx),
    drillDown: drillToTickets({}, { bucket: bucket("severityId") }),
  }),
  defineMetric({
    code: "tickets.created_closed_trend",
    name: "Created vs Closed",
    description: "Tickets created per day, and how many of them are now closed.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.LINE,
    timePeriod: TIME_PERIOD.CREATED,
    chart: { xAxisKey: "date", series: [series("created", "Created"), series("closed", "Closed", UNIT.COUNT, { tone: TONE.POSITIVE })] },
    resolve: (ctx) => ticketQuery.fetchCreatedClosedTrend(ctx.filters, ctx.tx),
  }),
];
