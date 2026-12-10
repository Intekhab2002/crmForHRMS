import { Box } from "@mui/material";
import { ResponsiveContainer } from "recharts";

/**
 * Sizing shell shared by every chart: the plot fills the height its card
 * gives it (grid cell or maximized dialog), never shrinking below
 * `minHeight`, with the legend underneath. `overlay` is drawn over the plot
 * (e.g. a donut's centre total).
 */
export default function ChartFrame({ children, legend = null, overlay = null, minHeight = 160, sx }) {
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        width: "100%",
        minWidth: 0,
        minHeight: 0,
        "& .recharts-wrapper:focus, & .recharts-surface:focus, & .recharts-sector:focus": { outline: "none" },
        ...sx,
      }}
    >
      <Box sx={{ position: "relative", flex: 1, minHeight }}>
        <Box sx={{ position: "absolute", inset: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        </Box>
        {overlay}
      </Box>
      {legend}
    </Box>
  );
}
