import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, full, half, hidden, kpi } from "./dashboardKit.js";

/** Six KPIs share the first row. */
const compactKpi = (id) => kpi(id, { w: 2 });

export default defineDashboard({
  code: DASHBOARD_TYPE.OPERATIONAL,
  name: "Operational",
  description: "Your own tickets: what you raised, what you owe, and their ticket and SLA state.",
  widgets: [
    // My numbers
    compactKpi("tickets.total"),
    compactKpi("tickets.my_created"),
    compactKpi("tickets.my_assigned"),
    compactKpi("tickets.my_created_open"),
    compactKpi("tickets.my_assigned_open"),
    compactKpi("tickets.my_sla_breached"),

    // Ticket status: everyone vs. me
    half("tickets.status"),
    half("tickets.my_status"),

    // SLA status: everyone vs. me
    half("tickets.sla_status"),
    half("tickets.my_sla_status"),

    // Severity and flow
    half("tickets.my_severity"),
    half("tickets.my_flow"),

    // Available in "Manage widgets"
    hidden(full("tickets.my_tickets", { h: 6 })),
    hidden(half("tickets.severity")),
    hidden(full("tickets.flow")),
    hidden(kpi("tickets.open")),
    hidden(kpi("tickets.active")),
    hidden(kpi("tickets.closed")),
    hidden(kpi("tickets.closure_rate")),
    hidden(kpi("tickets.unassigned")),
    hidden(kpi("sla.running")),
    hidden(kpi("sla.breached")),
  ],
});
