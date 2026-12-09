import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, full, half, hidden, kpi } from "./dashboardKit.js";

export default defineDashboard({
  code: DASHBOARD_TYPE.OPERATIONAL,
  name: "Operational",
  description: "Your own workload and the current state of tickets and SLAs.",
  widgets: [
    // My work
    kpi("tickets.my_created"),
    kpi("tickets.my_assigned"),
    kpi("tickets.my_open"),
    kpi("tickets.my_in_progress"),
    kpi("tickets.my_waiting"),
    kpi("tickets.my_closed"),

    // Ticket & SLA status
    half("tickets.status_distribution"),
    half("sla.status_distribution"),
    half("tickets.severity_distribution"),
    full("tickets.created_closed_trend"),

    // Available in "Manage widgets"
    hidden(kpi("tickets.total")),
    hidden(kpi("tickets.open")),
    hidden(kpi("tickets.in_progress")),
    hidden(kpi("tickets.waiting")),
    hidden(kpi("tickets.closed")),
    hidden(kpi("tickets.unassigned")),
    hidden(kpi("sla.running")),
    hidden(kpi("sla.breached")),
    hidden(kpi("sla.compliance")),
    hidden(full("tickets.my_tickets", { h: 6 })),
  ],
});
