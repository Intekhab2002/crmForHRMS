# Dashboard module

Dashboards are configuration. Adding or rearranging content means editing a
definition file, not React pages or controllers.

```
dashboards/            WHAT each dashboard shows (one file per dashboard)
  dashboardKit.js        kpi() / half() / full() / hidden() size presets
metrics/
  catalog/             WHAT each metric is and HOW it is computed (by domain)
  metricKit.js           defineMetric() and shared vocabulary (units, targets, filters)
  drillDown.js           dashboard filters + metric criteria -> ticket list query
  datasets.js            queries shared by several metrics (run once per request)
  metricRegistry.js      collects catalogs, builds the response envelope
queries/               SQL only; sqlFilters.js holds the shared filter builder,
                         status groups (OPEN_STATUS_CODES, ...) and period bucketing
layout/                per-user layouts (geometry, persistence)
export/                Excel workbook for a dashboard or a single metric
dashboard.service.js   orchestration: access checks, layout, metric execution
```

The client (`client/src/modules/dashboard`) renders whatever the server sends:
one generic `DashboardView` for every dashboard type.

## Show an existing metric on a dashboard

Add one line to `dashboards/<type>.dashboard.js`:

```js
kpi("M012"),            // visible by default
hidden(half("M014")),   // available under "Manage widgets", off by default
full("M017", { h: 6 }), // any size field can be overridden
```

Widgets are laid out in list order (left to right, wrapping at 12 columns).
Users' saved layouts keep their arrangement; newly added widgets appear
below it.

## Add a new metric

1. Add a query to the relevant file in `queries/` (use `SqlParams` and
   `ticketConditions` / `scopedRunsCte` so filters behave like everywhere else).
2. Declare it in a `metrics/catalog/*.metrics.js` file:

   ```js
   defineMetric({
     code: "M050",
     name: "Reopen Rate",
     description: "Share of closed tickets that were reopened.",
     docs: {
       calculation: "Reopened tickets / closed tickets x 100.",
       interpretation: "Above 5% means fixes are not holding; review closures.",
     },
     permission: PERMISSION.TICKET,
     visualization: VIZ.KPI,
     unit: UNIT.PERCENT,
     timePeriod: TIME_PERIOD.CREATED,
     // Colors the KPI, and fills Ideal / Minimum / Maximum in the info button.
     targets: lowerIsBetter({ good: 2, warning: 5, target: 2, idealValue: 0, minimum: 0, maximum: 5 }),
     resolve: (ctx) => myQuery.fetchReopenRate(ctx.filters, ctx.tx),
   }),
   ```

   `description`, `docs.calculation`, `docs.interpretation` and
   `targets.idealValue/minimum/maximum` are required: startup fails without
   them. Values may be short texts (`maximum: "No upper limit"`); for metrics
   with no better direction use `expected({...})` or `VOLUME`.

   `resolve` returns a number (KPI), an array (chart/table rows), or
   `{ value, data, metadata }`. A KPI may add `metadata.basis`, the caption
   under its value (e.g. `"8 closed of 41 tickets"`). Tables take
   `table: { columns }`; charts take `chart(...)`:

   ```js
   chart({
     series: [
       series("met", "Met", UNIT.COUNT, { tone: TONE.POSITIVE }),
       series("breached", "Breached", UNIT.COUNT, { tone: TONE.NEGATIVE }),
       series("compliance", "Compliance %", UNIT.PERCENT, { mark: MARK.LINE, axis: AXIS.RIGHT }),
     ],
     stacked: true,                                           // bars stack, lines do not
     referenceLines: [referenceLine(95, "Target 95%", { axis: AXIS.RIGHT })],
   })
   ```

   Several metrics in one chart are several series. `VIZ.COMBO` draws bars
   and lines together on a left and a right axis; `VIZ.BAR` with
   `stacked` stacks; `orientation` forces horizontal or vertical bars (by
   default bars turn horizontal for many or long category names).
   `TICKET_STATUS_SERIES` / `BY_TICKET_STATUS` split any breakdown by ticket
   status. Trends bucket by day, week or month from the period length
   (`granularityFor`), sent as `metadata.granularity`.
3. Reference the code from a dashboard (above).

Startup fails fast on a duplicate metric code or a dashboard that references
an unknown metric. `npm run test:dashboard` checks every default layout.

## Drill-down to the ticket list

A metric with `drillDown` opens the ticket list showing exactly the tickets it
counts. Metrics declare *which* tickets; `metrics/drillDown.js` adds the
dashboard filters the metric is affected by (`filters`) and maps the period to
the metric's `timePeriod`:

```js
drillDown: drillToTickets({ statusCode: ["OPEN"], assignedUserId: actor }),     // KPI
drillDown: drillToTickets({}, { bucket: bucket("statusCode", "key") }),         // chart: row.key
drillDown: drillToTickets({}, { bucket: bucket("departmentId") }),              // chart: row.filterValue
drillDown: drillToTickets({}, {                                                  // one segment of a stack
  bucket: bucket("assignedUserId"),
  series: BY_TICKET_STATUS,                                                      // dataKey -> criteria
}),
```

A bucket replaces the dashboard filter on its own parameter, so every bucket
a query returns must lie inside that filter (`breakdown.query.js` limits its
domain by the own filter for this reason). A series whose tickets are
provably empty is not drillable.

The target is the ticket list's query contract
(`tickets/ticket.validator.js#ticketListFilterSchema`); the client keeps it
in the URL (`client/src/modules/tickets/utils/ticketListQuery.js`). Use list
parameters only, e.g. `statusCode`, `assignment`, `involvedUserId`,
`createdAfter`/`createdBefore`. When a metric needs a set the list cannot
express, add a filter to `TICKET_CONFIG.listFilterDefinitions` first.

`tests/dashboard/drillDown.test.js` fails if any drill-down produces a query
the ticket list rejects, and `defineMetric` refuses a drill-down on metrics
whose period the list cannot reproduce (`TIME_PERIOD.ACTIVATED`).

## Downloads

- `GET <apiPrefix>/<apiVersion>/dashboard/<type>/export/excel`: one workbook with an Overview sheet
  (filters, generated at), a KPIs sheet, one sheet per chart/table metric and
  a Definitions sheet (description, calculation, ideal/minimum/maximum).
- `GET <apiPrefix>/<apiVersion>/dashboard/<type>/metrics/<code>/export/excel`: the same for one
  metric.
- PDF is rendered on the client from the page itself
  (`client/src/modules/dashboard/utils/pdfExport.js`), so it matches what the
  user sees; elements marked `data-export-ignore` (menus, toggles) are left
  out.

## Add a new dashboard type

Add the type to `DASHBOARD_TYPE` and its RBAC permission to
`DASHBOARD_PERMISSION` (`dashboard.constants.js`), create
`dashboards/<type>.dashboard.js`, list it in `dashboards/index.js`, and add the
type to the `user_dashboard_layouts.dashboard_type` check constraint. On the
client, add it to `config/dashboardRegistry.js` and route it to
`<DashboardView type="<type>" />`.
