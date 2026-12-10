/**
 * Tickets broken down by status, severity and SLA status.
 *
 * Each dimension yields two metrics from the same dataset (one query):
 * - the overall distribution (donut / bar), and
 * - "created by me" vs "assigned to me" side by side (grouped bars).
 */
import {
  FILTERS,
  PERMISSION,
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
import { breakdown } from "../datasets.js";

/**
 * Per dimension (keyed by breakdown dataset): metric code slug, chart type
 * of the overall distribution, ticket list parameter, permission, column
 * header, and what a healthy distribution looks like.
 */
const DIMENSIONS = Object.freeze({
  status: {
    slug: "status",
    visualization: VIZ.DONUT,
    title: "Ticket Status",
    header: "Status",
    param: "statusCode",
    permission: PERMISSION.TICKET,
    expectation: expected({
      idealValue: "Most tickets Closed; Open and Wait For Response close to zero",
      minimum: 0,
      maximum: "Total tickets (per status)",
    }),
    reading: "Where tickets sit in their lifecycle. A large Open share means work is not being picked up; a large Wait For Response share means tickets are blocked on requesters.",
  },
  severity: {
    slug: "severity",
    visualization: VIZ.BAR,
    title: "Ticket Severity",
    header: "Severity",
    param: "severityId",
    permission: PERMISSION.TICKET,
    expectation: expected({
      idealValue: "Few tickets at the highest severities",
      minimum: 0,
      maximum: "Total tickets (per severity)",
    }),
    reading: "The impact mix of incoming work. A growing share of high-severity tickets signals a stability problem and needs more senior capacity.",
  },
  slaStatus: {
    slug: "sla_status",
    visualization: VIZ.DONUT,
    title: "SLA Status",
    header: "SLA status",
    param: "slaStatus",
    permission: PERMISSION.SLA,
    expectation: expected({
      idealValue: "Breached at zero; most tickets Completed or Running",
      minimum: 0,
      maximum: "Total tickets (per SLA status)",
    }),
    reading: "The current SLA state of each ticket. Not Tracked means no SLA policy applies to the ticket; Breached tickets have already missed their target.",
  },
});

const SCOPE = "Tickets created in the selected reporting period that match the dashboard filters.";

function distribution(key) {
  const dimension = DIMENSIONS[key];
  return defineMetric({
    code: `tickets.${dimension.slug}`,
    name: dimension.title,
    description: `All tickets in scope by ${dimension.header.toLowerCase()}.`,
    permission: dimension.permission,
    visualization: dimension.visualization,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET_WITH_SLA,
    targets: dimension.expectation,
    docs: {
      calculation: `Count of tickets in scope per current ${dimension.header.toLowerCase()}. Every value is listed, including those with no tickets.`,
      interpretation: dimension.reading,
      dataSource: SCOPE,
    },
    chart: chart({ series: [series("value", "Tickets")] }),
    table: { columns: [column("label", dimension.header), column("value", "Tickets", UNIT.COUNT)] },
    resolve: (ctx) => breakdown(ctx, key),
    drillDown: drillToTickets({}, { bucket: bucket(dimension.param) }),
  });
}

const MINE = [
  series("created", "Created by me", UNIT.COUNT, { tone: TONE.PRIMARY }),
  series("assigned", "Assigned to me", UNIT.COUNT, { tone: TONE.CAUTION }),
];

function mine(key) {
  const dimension = DIMENSIONS[key];
  return defineMetric({
    code: `tickets.my_${dimension.slug}`,
    name: `My Tickets by ${dimension.header}`,
    description: `Tickets you created and tickets assigned to you, by ${dimension.header.toLowerCase()}.`,
    permission: dimension.permission,
    visualization: VIZ.BAR,
    timePeriod: TIME_PERIOD.CREATED,
    filters: FILTERS.TICKET_WITH_SLA,
    targets: dimension.expectation,
    docs: {
      calculation: `For each ${dimension.header.toLowerCase()}: count of tickets in scope created by you, and count assigned to you. A ticket you created and own appears in both.`,
      interpretation: `${dimension.reading} Compare the two bars: "created" tracks the requests you are waiting on, "assigned" the work you owe.`,
      dataSource: SCOPE,
    },
    chart: chart({ series: MINE }),
    table: {
      columns: [
        column("label", dimension.header),
        column("created", "Created by me", UNIT.COUNT),
        column("assigned", "Assigned to me", UNIT.COUNT),
      ],
    },
    resolve: (ctx) => breakdown(ctx, key),
    drillDown: drillToTickets(
      { involvedUserId: actor },
      {
        bucket: bucket(dimension.param),
        series: { created: { createdByUserId: actor }, assigned: { assignedUserId: actor } },
      },
    ),
  });
}

const KEYS = Object.keys(DIMENSIONS);

export default [...KEYS.map(distribution), ...KEYS.map(mine)];
