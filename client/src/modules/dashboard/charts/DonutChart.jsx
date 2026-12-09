import { useMemo } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import ChartLegend from "./ChartLegend";
import { useHiddenSeries } from "../hooks/useHiddenSeries";
import ChartTooltip from "./ChartTooltip";
import { CHROME, colorCategories } from "./chartColors";
import { formatCount, getChartData, getRowSelection } from "./chart.utils";

/**
 * Part-to-whole. Slices keep a stable order and color per category (ticket
 * and SLA states have fixed colors), are separated by a 2px surface gap, and
 * can be hidden from the legend; the centre total follows the visible slices.
 */
export default function DonutChart({ metric, onSelectRow }) {
  const selection = getRowSelection(metric, onSelectRow);
  const { hidden, toggle } = useHiddenSeries();

  const slices = useMemo(
    () =>
      colorCategories(getChartData(metric)).map(({ row, color }) => ({
        ...row,
        id: String(row.key ?? row.label),
        name: row.label ?? row.key ?? "Unknown",
        value: Number(row.value ?? 0),
        fill: color,
      })),
    [metric],
  );

  const visible = slices.filter((slice) => !hidden.has(slice.id));
  const total = visible.reduce((sum, slice) => sum + slice.value, 0);

  return (
    <Box sx={{ width: "100%", minWidth: 0 }}>
      <Box sx={{ position: "relative", width: "100%", height: 230 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={visible}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="88%"
              stroke={CHROME.surface}
              strokeWidth={2}
              cornerRadius={4}
              minAngle={3}
              startAngle={90}
              endAngle={-270}
              isAnimationActive
              animationDuration={450}
              onClick={selection ? (slice) => selection.select(slice?.payload) : undefined}
            >
              {visible.map((slice) => (
                <Cell
                  key={slice.id}
                  fill={slice.fill}
                  cursor={selection?.isSelectable(slice) ? "pointer" : "default"}
                />
              ))}
            </Pie>

            <Tooltip
              content={(props) => (
                <ChartTooltip
                  {...props}
                  labelFormatter={() => ""}
                  hint={selection?.isSelectable(props.payload?.[0]?.payload) ? "Click to view tickets" : null}
                />
              )}
            />
          </PieChart>
        </ResponsiveContainer>

        <Stack
          alignItems="center"
          justifyContent="center"
          sx={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            textAlign: "center",
          }}
        >
          <Typography variant="h5" fontWeight={800} lineHeight={1.1} sx={{ fontVariantNumeric: "tabular-nums" }}>
            {formatCount(total)}
          </Typography>
          <Typography variant="caption" color="text.secondary" lineHeight={1.3}>
            {hidden.size ? "Shown" : "Total"}
          </Typography>
        </Stack>
      </Box>

      <ChartLegend
        hidden={hidden}
        onToggle={toggle}
        items={slices.map((slice) => ({
          key: slice.id,
          label: slice.name,
          color: slice.fill,
          value: formatCount(slice.value),
        }))}
      />
    </Box>
  );
}
