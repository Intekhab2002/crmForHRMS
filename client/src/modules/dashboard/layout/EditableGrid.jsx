import { useCallback, useMemo } from "react";
import { Box, Typography } from "@mui/material";
import DragIndicatorRoundedIcon from "@mui/icons-material/DragIndicatorRounded";
import ReactGridLayout, { verticalCompactor } from "react-grid-layout";

import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";

import DashboardWidget from "../widgets/DashboardWidget";
import { GRID_GAP, GRID_ROW_HEIGHT, fromGridLayout, toGridItem } from "./gridMapping";

const DRAG_HANDLE = "dashboard-widget-drag-handle";

function WidgetFrame({ widget, metric, onDrillDown }) {
  const label = metric.label ?? widget.id;

  return (
    <Box
      sx={{
        boxSizing: "border-box",
        height: "100%",
        minWidth: 0,
        outline: "1px dashed",
        outlineColor: "divider",
        borderRadius: 2,
        bgcolor: "action.hover",
        p: 0.75,
      }}
    >
      <Box
        className={DRAG_HANDLE}
        aria-label={`Drag to move ${label}`}
        title="Drag to move this card"
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.5,
          height: 26,
          mb: 0.5,
          px: 0.5,
          color: "text.secondary",
          cursor: "grab",
          userSelect: "none",
          touchAction: "none",
          "&:active": { cursor: "grabbing" },
        }}
      >
        <DragIndicatorRoundedIcon fontSize="small" />
        <Typography variant="caption" fontWeight={700} noWrap>
          {label}
        </Typography>
      </Box>

      <Box sx={{ height: "calc(100% - 30px)", minHeight: 0, overflow: "auto" }}>
        <DashboardWidget metric={metric} onDrillDown={onDrillDown} isCustomizing />
      </Box>
    </Box>
  );
}

/** Drag-and-resize grid used while customizing (≥ 2 columns). */
export default function EditableGrid({ widgets, metricMap, layout, columns, width, onLayoutChange, onDrillDown }) {
  const gridItems = useMemo(
    () => widgets.map((widget) => toGridItem(widget, metricMap.get(widget.id), columns)),
    [widgets, metricMap, columns],
  );

  const handleLayoutChange = useCallback(
    (next) => onLayoutChange?.(fromGridLayout(next, layout, columns)),
    [onLayoutChange, layout, columns],
  );

  return (
    <ReactGridLayout
      width={width}
      layout={gridItems}
      gridConfig={{ cols: columns, rowHeight: GRID_ROW_HEIGHT, margin: [GRID_GAP, GRID_GAP], padding: [0, 0] }}
      dragConfig={{
        enabled: true,
        handle: `.${DRAG_HANDLE}`,
        cancel: "button, a, input, textarea, select",
        bounded: true,
      }}
      resizeConfig={{ enabled: true, handles: ["se", "sw"] }}
      compactor={verticalCompactor}
      onLayoutChange={handleLayoutChange}
      autoSize
      style={{ minHeight: 1 }}
    >
      {widgets.map((widget) => (
        <Box key={widget.id}>
          <WidgetFrame widget={widget} metric={metricMap.get(widget.id)} onDrillDown={onDrillDown} />
        </Box>
      ))}
    </ReactGridLayout>
  );
}
