/**
 * Ticket volume KPIs: how many tickets, in which state, and how they relate
 * to the requesting user. Every KPI counts tickets created in the reporting
 * period and drills into exactly those tickets.
 */
import { SLA_STATUS } from "../../../sla/sla.constants.js";
import ticketQuery from "../../queries/ticket.query.js";
import {
  ACTIVE_STATUS_CODES,
  CLOSED_STATUS_CODES,
  OPEN_STATUS_CODES,
  percent,
} from "../../queries/sqlFilters.js";
import {
  FILTERS,
  PERMISSION,
  TIME_PERIOD,
  UNIT,
  VIZ,
  VOLUME,
  ZERO_IS_IDEAL,
  actor,
  defineMetric,
  drillToTickets,
  expected,
  higherIsBetter,
  lowerIsBetter,
} from "../metricKit.js";

/**
 * How the authenticated user relates to the counted tickets: the count
 * option for ticket.query and the matching ticket list criteria.
 */
const RELATION = Object.freeze({
  assigned: { option: (ctx) => ({ assignedTo: ctx.actorUserId }), criteria: { assignedUserId: actor } },
  created: { option: (ctx) => ({ createdBy: ctx.actorUserId }), criteria: { createdByUserId: actor } },
  unassigned: { option: () => ({ unassigned: true }), criteria: { assignment: "UNASSIGNED" } },
});

const NO_RELATION = Object.freeze({ option: () => ({}), criteria: {} });

const PERIOD_SCOPE = "Tickets created in the selected reporting period that match the dashboard filters.";

/**
 * A KPI counting tickets in scope, optionally narrowed by ticket status,
 * current SLA status and the user's relation to the ticket.
 */
function ticketCount({ code, name, description, status, slaStatus, relation, permission = PERMISSION.TICKET, targets, docs }) {
  const scope = relation ? RELATION[relation] : NO_RELATION;

  return defineMetric({
    code,
    name,
    description,
    permission,
    visualization: VIZ.KPI,
    unit: UNIT.COUNT,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    targets,
    docs: { dataSource: PERIOD_SCOPE, ...docs },
    resolve: (ctx) =>
      ticketQuery.countTickets(
        ctx.filters,
        { statusCodes: status, slaStatuses: slaStatus, ...scope.option(ctx) },
        ctx.tx,
      ),
    drillDown: drillToTickets({
      ...scope.criteria,
      ...(status ? { statusCode: status } : {}),
      ...(slaStatus ? { slaStatus } : {}),
    }),
  });
}

const OPEN_LABEL = OPEN_STATUS_CODES.join(" / ");

/** Personal workload has no universal target: it depends on capacity. */
const WORKLOAD = expected({ idealValue: "Within your working capacity", minimum: 0, maximum: "No upper limit" });

