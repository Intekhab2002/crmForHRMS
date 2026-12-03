/**
 * CRM for HRMS
 *
 * Client permission vocabulary.
 *
 * IMPORTANT:
 * These are permission CODES, not role names.
 *
 * Role names are dynamic and must never be used
 * for client-side authorization decisions.
 */

export const PERMISSIONS = Object.freeze({
  DASHBOARD_READ: "dashboard:read",
  DASHBOARD_NAVIGATION: "dashboard:navigation",
  DASHBOARD_OPERATIONAL_READ: "dashboard_operational:read",
  DASHBOARD_MANAGEMENT_READ: "dashboard_management:read",
  DASHBOARD_PROFESSIONAL_READ: "dashboard_professional:read",
  DASHBOARD_EXECUTIVE_READ: "dashboard_executive:read",
  DASHBOARD_AUDIT_READ: "dashboard_audit:read",

  USER_READ: "user:read",
  USER_NAVIGATION: "user:navigation",
  USER_CREATE: "user:create",

  USER_UPDATE: "user:update",

  USER_DELETE: "user:delete",

  ROLE_READ: "role:read",
  ROLE_NAVIGATION: "role:navigation",
  ROLE_CREATE: "role:create",

  ROLE_UPDATE: "role:update",

  ROLE_DELETE: "role:delete",

  TICKET_READ: "ticket:read",
  TICKET_NAVIGATION: "ticket:navigation",
  TICKET_CREATE: "ticket:create",

  TICKET_UPDATE: "ticket:update",

  TICKET_DELETE: "ticket:delete",

  CONTACT_READ: "contact:read",
  CONTACT_NAVIGATION: "contact:navigation",
  CONTACT_CREATE: "contact:create",
  CONTACT_UPDATE: "contact:update",
  CONTACT_DELETE: "contact:delete",
  CONTACT_RESTORE: "contact:restore",

  TICKET_ATTACHMENT: "ticket:attachment",

  OPTION_READ: "option:read",
  OPTION_NAVIGATION: "option:navigation",
  OPTION_CREATE: "option:create",

  OPTION_UPDATE: "option:update",

  OPTION_DELETE: "option:delete",

  SLA_READ: "sla:read",
  SLA_NAVIGATION: "sla:navigation",
  SLA_CREATE: "sla:create",
  SLA_UPDATE: "sla:update",
  SLA_DELETE: "sla:delete",
  SLA_ACTIVATE: "sla:activate",
  SLA_CALENDAR_READ: "sla:calendar_read",
  SLA_CALENDAR_CREATE: "sla:calendar_create",
  SLA_CALENDAR_UPDATE: "sla:calendar_update",
  SLA_CALENDAR_DELETE: "sla:calendar_delete",
  SLA_HOLIDAY_READ: "sla:holiday_read",
  SLA_HOLIDAY_CREATE: "sla:holiday_create",
  SLA_HOLIDAY_UPDATE: "sla:holiday_update",
  SLA_HOLIDAY_DELETE: "sla:holiday_delete",
  SLA_RECALCULATE: "sla:recalculate",
  REPORTS_READ: "reports:read",
  REPORTS_NAVIGATION: "reports:navigation",
  REPORTS_GENERATE: "reports:generate",
  REPORTS_DOWNLOAD: "reports:download",
  REPORTS_DELETE: "reports:delete",
});

export default PERMISSIONS;

const PERMISSION_RESOURCE_CONFIG = Object.freeze({
  user: Object.freeze({
    label: "Users",
  }),

  role: Object.freeze({
    label: "Roles",
  }),

  permission: Object.freeze({
    label: "Permissions",
  }),

  ticket: Object.freeze({
    label: "Tickets",
  }),

  contact: Object.freeze({
    label: "Contacts",
  }),

  dashboard: Object.freeze({
    label: "Dashboard",
  }),

  sla: Object.freeze({
    label: "SLA",
  }),

  report: Object.freeze({
    label: "Reports",
  }),

  reports: Object.freeze({
    label: "Reports",
  }),

  option: Object.freeze({
    label: "Ticket Options",
  }),

  organization: Object.freeze({
    label: "Organizations",
  }),
});

export { PERMISSION_RESOURCE_CONFIG };
