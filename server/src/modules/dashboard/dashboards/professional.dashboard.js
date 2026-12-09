import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, half, hidden, kpi } from "./dashboardKit.js";

export default defineDashboard({
  code: DASHBOARD_TYPE.PROFESSIONAL,
  name: "Professional",
  description: "Ticket distribution across every ticket dimension.",
  widgets: [
    half("P001"),
    half("P002"),
    half("P003"),
    half("P004"),
    half("P005"),
    half("P006"),
    half("P007"),
    half("P008"),
    half("P009"),
    half("P010"),
    half("P011"),
    half("P012"),

    // Available in "Manage widgets"
    hidden(kpi("sla.running")),
    hidden(kpi("sla.breached")),
    hidden(kpi("sla.compliance")),
    hidden(half("sla.status_distribution")),
    hidden(half("sla.breach_distribution")),
  ],
});
