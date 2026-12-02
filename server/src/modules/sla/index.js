import constants from "./sla.constants.js";
import repository from "./sla.repository.js";
import service from "./sla.service.js";
import controller from "./sla.controller.js";
import routes from "./sla.routes.js";
import ticketRoutes from "./ticketSla.routes.js";
import engine from "./slaEngine.service.js";
import businessCalendar from "./businessCalendar.service.js";
import businessTime from "./businessTime.service.js";

export default Object.freeze({
  constants,
  repository,
  service,
  controller,
  routes,
  ticketRoutes,
  engine,
  businessCalendar,
  businessTime,
});
