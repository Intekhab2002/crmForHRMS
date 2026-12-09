/**
 * Ticket list URL contract.
 *
 * The ticket list's filters live in the URL, so a filtered list can be
 * bookmarked, shared, reached from a dashboard drill-down and restored with
 * the back button. This module is the only place that reads or writes that
 * URL format; the parameter names match the server's ticket list query
 * (`server/src/modules/tickets/ticket.validator.js#ticketListFilterSchema`).
 *
 *   ?statusCode=OPEN&statusCode=IN_PROGRESS&departmentId=<uuid>&context=Open%20Tickets
 *
 * - Arrays are repeated keys; legacy `key[]=` links are read as well.
 * - `context` is a human-readable label of where the view came from; it is
 *   shown to the user and never sent to the API.
 */
import {
  getTicketListFilterCount,
  TICKET_LIST_FILTER_CONFIG,
} from "../../../config/ticketListFilter.config.js";

export const TICKET_LIST_CONTEXT_PARAM = "context";

const MULTI = "multi";
const SINGLE = "single";

/**
 * Filters reachable by link only (dashboard drill-downs, shared URLs); the
 * filter dialog does not edit them, so they are shown as removable chips.
 * `group` keys a chip that clears several params at once.
 */
export const TICKET_DEEP_LINK_FILTERS = Object.freeze([
  { key: "statusCode", label: "Status", kind: MULTI, format: "code" },
  { key: "assignment", label: "Assignment", kind: SINGLE, format: "assignment" },
  { key: "involvedUserId", label: "Created by or assigned to", kind: MULTI, format: "user" },
  { key: "createdByUserId", label: "Created by", kind: MULTI, format: "user" },
  { key: "organizationId", label: "Organization", kind: MULTI, format: "count" },
  { key: "contactId", label: "Contact", kind: MULTI, format: "count" },
  { key: "slaPolicyId", label: "SLA policy", kind: MULTI, format: "count" },
  { key: "priority", label: "Priority", kind: MULTI, format: "code" },
  { key: "createdAfter", label: "Created", kind: SINGLE, format: "timestamp", group: "createdWindow" },
  { key: "createdBefore", label: "Created", kind: SINGLE, format: "timestamp", group: "createdWindow" },
].map(Object.freeze));

function dialogParams(filter) {
  switch (filter.type) {
    case "dateRange":
      return [[filter.fromQueryKey, SINGLE], [filter.toQueryKey, SINGLE]];
    case "numericRange":
      return [[filter.minQueryKey, SINGLE], [filter.maxQueryKey, SINGLE]];
    case "lookup":
    case "staticLookup":
      return [[filter.queryKey, filter.multi ? MULTI : SINGLE]];
    default:
      return [[filter.queryKey, SINGLE]];
  }
}

/** Every filter param the ticket list understands -> single | multi. */
const PARAM_KINDS = new Map([
  ...TICKET_LIST_FILTER_CONFIG.flatMap(dialogParams),
  ...TICKET_DEEP_LINK_FILTERS.map((filter) => [filter.key, filter.kind]),
]);

const isBlank = (value) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/** Keep known params only, with arrays for multi params and strings otherwise. */
export function normalizeTicketListFilters(filters = {}) {
  const normalized = {};

  for (const [key, kind] of PARAM_KINDS) {
    const value = filters?.[key];
    if (isBlank(value)) continue;

    if (kind === MULTI) {
      const values = [...new Set([value].flat().filter((item) => !isBlank(item)).map(String))];
      if (values.length) normalized[key] = values;
    } else {
      normalized[key] = String(Array.isArray(value) ? value[0] : value);
    }
  }

  return normalized;
}

/** Read filters and the context label from a query string or URLSearchParams. */
export function parseTicketListSearch(search) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search);
  const raw = {};

  for (const [key, kind] of PARAM_KINDS) {
    const values = [...params.getAll(key), ...params.getAll(`${key}[]`)];
    if (values.length) raw[key] = kind === MULTI ? values : values[0];
  }

  return {
    filters: normalizeTicketListFilters(raw),
    context: params.get(TICKET_LIST_CONTEXT_PARAM)?.trim() || null,
  };
}

/**
 * Serialize filters (plus optional extra params such as `context`) into a
 * canonical query string without the leading `?`.
 */
export function buildTicketListSearch(filters = {}, extra = {}) {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(normalizeTicketListFilters(filters))) {
    for (const item of [value].flat()) params.append(key, item);
  }
  for (const [key, value] of Object.entries(extra)) {
    if (!isBlank(value)) params.set(key, value);
  }

  return params.toString();
}

/** Stable identity for a filter set (used to reset paging and resync forms). */
export const ticketListFiltersKey = (filters) => buildTicketListSearch(filters);

/** Active filters as the user perceives them (a date range counts once). */
export function countTicketListFilters(filters = {}) {
  const normalized = normalizeTicketListFilters(filters);
  const deepLinkGroups = new Set(
    TICKET_DEEP_LINK_FILTERS.filter((filter) => normalized[filter.key]).map((filter) => filter.group ?? filter.key),
  );

  return getTicketListFilterCount(normalized) + deepLinkGroups.size;
}
