import { Alert } from "@mui/material";
import { lazy, Suspense } from "react";

import { WidgetLoading } from "../widgets/WidgetStates";

/** visualization -> chart component. Register new chart types here. */
const CHART_COMPONENTS = Object.freeze({
  donut: lazy(() => import("./DonutChart")),
  bar: lazy(() => import("./BarChart")),
  line: lazy(() => import("./LineChart")),
  combo: lazy(() => import("./ComboChart")),
  histogram: lazy(() => import("./HistogramChart")),
  treemap: lazy(() => import("./TreemapChart")),
});

/** `onSelectRow(row, seriesKey?)` is called when a drillable bucket (or one series of it) is clicked. */
export default function DashboardChart({ metric, onSelectRow }) {
  const Chart = CHART_COMPONENTS[metric?.visualization];

  if (!Chart) {
    return (
      <Alert severity="warning" variant="outlined">
        Visualization “{metric?.visualization || "unknown"}” is not supported.
      </Alert>
    );
  }

  return (
    <Suspense fallback={<WidgetLoading height={280} label="Loading chart" />}>
      <Chart metric={metric} onSelectRow={onSelectRow} />
    </Suspense>
  );
}
