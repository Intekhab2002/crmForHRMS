import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, full, half, hidden, kpi } from "./dashboardKit.js";

export default defineDashboard({
  code: DASHBOARD_TYPE.MANAGEMENT,
  name: "Management",
  description: "Eagle view of tickets, agents and SLA outcomes.",
  widgets: [
    // Service health
    kpi("M001"),
    kpi("M002"),
    kpi("M004"),
    kpi("M043"),

    // Backlog & risk
    kpi("tickets.active"),
    kpi("tickets.unassigned"),
    kpi("M042"),
    kpi("M038"),

    // People
    full("tickets.agent_workload", { h: 6 }),

    // Ticket and SLA state
    half("tickets.status"),
    half("tickets.sla_status"),

    // Demand vs delivery, SLA outcomes over time
    full("tickets.flow"),
    full("M003"),

    // Backlog and severity
    half("M023"),
    half("tickets.severity"),

    // Departments and demand sources
    half("M033"),
    half("M029"),

    full("M017", { h: 6 }),

    // Available in "Manage widgets"
    hidden(kpi("tickets.total")),
    hidden(kpi("tickets.open")),
    hidden(kpi("tickets.closed")),
    hidden(kpi("tickets.closure_rate")),
    hidden(kpi("sla.running")),
    hidden(kpi("sla.breached")),
    hidden(kpi("M006")),
    hidden(kpi("M007")),
    hidden(kpi("M010")),
    hidden(kpi("M011")),
    hidden(kpi("M012")),
    hidden(kpi("M024")),
    hidden(kpi("M025")),
    hidden(kpi("M040")),
    hidden(kpi("M041")),
    hidden(half("M008")),
    hidden(half("M014")),
    hidden(half("M015")),
  ],
});
