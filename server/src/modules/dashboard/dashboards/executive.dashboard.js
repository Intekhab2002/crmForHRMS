import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, full, half, hidden, kpi } from "./dashboardKit.js";

export default defineDashboard({
  code: DASHBOARD_TYPE.EXECUTIVE,
  name: "Executive",
  description: "Headline service health: demand, delivery, SLA outcomes and risk.",
  widgets: [
    // Outcomes
    kpi("M001"),
    kpi("M002"),
    kpi("tickets.total"),
    kpi("tickets.closure_rate"),

    // Pressure & risk
    kpi("tickets.active"),
    kpi("M038"),
    kpi("M042"),
    kpi("M006"),

    // Trends
    full("tickets.flow"),
    half("M003"),
    half("tickets.severity"),

    // Where the work is
    half("M033"),
    half("M029"),

    // Available in "Manage widgets"
    hidden(kpi("M004")),
    hidden(kpi("M043")),
    hidden(kpi("M041")),
    hidden(half("tickets.status")),
    hidden(half("tickets.sla_status")),
    hidden(full("tickets.agent_workload", { h: 6 })),
  ],
});
