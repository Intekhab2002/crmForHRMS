import { useEffect } from "react";

import slaApi from "../services/sla.api";
import { computeLiveSla } from "../utils/slaLiveClock";
import { useAsyncResource } from "./useAsyncResource";

const REFRESH_INTERVAL_MS = 60_000;
// Small delay after a predicted transition so the server has crossed it.
const TRANSITION_GRACE_MS = 1_000;
const MIN_SCHEDULED_DELAY_MS = 1_000;

async function fetchTicketSla(ticketId) {
  const sla = await slaApi.getTicketSla(ticketId);
  return { sla, receivedAt: Date.now() };
}

/**
 * Loads a ticket's SLA snapshot and keeps it fresh:
 *
 * - every minute and on window focus while the page is visible;
 * - immediately when `refreshKey` changes (e.g. the ticket's updatedAt after
 *   a severity/status edit);
 * - exactly when the server state changes: the business window opens or
 *   closes, or the target is crossed.
 *
 * The last loaded SLA stays available while refreshing and if a refresh
 * fails. `receivedAt` is the browser time the snapshot arrived, used by the
 * live clock instead of the server timestamp (clock-skew safe).
 */
export function useTicketSla(ticketId, { refreshKey = null } = {}) {
  const { data, loading, error, reload } = useAsyncResource(
    () => fetchTicketSla(ticketId),
    ticketId ?? null,
    { enabled: Boolean(ticketId), refreshKey },
  );

  const sla = data?.sla ?? null;
  const receivedAt = data?.receivedAt ?? null;

  useEffect(() => {
    if (!ticketId) {
      return undefined;
    }

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") {
        reload();
      }
    };

    const timer = window.setInterval(refreshIfVisible, REFRESH_INTERVAL_MS);
    window.addEventListener("focus", refreshIfVisible);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshIfVisible);
    };
  }, [ticketId, reload]);

  const nextRefreshAt =
    sla && receivedAt != null
      ? computeLiveSla(sla, { receivedAt, now: receivedAt }).nextRefreshAt
      : null;

  useEffect(() => {
    if (nextRefreshAt == null) {
      return undefined;
    }

    const delay = Math.max(
      MIN_SCHEDULED_DELAY_MS,
      nextRefreshAt - Date.now() + TRANSITION_GRACE_MS,
    );

    // Browsers cap timeouts at ~24.8 days; the minute poll covers longer gaps.
    if (delay > 2_000_000_000) {
      return undefined;
    }

    const timer = window.setTimeout(reload, delay);

    return () => window.clearTimeout(timer);
  }, [nextRefreshAt, reload]);

  return {
    sla,
    receivedAt,
    loading,
    error,
    reload,
  };
}

export default useTicketSla;