export default [
  /* ------------------------------ All tickets ------------------------------ */
  ticketCount({
    code: "tickets.total",
    name: "Total Tickets",
    description: "Tickets created in the reporting period.",
    targets: VOLUME,
    docs: {
      calculation: "Count of tickets created in the period that match the dashboard filters.",
      interpretation: "Overall demand on the service. Compare with previous periods: a sudden rise points to an incident or a new source of requests.",
    },
  }),
  ticketCount({
    code: "tickets.open",
    name: "Open Tickets",
    description: `Tickets still in ${OPEN_LABEL} status (not yet picked up).`,
    status: OPEN_STATUS_CODES,
    targets: lowerIsBetter({ idealValue: 0, minimum: 0, maximum: "Total tickets" }),
    docs: {
      calculation: `Count of tickets in scope whose current status is ${OPEN_LABEL}.`,
      interpretation: "Tickets waiting to be picked up. A growing number means new work arrives faster than it is started.",
      aboveTarget: "Check unassigned tickets and agent workload; reassign or triage the oldest open tickets first.",
    },
  }),
  ticketCount({
    code: "tickets.active",
    name: "Active Backlog",
    description: "Tickets not yet closed, whatever their working status.",
    status: ACTIVE_STATUS_CODES,
    targets: lowerIsBetter({ idealValue: 0, minimum: 0, maximum: "Total tickets" }),
    docs: {
      calculation: `Count of tickets in scope whose status is not ${CLOSED_STATUS_CODES.join(" / ")}.`,
      interpretation: "The unresolved workload. Read it with Created vs Closed: if closures keep pace with demand the backlog stays flat.",
      aboveTarget: "Review backlog aging and agent workload; focus on the oldest and highest-severity tickets.",
    },
  }),
  ticketCount({
    code: "tickets.closed",
    name: "Closed Tickets",
    description: "Tickets created in the period that are now closed.",
    status: CLOSED_STATUS_CODES,
    targets: higherIsBetter({ idealValue: "Equal to Total Tickets", minimum: 0, maximum: "Total Tickets" }),
    docs: {
      calculation: `Count of tickets in scope whose current status is ${CLOSED_STATUS_CODES.join(" / ")}.`,
      interpretation: "Delivered work for the period's demand. Divide by Total Tickets for the closure rate.",
    },
  }),
  ticketCount({
    code: "tickets.unassigned",
    name: "Unassigned Tickets",
    description: "Tickets with no assigned user.",
    relation: "unassigned",
    targets: lowerIsBetter({ good: 0, warning: 2, idealValue: 0, minimum: 0, maximum: "Total tickets", target: 0 }),
    docs: {
      calculation: "Count of tickets in scope with no assigned user.",
      interpretation: "Tickets nobody owns. Every unassigned ticket is at risk of being missed.",
      aboveTarget: "Assign the tickets; check whether assignment rules cover every category and department.",
    },
  }),
  defineMetric({
    code: "tickets.closure_rate",
    name: "Closure Rate",
    description: "Share of the period's tickets that are already closed.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.KPI,
    unit: UNIT.PERCENT,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    targets: higherIsBetter({ good: 80, warning: 60, idealValue: 100, minimum: 0, maximum: 100, target: 80 }),
    docs: {
      calculation: "Closed tickets ÷ Total tickets × 100, both counted over tickets created in the period.",
      interpretation: "How much of the period's demand has been delivered. Recent periods are naturally lower because their tickets are still being worked.",
      dataSource: PERIOD_SCOPE,
      belowTarget: "Compare Created vs Closed over time and review the oldest active tickets.",
      aboveTarget: "Healthy delivery. Confirm tickets are not being closed prematurely (watch for reopened tickets).",
    },
    resolve: async (ctx) => {
      const [closed, total] = await Promise.all([
        ticketQuery.countTickets(ctx.filters, { statusCodes: CLOSED_STATUS_CODES }, ctx.tx),
        ticketQuery.countTickets(ctx.filters, {}, ctx.tx),
      ]);
      return {
        value: percent(closed, total),
        metadata: { numerator: closed, denominator: total, basis: `${closed} closed of ${total} tickets` },
      };
    },
  }),

  /* ------------------------------ My tickets ------------------------------- */
  ticketCount({
    code: "tickets.my_created",
    name: "Created by Me",
    description: "Tickets you created.",
    relation: "created",
    targets: VOLUME,
    docs: {
      calculation: "Count of tickets in scope whose creator is you.",
      interpretation: "The requests you raised. Use the status charts to follow their progress.",
    },
  }),
  ticketCount({
    code: "tickets.my_assigned",
    name: "Assigned to Me",
    description: "Tickets currently assigned to you.",
    relation: "assigned",
    targets: WORKLOAD,
    docs: {
      calculation: "Count of tickets in scope whose current assignee is you, in any status.",
      interpretation: "Your total workload for the period, including closed tickets.",
    },
  }),
  ticketCount({
    code: "tickets.my_created_open",
    name: "My Open Requests",
    description: `Tickets you created that are still ${OPEN_LABEL}.`,
    relation: "created",
    status: OPEN_STATUS_CODES,
    targets: lowerIsBetter({ idealValue: 0, minimum: 0, maximum: "Created by Me" }),
    docs: {
      calculation: `Count of tickets you created whose current status is ${OPEN_LABEL}.`,
      interpretation: "Your requests that nobody has started on yet.",
      aboveTarget: "Follow up on the oldest ones, or check that they are assigned.",
    },
  }),
  ticketCount({
    code: "tickets.my_assigned_open",
    name: "My Open Assignments",
    description: `Tickets assigned to you that are still ${OPEN_LABEL}.`,
    relation: "assigned",
    status: OPEN_STATUS_CODES,
    targets: lowerIsBetter({ good: 0, warning: 5, idealValue: 0, minimum: 0, maximum: "Assigned to Me", target: 0 }),
    docs: {
      calculation: `Count of tickets assigned to you whose current status is ${OPEN_LABEL}.`,
      interpretation: "Work assigned to you that you have not started.",
      aboveTarget: "Pick up the oldest and highest-severity tickets first.",
    },
  }),
  ticketCount({
    code: "tickets.my_sla_breached",
    name: "My Breached SLAs",
    description: "Tickets assigned to you whose SLA is breached.",
    permission: PERMISSION.SLA,
    relation: "assigned",
    slaStatus: [SLA_STATUS.BREACHED],
    targets: ZERO_IS_IDEAL,
    docs: {
      calculation: "Count of tickets assigned to you whose current SLA status is Breached.",
      interpretation: "Commitments already missed on your tickets. Each one needs attention or a clear explanation to the requester.",
      aboveTarget: "Resolve breached tickets first and update requesters; look for a common cause (waiting on a dependency, wrong severity).",
    },
  }),

  /* ------------------------------ SLA state -------------------------------- */
  ticketCount({
    code: "sla.running",
    name: "SLA Running",
    description: "Tickets whose SLA clock is currently running.",
    permission: PERMISSION.SLA,
    slaStatus: [SLA_STATUS.RUNNING],
    targets: VOLUME,
    docs: {
      calculation: "Count of tickets in scope whose current SLA status is Running.",
      interpretation: "Tickets being worked against an SLA right now. Watch SLA Risk Exposure for the ones close to their deadline.",
    },
  }),
  ticketCount({
    code: "sla.breached",
    name: "SLA Breached",
    description: "Tickets whose current SLA is breached.",
    permission: PERMISSION.SLA,
    slaStatus: [SLA_STATUS.BREACHED],
    targets: ZERO_IS_IDEAL,
    docs: {
      calculation: "Count of tickets in scope whose current SLA status is Breached.",
      interpretation: "Tickets that have already missed their resolution target.",
      aboveTarget: "Prioritise breached tickets and review their severity, owner and dependencies.",
    },
  }),
];

