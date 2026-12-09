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
queries/               SQL only; sqlFilters.js holds the shared filter builder
layout/                per-user layouts (geometry, persistence)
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
     permission: PERMISSION.TICKET,
     visualization: VIZ.KPI,
     unit: UNIT.PERCENT,
     timePeriod: TIME_PERIOD.CREATED,
     targets: lowerIsBetter({ good: 2, warning: 5, target: 2 }), // colors the KPI
     resolve: (ctx) => myQuery.fetchReopenRate(ctx.filters, ctx.tx),
   }),
   ```

   `resolve` returns a number (KPI), an array (chart/table rows), or
   `{ value, data, metadata }`. Charts take `chart: { xAxisKey, series }`;
   tables take `table: { columns }`.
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
```

The target is the ticket list's query contract
(`tickets/ticket.validator.js#ticketListFilterSchema`); the client keeps it
in the URL (`client/src/modules/tickets/utils/ticketListQuery.js`). Use list
parameters only, e.g. `statusCode`, `assignment`, `involvedUserId`,
`createdAfter`/`createdBefore`. When a metric needs a set the list cannot
express, add a filter to `TICKET_CONFIG.listFilterDefinitions` first.

`tests/dashboard/drillDown.test.js` fails if any drill-down produces a query
the ticket list rejects, and `defineMetric` refuses a drill-down on metrics
whose period the list cannot reproduce (`TIME_PERIOD.ACTIVATED`).

## Add a new dashboard type

Add the type to `DASHBOARD_TYPE` and its RBAC permission to
`DASHBOARD_PERMISSION` (`dashboard.constants.js`), create
`dashboards/<type>.dashboard.js`, list it in `dashboards/index.js`, and add the
type to the `user_dashboard_layouts.dashboard_type` check constraint. On the
client, add it to `config/dashboardRegistry.js` and route it to
`<DashboardView type="<type>" />`.
