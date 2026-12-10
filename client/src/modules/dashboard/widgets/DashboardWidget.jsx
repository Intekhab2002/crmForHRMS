import { Box } from "@mui/material";
import { lazy, Suspense, useRef, useState } from "react";

import MetricCard from "./MetricCard";
import { WidgetLoading } from "./WidgetStates";
import { VIEW_MODE } from "../config/metricModel";
import { useWidgetActions } from "../hooks/useWidgetActions";
import { WIDGET_ROOT_ATTRIBUTE } from "../layout/gridMapping";

const ChartCard = lazy(() => import("./ChartCard"));
const DataTableCard = lazy(() => import("./DataTableCard"));

/**
 * One dashboard widget: the card for the metric's current view (KPI, graph
 * or table), filling the space it is given (a grid cell or the maximized
 * dialog), with its actions (drill-down, maximize, downloads) from the
 * dashboard's WidgetActionsContext.
 */
export default function DashboardWidget({ metric, maximized = false }) {
  const rootRef = useRef(null);
  const [selectedView, setSelectedView] = useState(metric.defaultView);
  const view = metric.viewModes.includes(selectedView) ? selectedView : metric.defaultView;
  const actions = useWidgetActions(metric, { getNode: () => rootRef.current, maximized });

  const Card = view === VIEW_MODE.TABLE ? DataTableCard : ChartCard;

  return (
    <Box
      ref={rootRef}
      {...{ [WIDGET_ROOT_ATTRIBUTE]: metric.code }}
      sx={{ width: "100%", height: "100%", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}
    >
      {view === VIEW_MODE.KPI ? (
        <MetricCard metric={metric} actions={actions} />
      ) : (
        <Suspense fallback={<WidgetLoading label="Loading dashboard widget" />}>
          <Card metric={metric} viewMode={view} onViewChange={setSelectedView} actions={actions} />
        </Suspense>
      )}
    </Box>
  );
}
