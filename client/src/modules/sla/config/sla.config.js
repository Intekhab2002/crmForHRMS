export const SLA_PERMISSIONS = Object.freeze({
  read: "sla:read",
  create: "sla:create",
  update: "sla:update",
  delete: "sla:delete",
  activate: "sla:activate",
  calendarRead: "sla:calendar_read",
  calendarCreate: "sla:calendar_create",
  calendarUpdate: "sla:calendar_update",
  calendarDelete: "sla:calendar_delete",
  holidayRead: "sla:holiday_read",
  holidayCreate: "sla:holiday_create",
  holidayUpdate: "sla:holiday_update",
  holidayDelete: "sla:holiday_delete",
  recalculate: "sla:recalculate",
});

export const SLA_ROUTES = Object.freeze({
  root: "/sla",
  policies: "/sla/policies",
  policyCreate: "/sla/policies/new",
  policyDetail: (id) => `/sla/policies/${encodeURIComponent(id)}`,
  calendars: "/sla/calendars",
  calendarCreate: "/sla/calendars/new",
  calendarDetail: (id) => `/sla/calendars/${encodeURIComponent(id)}`,
});

export const SLA_FIELDS = Object.freeze([
  {
    key: "dependency_category",
    label: "Dependency Category",
    endpoint: "/ticket-dependency-categories?isActive=true&limit=100",
  },
  {
    key: "severity",
    label: "Severity",
    endpoint: "/ticket-severities?isActive=true&limit=100",
  },
  {
    key: "status",
    label: "Status",
    endpoint: "/ticket-statuses?isActive=true&limit=100",
  },
]);

export const SLA_STATUS = Object.freeze({
  NOT_TRACKED: "NOT_TRACKED",
  RUNNING: "RUNNING",
  PAUSED: "PAUSED",
  BREACHED: "BREACHED",
  COMPLETED: "COMPLETED",
  STOPPED: "STOPPED",
});

/** Labels for the segment end reasons recorded by the SLA engine. */
export const SLA_END_REASON_LABELS = Object.freeze({
  RESOLVED: "Ticket resolved",
  TICKET_CLOSED: "Ticket closed",
  TICKET_REOPENED: "Ticket reopened",
  TRIGGER_LOST: "SLA trigger no longer matches",
  TRIGGER_CHANGED: "SLA trigger no longer matches",
  SEVERITY_CHANGED: "Duration value changed",
  DURATION_RULE_CHANGED: "Resolution target changed",
  NO_VALID_RULE: "No matching SLA duration rule",
  RULE_REMOVED: "SLA rule removed",
  POLICY_CHANGED: "SLA policy changed",
  STOPPED: "SLA stopped",
  SLA_BREACHED: "Resolution target exceeded",
});

export const SLA_STATUS_LABELS = Object.freeze({
  NOT_TRACKED: "Not tracked",
  RUNNING: "Running",
  PAUSED: "Paused",
  BREACHED: "Breached",
  COMPLETED: "Completed",
  STOPPED: "Stopped",
});
