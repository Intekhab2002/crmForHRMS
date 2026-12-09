import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, full, half, hidden, kpi } from "./dashboardKit.js";

export default defineDashboard({
  code: DASHBOARD_TYPE.MANAGEMENT,
  name: "Management",
  description: "Service performance, backlog health, demand and risk.",
  widgets: [
    // Headline SLA performance
    kpi("M001"),
    kpi("M002"),
    kpi("M004"),
    kpi("M006"),
    kpi("M007"),
    kpi("M009"),
    kpi("M011"),
    kpi("M043"),

    // SLA trends and breakdowns
    half("M003"),
    half("M005"),
    half("M014"),
    half("M008"),
    full("M017", { h: 6, minH: 5 }),

    // Backlog health
    half("M023"),
    kpi("M024"),
    kpi("M025"),

    // Demand
    half("M029"),
    half("M030"),
    half("M032"),
    half("M033"),
    half("M037"),

    // Capacity & risk
    kpi("M038"),
    kpi("M040"),
    kpi("M041"),
    kpi("M042"),

    // Available in "Manage widgets"
    hidden(kpi("M012")),
    hidden(kpi("tickets.total")),
    hidden(kpi("tickets.open")),
    hidden(kpi("tickets.in_progress")),
    hidden(kpi("tickets.waiting")),
    hidden(kpi("tickets.closed")),
    hidden(kpi("tickets.unassigned")),
    hidden(kpi("sla.running")),
    hidden(kpi("sla.breached")),
    hidden(half("tickets.status_distribution")),
    hidden(half("sla.status_distribution")),
    hidden(half("tickets.severity_distribution")),
    hidden(full("tickets.created_closed_trend")),
  ],
});
