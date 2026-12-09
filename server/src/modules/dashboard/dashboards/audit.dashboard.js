import { DASHBOARD_TYPE } from "../dashboard.constants.js";
import { defineDashboard, half, kpi } from "./dashboardKit.js";

export default defineDashboard({
  code: DASHBOARD_TYPE.AUDIT,
  name: "Audit",
  description: "Historical SLA compliance and breaches.",
  widgets: [
    kpi("sla.compliance"),
    half("sla.breach_distribution"),
  ],
});
