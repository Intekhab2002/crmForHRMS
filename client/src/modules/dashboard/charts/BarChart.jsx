import { useMemo } from "react";
import { Box } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import {
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import ChartLegend from "./ChartLegend";
import { useHiddenSeries } from "../hooks/useHiddenSeries";
import ChartTooltip from "./ChartTooltip";
import { CHROME, seriesColor } from "./chartColors";
import {
  formatCount,
  getChartData,
  getRowSelection,
  getSeries,
  getXAxisKey,
  truncateLabel,
} from "./chart.utils";

const HORIZONTAL_THRESHOLD = 10;
const ROW_HEIGHT = 30;
const MIN_CHART_HEIGHT = 240;
const MAX_CHART_HEIGHT = 460;
const MAX_BAR = 24;
const RADIUS = 4;

/**
 * Bars and columns. One series is one color (bar length already encodes the
 * value); several series get a toggle legend. Many categories switch to
 * horizontal bars so their labels stay readable.
 */
export default function BarChart({ metric, onSelectRow }) {
  const theme = useTheme();
  const data = getChartData(metric);
  const selection = getRowSelection(metric, onSelectRow);
  const { hidden, toggle } = useHiddenSeries();

  const chartConfig = metric?.metadata?.chart ?? {};
  const xAxisKey = getXAxisKey(metric, data);
  const series = useMemo(
    () => getSeries(metric, data, xAxisKey).map((item, index) => ({ ...item, color: seriesColor(item, index) })),
    [metric, data, xAxisKey],
  );
  const seriesByKey = useMemo(() => new Map(series.map((item) => [item.dataKey, item])), [series]);

  const horizontal =
    chartConfig.orientation === "horizontal" ||
    (chartConfig.orientation !== "vertical" && data.length >= HORIZONTAL_THRESHOLD);

  const chartHeight = horizontal
    ? Math.min(MAX_CHART_HEIGHT, Math.max(MIN_CHART_HEIGHT, data.length * ROW_HEIGHT + 40))
    : 270;

  const axisTick = { fill: theme.palette.text.secondary, fontSize: 11 };
  const hint = (props) =>
    selection?.isSelectable(props.payload?.[0]?.payload) ? "Click to view tickets" : null;

  return (
    <Box
      sx={{
        width: "100%",
        minWidth: 0,
        flex: "0 0 auto",
        "& .recharts-wrapper:focus, & .recharts-surface:focus": { outline: "none" },
      }}
    >
      <Box sx={{ width: "100%", height: chartHeight }}>
        <ResponsiveContainer width="100%" height="100%">
          <RechartsBarChart
            data={data}
            layout={horizontal ? "vertical" : "horizontal"}
            margin={{ top: 8, right: 16, bottom: 0, left: horizontal ? 4 : 0 }}
            barCategoryGap={horizontal ? "28%" : "26%"}
            barGap={2}
          >
            <CartesianGrid stroke={CHROME.grid} vertical={horizontal} horizontal={!horizontal} />

            {horizontal ? (
              <>
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tickFormatter={formatCount}
                  tick={axisTick}
                  axisLine={false}
                  tickLine={false}
                  tickMargin={6}
                />
                <YAxis
                  type="category"
                  dataKey={xAxisKey}
                  width={130}
                  tickFormatter={(value) => truncateLabel(value, 20)}
                  tick={axisTick}
                  axisLine={{ stroke: CHROME.axis }}
                  tickLine={false}
                  tickMargin={8}
                />
              </>
            ) : (
              <>
                <XAxis
                  dataKey={xAxisKey}
                  interval={0}
                  tickFormatter={(value) => truncateLabel(value, 16)}
                  tick={axisTick}
                  axisLine={{ stroke: CHROME.axis }}
                  tickLine={false}
                  tickMargin={8}
                />
                <YAxis
                  allowDecimals={false}
                  tickFormatter={formatCount}
                  width={42}
                  tick={axisTick}
                  axisLine={false}
                  tickLine={false}
                  tickMargin={6}
                />
              </>
            )}

            <Tooltip
              cursor={{ fill: CHROME.cursor }}
              content={(props) => <ChartTooltip {...props} seriesByKey={seriesByKey} hint={hint(props)} />}
            />

            {series.map((item) => (
              <Bar
                key={item.dataKey}
                dataKey={item.dataKey}
                name={item.name || item.dataKey}
                hide={hidden.has(item.dataKey)}
                fill={item.color}
                radius={horizontal ? [0, RADIUS, RADIUS, 0] : [RADIUS, RADIUS, 0, 0]}
                maxBarSize={MAX_BAR}
                activeBar={{ fillOpacity: 0.82 }}
                cursor={selection ? "pointer" : "default"}
                isAnimationActive={data.length < 30}
                animationDuration={450}
                onClick={selection ? (entry) => selection.select(entry?.payload) : undefined}
              />
            ))}
          </RechartsBarChart>
        </ResponsiveContainer>
      </Box>

      <ChartLegend
        hidden={hidden}
        onToggle={toggle}
        items={series.map((item) => ({ key: item.dataKey, label: item.name || item.dataKey, color: item.color }))}
      />
    </Box>
  );
}
