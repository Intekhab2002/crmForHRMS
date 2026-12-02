import { SLA_STATUS, SLA_STATUS_LABELS } from "../config/sla.config";

export function getSlaStatusLabel(status) {
  return SLA_STATUS_LABELS[status] ?? "Unknown";
}

export function getSlaStatusSeverity(status) {
  switch (status) {
    case SLA_STATUS.BREACHED:
      return "error";
    case SLA_STATUS.PAUSED:
      return "warning";
    case SLA_STATUS.COMPLETED:
      return "success";
    case SLA_STATUS.STOPPED:
      return "default";
    case SLA_STATUS.RUNNING:
      return "info";
    case SLA_STATUS.NOT_TRACKED:
    default:
      return "default";
  }
}
