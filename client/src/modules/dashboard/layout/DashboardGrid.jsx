import { useCallback, useMemo } from "react";
import { Box, Typography } from "@mui/material";
import DragIndicatorRoundedIcon from "@mui/icons-material/DragIndicatorRounded";
import ReactGridLayout, { verticalCompactor } from "react-grid-layout";

import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";

import DashboardWidget from "../widgets/DashboardWidget";
import { GRID_GAP, GRID_ROW_HEIGHT, WIDGET_ID_ATTRIBUTE, fromGridLayout, toGridItem } from "./gridMapping";

const DRAG_HANDLE = "dashboard-widget-drag-handle";
const HANDLE_HEIGHT = 26;

/** While customizing: a dashed frame with a drag handle above the widget. */
function EditFrame({ label, children }) {
  return (
    <Box
      sx={{
        boxSizing: "border-box",
        flex: 1,
        height: "100%",
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        outline: "1px dashed",
        outlineColor: "primary.light",
        borderRadius: 3,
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
          height: HANDLE_HEIGHT,
          flexShrink: 0,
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
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", pointerEvents: "none" }}>{children}</Box>
    </Box>
  );
}

/**
 * Grafana-style grid: every widget at its saved position and size. With
 * `editable`, widgets are moved by their handle and resized from a bottom
 * corner, and each change is reported through `onLayoutChange`.
 */
export default function DashboardGrid({ widgets, metricMap, layout, columns, width, editable, onLayoutChange }) {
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
        enabled: editable,
        handle: `.${DRAG_HANDLE}`,
        cancel: "button, a, input, textarea, select",
        bounded: true,
      }}
      resizeConfig={{ enabled: editable, handles: ["se", "sw"] }}
      compactor={verticalCompactor}
      // Only an edit is a layout change worth saving; mounting and width
      // changes re-flow the same saved layout.
      onLayoutChange={editable ? handleLayoutChange : undefined}
      autoSize
      style={{ minHeight: 1 }}
    >
      {widgets.map((widget) => {
        const metric = metricMap.get(widget.id);
        const content = <DashboardWidget metric={metric} />;
        return (
          <Box key={widget.id} {...{ [WIDGET_ID_ATTRIBUTE]: widget.id }} sx={{ display: "flex", minWidth: 0 }}>
            {editable ? <EditFrame label={metric.label ?? widget.id}>{content}</EditFrame> : content}
          </Box>
        );
      })}
    </ReactGridLayout>
  );
}
