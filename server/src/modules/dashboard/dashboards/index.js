/**
 * Dashboard definitions, keyed by dashboard type. Add a dashboard by adding
 * its type to DASHBOARD_TYPE (dashboard.constants.js) and a definition file
 * here.
 */
import { DASHBOARD_TYPES } from "../dashboard.constants.js";
import operational from "./operational.dashboard.js";
import management from "./management.dashboard.js";
import professional from "./professional.dashboard.js";
import executive from "./executive.dashboard.js";
import audit from "./audit.dashboard.js";

export const DASHBOARDS = Object.freeze(
  Object.fromEntries([operational, management, professional, executive, audit].map((d) => [d.code, d])),
);

for (const type of DASHBOARD_TYPES) {
  if (!DASHBOARDS[type]) throw new Error(`Dashboard type '${type}' has no definition.`);
}

export const getDashboardDefinition = (type) => DASHBOARDS[type] ?? null;

export default DASHBOARDS;
