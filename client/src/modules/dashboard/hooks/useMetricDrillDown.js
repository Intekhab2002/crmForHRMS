import { useCallback } from "react";
import { useNavigate } from "react-router";

import { buildDrillDownUrl, resolveDrillDownTarget } from "../utils/drillDown";

/**
 * Returns `drillDown(metric, row?)`: opens the ticket list behind a KPI, or
 * behind one chart bucket / table row when `row` is given.
 */
export function useMetricDrillDown() {
  const navigate = useNavigate();

  return useCallback(
    (metric, row = null) => {
      const url = buildDrillDownUrl(resolveDrillDownTarget(metric, row));
      if (url) navigate(url);
    },
    [navigate],
  );
}
