import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, full, half, hidden, kpi } from "./dashboardKit.js";

/**
 * Client-facing: ticket volumes and progress by every ticket field. SLA
 * figures are deliberately not offered here.
 */
export default defineDashboard({
  code: DASHBOARD_TYPE.PROFESSIONAL,
  name: "Professional",
  description: "Tickets by every ticket field, with their progress.",
  widgets: [
    kpi("tickets.total"),
    kpi("tickets.active"),
    kpi("tickets.closed"),
    kpi("tickets.closure_rate"),

    full("tickets.flow"),

    half("P007"),
    half("P009"),
    half("P003"),
    half("P004"),
    half("P001"),
    half("P002"),
    half("P005"),
    half("P006"),
    half("P010"),
    half("P011"),

    // Available in "Manage widgets"
    hidden(half("P008")),
    hidden(half("P012")),
  ],
});
