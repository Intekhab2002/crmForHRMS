import { useCallback } from "react";
import { useNavigate } from "react-router";

import { buildDrillDownUrl, resolveDrillDownTarget } from "../utils/drillDown";

/**
 * Returns `drillDown(metric, row?, seriesKey?)`: opens the ticket list behind
 * a KPI, one chart bucket / table row, or one series segment of a bucket.
 */
export function useMetricDrillDown() {
  const navigate = useNavigate();

  return useCallback(
    (metric, row = null, seriesKey = null) => {
      const url = buildDrillDownUrl(resolveDrillDownTarget(metric, row, seriesKey));
      if (url) navigate(url);
    },
    [navigate],
  );
}
