import { Box } from "@mui/material";
import { lazy, Suspense, useState } from "react";

import MetricCard from "./MetricCard";
import { WidgetLoading } from "./WidgetStates";
import { VIEW_MODE } from "../config/metricModel";
import { canDrillIntoMetric } from "../utils/drillDown";

const ChartCard = lazy(() => import("./ChartCard"));
const DataTableCard = lazy(() => import("./DataTableCard"));

/**
 * Picks the card for the metric's current view (KPI, graph or table) and
 * wires drill-down: `onDrillDown(metric)` opens the metric's tickets,
 * `onDrillDown(metric, row)` the tickets behind one chart bucket / table row.
 * Drill-down is off while the layout is being customized.
 */
export default function DashboardWidget({ metric, onDrillDown, isCustomizing = false }) {
  const [selectedView, setSelectedView] = useState(metric.defaultView);
  const view = metric.viewModes.includes(selectedView) ? selectedView : metric.defaultView;

  const drill = isCustomizing ? null : onDrillDown;
  const openTickets = drill && canDrillIntoMetric(metric) ? () => drill(metric) : undefined;
  const selectRow = drill && metric.drillDown?.bucket ? (row) => drill(metric, row) : undefined;

  if (view === VIEW_MODE.KPI) {
    return <MetricCard metric={metric} onClick={openTickets} />;
  }

  const Card = view === VIEW_MODE.TABLE ? DataTableCard : ChartCard;

  return (
    <Box sx={{ width: "100%", minWidth: 0, display: "flex", flexDirection: "column", flex: 1, "& > *": { flex: 1, minWidth: 0 } }}>
      <Suspense fallback={<WidgetLoading label="Loading dashboard widget" />}>
        <Card
          metric={metric}
          viewMode={view}
          onViewChange={setSelectedView}
          onOpenTickets={openTickets}
          onSelectRow={selectRow}
        />
      </Suspense>
    </Box>
  );
}
