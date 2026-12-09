import constants from "./dashboard.constants.js";
import dashboards from "./dashboards/index.js";
import metricRegistry from "./metrics/metricRegistry.js";
import layoutService from "./layout/layout.service.js";
import service from "./dashboard.service.js";
import controller from "./dashboard.controller.js";
import routes from "./dashboard.routes.js";

export default Object.freeze({
  constants,
  dashboards,
  metricRegistry,
  layoutService,
  service,
  controller,
  routes,
});
