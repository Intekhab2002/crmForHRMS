import { Box } from "@mui/material";

import DashboardWidget from "../widgets/DashboardWidget";
import { spanFor } from "./gridMapping";

/**
 * Read-only grid: widgets flow in saved order with their saved widths, and
 * each row grows to fit its content.
 */
export default function StaticGrid({ widgets, metricMap, columns, onDrillDown }) {
  const ordered = [...widgets].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        gap: 2,
        alignItems: "stretch",
      }}
    >
      {ordered.map((widget) => (
        <Box
          key={widget.id}
          sx={{ gridColumn: `span ${spanFor(widget, columns)}`, minWidth: 0, display: "flex", flexDirection: "column" }}
        >
          <DashboardWidget metric={metricMap.get(widget.id)} onDrillDown={onDrillDown} />
        </Box>
      ))}
    </Box>
  );
}
