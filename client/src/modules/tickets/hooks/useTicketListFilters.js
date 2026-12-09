import { useCallback, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router";

import {
  buildTicketListSearch,
  parseTicketListSearch,
  ticketListFiltersKey,
} from "../utils/ticketListQuery";
import { loadTicketListFilters, saveTicketListFilters } from "../utils/ticketListViewState";

/**
 * Ticket list filters with the URL as the single source of truth.
 *
 * - Filters are read from the URL, so links, drill-downs, reloads and the
 *   back/forward buttons all show the same list.
 * - Changing filters pushes a history entry (back undoes a filter change).
 * - The last filters are mirrored to session storage, and restored when the
 *   list is opened without any (e.g. from the navigation menu).
 * - `context` is the label of a drill-down; it is dropped as soon as the user
 *   changes the filters, because the view no longer matches it.
 */
export function useTicketListFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { filters, context } = useMemo(() => parseTicketListSearch(searchParams), [searchParams]);
  const filtersKey = ticketListFiltersKey(filters);
  const hasFilters = filtersKey !== "";

  // On first render without filters, restore the saved view; afterwards
  // mirror every filter change to session storage.
  const pendingRestoreRef = useRef(null);
  useEffect(() => {
    if (pendingRestoreRef.current === null) {
      pendingRestoreRef.current = hasFilters ? "" : buildTicketListSearch(loadTicketListFilters());
      if (pendingRestoreRef.current) {
        setSearchParams(pendingRestoreRef.current, { replace: true });
        return;
      }
    }
    if (pendingRestoreRef.current && pendingRestoreRef.current !== filtersKey) return;

    pendingRestoreRef.current = "";
    saveTicketListFilters(filters);
  }, [filters, filtersKey, hasFilters, setSearchParams]);

  const setFilters = useCallback(
    (nextFilters) => {
      setSearchParams(buildTicketListSearch(nextFilters));
    },
    [setSearchParams],
  );

  const removeFilters = useCallback(
    (keys) => {
      const next = { ...filters };
      for (const key of keys) delete next[key];
      setFilters(next);
    },
    [filters, setFilters],
  );

  return { filters, filtersKey, context, setFilters, removeFilters };
}
