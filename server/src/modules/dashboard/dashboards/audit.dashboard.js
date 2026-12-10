import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, full, half, hidden, kpi } from "./dashboardKit.js";

export default defineDashboard({
  code: DASHBOARD_TYPE.AUDIT,
  name: "Audit",
  description: "Complete SLA performance record: compliance, breaches and resolution times.",
  widgets: [
    // Compliance
    kpi("M002"),
    kpi("M004"),
    kpi("M010"),
    kpi("M043"),

    // Time
    kpi("M006"),
    kpi("M007"),
    kpi("M011"),
    kpi("M012"),

    // Trend and breakdowns
    full("M003"),
    half("M015"),
    half("M014"),
    half("M033"),
    half("M008"),
    half("tickets.sla_status", { h: 6 }),
    half("M017", { h: 6 }),

    // Available in "Manage widgets"
    hidden(kpi("M001")),
    hidden(kpi("sla.breached")),
    hidden(kpi("sla.running")),
    hidden(half("tickets.status")),
  ],
});
