import { useCallback, useEffect, useMemo, useState } from "react";

import dashboardApi from "../services/dashboardApi";
import { normalizeMetric } from "../config/metricModel";

const EMPTY_FILTERS = Object.freeze({});

/**
 * Load a dashboard: metrics, and the user's layout (from the same response).
 *
 * - Changing the dashboard or the filters shows the loading state.
 * - `reload()` and a new `widgetIds` set refresh in place (old data stays on
 *   screen while `refreshing` is true).
 *
 * @param {string} dashboardType
 * @param {object} filters
 * @param {string[]|null} widgetIds Widgets to compute; null = the visible
 *   widgets of the saved layout (decided by the server).
 */
export function useDashboard(dashboardType, filters = EMPTY_FILTERS, widgetIds = null) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [state, setState] = useState({ requestKey: null, dataKey: null, data: null, error: null });

  const filtersKey = JSON.stringify(filters ?? {});
  const widgetsKey = widgetIds ? widgetIds.join(",") : "";

  const dataKey = JSON.stringify([dashboardType, filtersKey]);
  const requestKey = JSON.stringify([dashboardType, filtersKey, widgetsKey, refreshKey]);

  const params = useMemo(
    () => ({
      ...JSON.parse(filtersKey),
      ...(widgetsKey ? { widgets: widgetsKey.split(",") } : {}),
    }),
    [filtersKey, widgetsKey],
  );

  useEffect(() => {
    if (!dashboardType) return undefined;
    let active = true;

    dashboardApi
      .getDashboard(dashboardType, params)
      .then((result) => {
        if (!active) return;
        setState({
          requestKey,
          dataKey,
          data: { ...result, metrics: (result.metrics ?? []).map(normalizeMetric) },
          error: null,
        });
      })
      .catch((error) => {
        if (!active) return;
        setState((current) => ({
          requestKey,
          dataKey,
          data: current.dataKey === dataKey ? current.data : null,
          error,
        }));
      });

    return () => {
      active = false;
    };
  }, [dashboardType, params, requestKey, dataKey]);

  const reload = useCallback(() => setRefreshKey((key) => key + 1), []);

  const hasData = state.dataKey === dataKey && state.data !== null;
  const settled = state.requestKey === requestKey;

  return {
    data: hasData ? state.data : null,
    loading: Boolean(dashboardType) && !hasData && !settled,
    refreshing: Boolean(dashboardType) && hasData && !settled,
    error: settled ? state.error : null,
    reload,
  };
}

export default useDashboard;
