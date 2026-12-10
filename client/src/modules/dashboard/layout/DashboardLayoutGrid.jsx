import { useMemo } from "react";
import { Alert, Box, Paper, Typography } from "@mui/material";
import { useContainerWidth } from "react-grid-layout";

import DashboardGrid from "./DashboardGrid";
import { columnsForWidth } from "./gridMapping";

/**
 * Lays out the visible widgets that have data at their saved positions.
 * Moving and resizing are enabled while customizing on screens wide enough
 * for more than one column.
 */
export default function DashboardLayoutGrid({ metrics = [], layout, onLayoutChange, isCustomizing = false }) {
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1200 });
  const columns = columnsForWidth(width);

  const metricMap = useMemo(() => new Map(metrics.map((metric) => [metric.code, metric])), [metrics]);

  const widgets = useMemo(
    () => (layout?.widgets ?? []).filter((widget) => widget.visible !== false && metricMap.has(widget.id)),
    [layout?.widgets, metricMap],
  );

  if (!widgets.length) {
    return (
      <Paper variant="outlined" sx={{ p: 4, textAlign: "center" }}>
        <Typography color="text.secondary">No widgets are shown on this dashboard.</Typography>
        <Typography variant="body2" color="text.secondary">
          Select “Customize”, then “Manage widgets” to add some.
        </Typography>
      </Paper>
    );
  }

  return (
    <Box ref={containerRef} sx={{ width: "100%", minWidth: 0 }}>
      {isCustomizing && columns === 1 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Cards are stacked on narrow screens. Moving and resizing are available on wider screens.
        </Alert>
      )}

      {mounted && (
        <DashboardGrid
          widgets={widgets}
          metricMap={metricMap}
          layout={layout}
          columns={columns}
          width={width}
          editable={isCustomizing && columns > 1}
          onLayoutChange={onLayoutChange}
        />
      )}
    </Box>
  );
}
