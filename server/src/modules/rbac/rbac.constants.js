/**
 * ============================================================================
 * CRM for HRMS
 * RBAC Constants
 * ============================================================================
 *
 * Purpose:
 *     Centralized authorization identifiers.
 *
 * IMPORTANT:
 *     Only developer and superadmin are fixed semantic role identities.
 *
 *     All other roles are dynamic application roles.
 *
 *     Role display names MUST NEVER be used for authorization.
 * ============================================================================
 */

/**
 * ============================================================================
 * Fixed System Identities
 * ============================================================================
 */

export const RBAC_ROLES = Object.freeze({
  DEVELOPER: "developer",
  SUPERADMIN: "superadmin",
});

/**
 * ============================================================================
 * Permission Resources
 * ============================================================================
 */

export const RBAC_RESOURCES = Object.freeze({
  USER: "user",
  ROLE: "role",
  PERMISSION: "permission",
  ORGANIZATION: "organization",
  DEPARTMENT: "department",
  TICKET: "ticket",
  SLA: "sla",
  DASHBOARD: "dashboard",
  OPTION: "option",
  REPORTS: "reports",
  CONTACT: "contact",
});

/**
 * ============================================================================
 * Permission Actions
 * ============================================================================
 */

export const RBAC_ACTIONS = Object.freeze({
  READ: "read",
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  ASSIGN: "assign",
  RESOLVE: "resolve",
  CLOSE: "close",
  COMMENT: "comment",
  ATTACHMENT: "attachment",
  EXPORT: "export",
  RESTORE: "restore",
  ENABLE: "enable",
  DISABLE: "disable",
  GENERATE: "generate",
  DOWNLOAD: "download",
  AUDIT: "audit",
});

/**
 * ============================================================================
 * Permission Codes
 * ============================================================================
 */

export const RBAC_PERMISSIONS = Object.freeze({
  USER_READ: "user:read",
  USER_CREATE: "user:create",
  USER_UPDATE: "user:update",
  USER_DELETE: "user:delete",

  ROLE_READ: "role:read",
  ROLE_CREATE: "role:create",
  ROLE_UPDATE: "role:update",
  ROLE_DELETE: "role:delete",

  PERMISSION_READ: "permission:read",
  PERMISSION_CREATE: "permission:create",
  PERMISSION_UPDATE: "permission:update",
  PERMISSION_DELETE: "permission:delete",

  ORGANIZATION_READ: "organization:read",
  ORGANIZATION_CREATE: "organization:create",
  ORGANIZATION_UPDATE: "organization:update",
  ORGANIZATION_DELETE: "organization:delete",

  TICKET_READ: "ticket:read",
  TICKET_CREATE: "ticket:create",
  TICKET_UPDATE: "ticket:update",
  TICKET_ASSIGN: "ticket:assign",
  TICKET_COMMENT: "ticket:comment",
  TICKET_RESOLVE: "ticket:resolve",
  TICKET_CLOSE: "ticket:close",
  TICKET_ATTACHMENT: "ticket:attachment",
  TICKET_EXPORT: "ticket:export",

  CONTACT_READ: "contact:read",
  CONTACT_NAVIGATION: "contact:navigation",
  CONTACT_CREATE: "contact:create",
  CONTACT_UPDATE: "contact:update",
  CONTACT_DELETE: "contact:delete",
  CONTACT_RESTORE: "contact:restore",

  SLA_READ: "sla:read",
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

  DASHBOARD_READ: "dashboard:read",

  DASHBOARD_OPERATIONAL_READ: "dashboard_operational:read",

  DASHBOARD_MANAGEMENT_READ: "dashboard_management:read",

  DASHBOARD_PROFESSIONAL_READ: "dashboard_professional:read",

  DASHBOARD_EXECUTIVE_READ: "dashboard_executive:read",

  DASHBOARD_AUDIT_READ: "dashboard_audit:read",

  //options
  OPTION_READ: "option:read",
  OPTION_CREATE: "option:create",
  OPTION_UPDATE: "option:update",
  OPTION_DELETE: "option:delete",

  REPORTS_READ: "reports:read",
  REPORTS_GENERATE: "reports:generate",
  REPORTS_DOWNLOAD: "reports:download",
  REPORTS_DELETE: "reports:delete",
});

/**
 * ============================================================================
 * Authorization Error Codes
 * ============================================================================
 */

export const RBAC_ERROR_CODES = Object.freeze({
  PERMISSION_REQUIRED: "RBAC_PERMISSION_REQUIRED",
  ROLE_REQUIRED: "RBAC_ROLE_REQUIRED",
  ACCESS_DENIED: "RBAC_ACCESS_DENIED",
  USER_NOT_FOUND: "RBAC_USER_NOT_FOUND",

  DEVELOPER_PROTECTED: "RBAC_NOT_FOUND",
  SUPERADMIN_PROTECTED: "RBAC_SUPERADMIN_PROTECTED",
  SYSTEM_ROLE_PROTECTED: "RBAC_SYSTEM_ROLE_PROTECTED",

  AUTHORITY_VIOLATION: "RBAC_AUTHORITY_VIOLATION",
  SELF_ROLE_MODIFICATION: "RBAC_SELF_ROLE_MODIFICATION",
  SELF_ROLE_ASSIGNMENT: "RBAC_SELF_ROLE_ASSIGNMENT",
  SYSTEM_ROLE_ASSIGNMENT: "RBAC_SYSTEM_ROLE_ASSIGNMENT",
  PERMISSION_MANAGEMENT_REQUIRED: "RBAC_PERMISSION_MANAGEMENT_REQUIRED",

  ROLE_MANAGEMENT_REQUIRED: "RBAC_ROLE_MANAGEMENT_REQUIRED",

  USER_MANAGEMENT_REQUIRED: "RBAC_USER_MANAGEMENT_REQUIRED",
});

/**
 * ============================================================================
 * Authorization Success Codes
 * ============================================================================
 */

export const RBAC_SUCCESS_CODES = Object.freeze({
  AUTHORIZATION_GRANTED: "RBAC_AUTHORIZATION_GRANTED",
});

const rbacConstants = Object.freeze({
  RBAC_ROLES,
  RBAC_RESOURCES,
  RBAC_ACTIONS,
  RBAC_PERMISSIONS,
  RBAC_ERROR_CODES,
  RBAC_SUCCESS_CODES,
});

export default rbacConstants;
