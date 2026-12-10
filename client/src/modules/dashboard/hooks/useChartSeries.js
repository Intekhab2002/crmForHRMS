import { useMemo } from "react";

import { seriesColor } from "../charts/chartColors";
import { getSeries } from "../charts/chart.utils";

/**
 * The series a chart plots, each with its color, plus a lookup by data key
 * (for tooltips). Shared by every cartesian chart.
 */
export function useChartSeries(metric, data, xAxisKey) {
  const series = useMemo(
    () => getSeries(metric, data, xAxisKey).map((item, index) => ({ ...item, color: seriesColor(item, index) })),
    [metric, data, xAxisKey],
  );
  const seriesByKey = useMemo(() => new Map(series.map((item) => [item.dataKey, item])), [series]);
  return { series, seriesByKey };
}
