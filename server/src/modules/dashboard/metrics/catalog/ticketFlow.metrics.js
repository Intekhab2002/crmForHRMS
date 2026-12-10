/**
 * Ticket flow and ownership: demand vs. delivery over time, who holds the
 * work, and the user's own recent tickets.
 */
import agentQuery from "../../queries/agent.query.js";
import ticketQuery from "../../queries/ticket.query.js";
import { ticketFlow } from "../datasets.js";
import {
  AXIS,
  BY_TICKET_STATUS,
  FILTERS,
  MARK,
  PERMISSION,
  TICKET_STATUS_COLUMNS,
  TICKET_STATUS_SERIES,
  TIME_PERIOD,
  TONE,
  UNIT,
  VIZ,
  actor,
  bucket,
  chart,
  column,
  defineMetric,
  drillToTickets,
  expected,
  series,
} from "../metricKit.js";

const FLOW_SERIES = [
  series("created", "Created", UNIT.COUNT, { tone: TONE.PRIMARY, mark: MARK.BAR }),
  series("closed", "Closed", UNIT.COUNT, { tone: TONE.POSITIVE, mark: MARK.BAR }),
  series("backlog", "Open backlog", UNIT.COUNT, { tone: TONE.CAUTION, mark: MARK.LINE, axis: AXIS.RIGHT }),
];

const FLOW_COLUMNS = [
  column("period", "Period", "date"),
  column("created", "Created", UNIT.COUNT),
  column("closed", "Closed", UNIT.COUNT),
  column("backlog", "Open backlog", UNIT.COUNT),
];

const FLOW_EXPECTATION = expected({
  idealValue: "Closed bars at or above Created bars; backlog line flat or falling",
  minimum: 0,
  maximum: "No upper limit",
});

const FLOW_DOCS = {
  calculation:
    "Per time bucket: Created = tickets created in the bucket; Closed = tickets that moved to Closed in the bucket (from the status history, whenever they were created); Open backlog = tickets not closed at the end of the bucket, counting reopened tickets. The bucket is a day, week or month depending on the length of the period.",
  dataSource: "Tickets and their status-change history, filtered by the dashboard filters; the period selects the time buckets.",
  belowTarget: "When Created stays above Closed the backlog grows: review capacity, unassigned tickets and the oldest backlog.",
  aboveTarget: "Closing faster than demand: the backlog is being worked down.",
};

/** Time-series metric result: rows plus the bucket size for axis labels. */
const timeSeries = ({ granularity, rows }) => ({ data: rows, metadata: { granularity } });

export default [
  defineMetric({
    code: "tickets.flow",
    name: "Demand, Closures & Backlog",
    description: "Tickets created vs. closed per period, with the open backlog at the end of each period.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.COMBO,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    targets: FLOW_EXPECTATION,
    docs: {
      ...FLOW_DOCS,
      interpretation:
        "Three signals in one view: demand (Created), delivery (Closed) and their net effect (Open backlog, right axis). A rising backlog line means demand outpaces delivery.",
    },
    chart: chart({ xAxisKey: "period", series: FLOW_SERIES }),
    table: { columns: FLOW_COLUMNS },
    resolve: async (ctx) => timeSeries(await ticketFlow(ctx)),
  }),

  defineMetric({
    code: "tickets.my_flow",
    name: "My Created vs Closed",
    description: "Your tickets (created by or assigned to you) created vs. closed per period, with your open backlog.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.COMBO,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    targets: FLOW_EXPECTATION,
    docs: {
      ...FLOW_DOCS,
      calculation: `${FLOW_DOCS.calculation} Only tickets you created or that are assigned to you are counted.`,
      interpretation:
        "Your personal flow: how fast your tickets arrive, how fast they get closed, and whether your open backlog (right axis) is growing.",
    },
    chart: chart({ xAxisKey: "period", series: FLOW_SERIES }),
    table: { columns: FLOW_COLUMNS },
    resolve: async (ctx) => timeSeries(await ticketFlow(ctx, { involvedUserId: ctx.actorUserId })),
  }),

  defineMetric({
    code: "tickets.agent_workload",
    name: "Tickets per Agent",
    description: "Tickets assigned to each agent by status, for every user who can create or update tickets.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.BAR,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    targets: expected({
      idealValue: "Evenly spread across agents, with little Open work per agent",
      minimum: 0,
      maximum: "No upper limit",
    }),
    docs: {
      calculation:
        "For each active user holding the ticket create or update permission: tickets in scope assigned to them, split by current status. The table adds tickets they created and assigned tickets whose SLA is breached.",
      interpretation:
        "Who holds the work and in what state. Long bars show overloaded agents; agents with zero tickets are idle capacity. A large Open segment means assigned work has not been started.",
      dataSource: "Tickets created in the reporting period; agents from the role and permission configuration.",
      aboveTarget: "Rebalance by reassigning Open tickets from the most loaded agents to those with spare capacity.",
    },
    chart: chart({ series: TICKET_STATUS_SERIES, stacked: true }),
    table: {
      columns: [
        column("label", "Agent"),
        column("assigned", "Assigned", UNIT.COUNT),
        ...TICKET_STATUS_COLUMNS,
        column("created", "Created", UNIT.COUNT),
        column("breached", "SLA breached", UNIT.COUNT),
      ],
    },
    resolve: (ctx) => agentQuery.fetchAgentWorkload(ctx.filters, ctx.tx),
    drillDown: drillToTickets({}, { bucket: bucket("assignedUserId"), series: BY_TICKET_STATUS }),
  }),

  defineMetric({
    code: "tickets.my_tickets",
    name: "My Recent Tickets",
    description: "Your 10 most recently updated assigned tickets.",
    permission: PERMISSION.TICKET,
    visualization: VIZ.TABLE,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET,
    targets: expected({ idealValue: "Recently updated, none left untouched", minimum: 0, maximum: 10 }),
    docs: {
      calculation: "The 10 tickets assigned to you with the latest update time.",
      interpretation: "A shortcut to the work you touched most recently. Open a row to go to the ticket list.",
    },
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
];
