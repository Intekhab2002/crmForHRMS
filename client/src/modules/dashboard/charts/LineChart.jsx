import { useId } from "react";
import { Area, AreaChart, CartesianGrid, Tooltip } from "recharts";
import { useTheme } from "@mui/material/styles";

import ChartFrame from "./ChartFrame";
import ChartLegend from "./ChartLegend";
import ChartTooltip from "./ChartTooltip";
import { categoryAxis, referenceLines, valueAxis } from "./chartAxes";
import { CHROME } from "./chartColors";
import { chartDateFormatter, getChartData, getXAxisKey, percentAxis } from "./chart.utils";
import { useChartSeries } from "../hooks/useChartSeries";
import { useHiddenSeries } from "../hooks/useHiddenSeries";

/** Points are marked only when few enough to read individually. */
const MAX_POINTS_WITH_DOTS = 16;

/** Trend lines (2px) over a soft wash; the legend shows/hides each series. */
export default function LineChart({ metric }) {
  const theme = useTheme();
  const gradientId = useId().replace(/:/g, "");
  const data = getChartData(metric);
  const xAxisKey = getXAxisKey(metric, data, ["period", "date", "label"]);
  const { series, seriesByKey } = useChartSeries(metric, data, xAxisKey);
  const { hidden, toggle } = useHiddenSeries();
  const formatDate = chartDateFormatter(metric, xAxisKey);
  const lines = metric?.metadata?.chart?.referenceLines ?? [];
  const unit = series[0]?.unit ?? "count";
  const scale = unit === "percent" ? percentAxis(data, series, lines.map((line) => line.value)) : {};
  const showDots = data.length <= MAX_POINTS_WITH_DOTS;

  if (!series.length) return null;

  return (
    <ChartFrame
      legend={
        <ChartLegend
          shape="line"
          hidden={hidden}
          onToggle={toggle}
          items={series.map((item) => ({ key: item.dataKey, label: item.name || item.dataKey, color: item.color }))}
        />
      }
    >
      <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <defs>
          {series.map((item) => (
            <linearGradient key={item.dataKey} id={`${gradientId}-${item.dataKey}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={item.color} stopOpacity={0.16} />
              <stop offset="100%" stopColor={item.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>

        <CartesianGrid stroke={CHROME.grid} vertical={false} yAxisId="left" />
        {categoryAxis({ theme, dataKey: xAxisKey, tickFormatter: formatDate, dense: true })}
        {valueAxis({ theme, unit, domain: scale.domain, ticks: scale.ticks })}
        <Tooltip
          cursor={{ stroke: CHROME.axis, strokeWidth: 1 }}
          content={(props) => <ChartTooltip {...props} labelFormatter={formatDate} seriesByKey={seriesByKey} />}
        />
        {referenceLines(lines, { unit })}

        {series.map((item) => (
          <Area
            key={item.dataKey}
            yAxisId="left"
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
    </ChartFrame>
  );
}
