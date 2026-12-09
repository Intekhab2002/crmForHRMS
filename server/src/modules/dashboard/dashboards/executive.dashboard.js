import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, full, half, kpi } from "./dashboardKit.js";

export default defineDashboard({
  code: DASHBOARD_TYPE.EXECUTIVE,
  name: "Executive",
  description: "Headline ticket volume and SLA outcomes.",
  widgets: [
    kpi("tickets.total"),
    kpi("tickets.open"),
    kpi("tickets.closed"),
    kpi("sla.compliance"),
    kpi("sla.running"),
    kpi("sla.breached"),
    half("tickets.status_distribution"),
    half("sla.breach_distribution"),
    full("tickets.created_closed_trend"),
  ],
});
