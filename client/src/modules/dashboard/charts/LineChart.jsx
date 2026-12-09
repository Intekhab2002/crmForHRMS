import { useId, useMemo } from "react";
import { Box } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import {
  Area,
  AreaChart,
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
import { chartDateFormatter, formatCount, getChartData, getSeries, getXAxisKey } from "./chart.utils";
import { formatValue } from "../utils/metricFormat";

/** Points are marked only when few enough to read individually. */
const MAX_POINTS_WITH_DOTS = 16;

/**
 * Rates zoom to the data (an 88-96% trend must not look flat), on clean
 * 5- or 10-point ticks within 0-100%. Counts start at zero.
 */
function percentAxis(data, series) {
  const values = data.flatMap((row) => series.map((item) => Number(row[item.dataKey]))).filter(Number.isFinite);
  if (!values.length) return { domain: [0, 100] };

  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = max - min > 30 ? 10 : 5;
  const low = Math.max(0, Math.floor((min - 1) / step) * step);
  const high = Math.min(100, Math.ceil((max + 1) / step) * step);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step);

  return { domain: [low, high], ticks };
}

/** Trend lines (2px) over a soft wash; the legend shows/hides each series. */
export default function LineChart({ metric }) {
  const theme = useTheme();
  const gradientId = useId().replace(/:/g, "");
  const data = getChartData(metric);
  const xAxisKey = getXAxisKey(metric, data, ["period", "date", "label"]);
  const series = useMemo(
    () => getSeries(metric, data, xAxisKey).map((item, index) => ({ ...item, color: seriesColor(item, index) })),
    [metric, data, xAxisKey],
  );
  const seriesByKey = useMemo(() => new Map(series.map((item) => [item.dataKey, item])), [series]);
  const { hidden, toggle } = useHiddenSeries();
  const formatDate = chartDateFormatter(xAxisKey);
  const unit = series[0]?.unit;
  const showDots = data.length <= MAX_POINTS_WITH_DOTS;
  const yAxis = unit === "percent" ? percentAxis(data, series) : { domain: [0, "auto"] };
  const axisTick = { fill: theme.palette.text.secondary, fontSize: 11 };

  if (!series.length) return null;

  return (
    <Box sx={{ width: "100%", minWidth: 0 }}>
      <Box sx={{ width: "100%", height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <defs>
              {series.map((item) => (
                <linearGradient key={item.dataKey} id={`${gradientId}-${item.dataKey}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={item.color} stopOpacity={0.16} />
                  <stop offset="100%" stopColor={item.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>

            <CartesianGrid stroke={CHROME.grid} vertical={false} />
            <XAxis
              dataKey={xAxisKey}
              tickFormatter={formatDate}
              tick={axisTick}
              axisLine={{ stroke: CHROME.axis }}
              tickLine={false}
              tickMargin={8}
              minTickGap={24}
            />
            <YAxis
              allowDecimals={unit === "percent"}
              domain={yAxis.domain}
              ticks={yAxis.ticks}
              tickFormatter={unit === "percent" ? (value) => formatValue(value, unit) : formatCount}
              width={unit === "percent" ? 52 : 44}
              tick={axisTick}
              axisLine={false}
              tickLine={false}
              tickMargin={6}
            />
            <Tooltip
              cursor={{ stroke: CHROME.axis, strokeWidth: 1 }}
              content={(props) => (
                <ChartTooltip {...props} labelFormatter={formatDate} seriesByKey={seriesByKey} />
              )}
            />

            {series.map((item) => (
              <Area
                key={item.dataKey}
                type="monotone"
                dataKey={item.dataKey}
                name={item.name || item.dataKey}
                hide={hidden.has(item.dataKey)}
                stroke={item.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill={`url(#${gradientId}-${item.dataKey})`}
                dot={showDots ? { r: 3, strokeWidth: 2, stroke: CHROME.surface, fill: item.color } : false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: CHROME.surface, fill: item.color }}
                connectNulls
                isAnimationActive={data.length < 120}
                animationDuration={450}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </Box>

      <ChartLegend
        shape="line"
        hidden={hidden}
        onToggle={toggle}
        items={series.map((item) => ({ key: item.dataKey, label: item.name || item.dataKey, color: item.color }))}
      />
    </Box>
  );
}
