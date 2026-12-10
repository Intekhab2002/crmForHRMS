import { Bar, CartesianGrid, ComposedChart, Line, Tooltip } from "recharts";
import { useTheme } from "@mui/material/styles";

import ChartFrame from "./ChartFrame";
import ChartLegend from "./ChartLegend";
import ChartTooltip from "./ChartTooltip";
import { categoryAxis, referenceLines, valueAxis } from "./chartAxes";
import { CHROME } from "./chartColors";
import { TIME_AXIS_KEYS, chartDateFormatter, getChartData, getXAxisKey, percentAxis } from "./chart.utils";
import { useChartSeries } from "../hooks/useChartSeries";
import { useHiddenSeries } from "../hooks/useHiddenSeries";

const MAX_BAR = 32;
const MAX_POINTS_WITH_DOTS = 24;
const axisOf = (item) => (item.axis === "right" ? "right" : "left");

/**
 * Scale for one value axis: rates zoom to their data and target lines;
 * counts start at zero (recharts sizes stacked bars to the stack total).
 */
function axisScale(data, series, lines) {
  const unit = series[0]?.unit ?? "count";
  return unit === "percent" ? { unit, ...percentAxis(data, series, lines.map((line) => line.value)) } : { unit };
}

/**
 * Bars and lines on one category/time axis: e.g. tickets created and closed
 * (bars) with the open backlog (line), or SLA runs met/breached (stacked
 * bars) with compliance % (line) against its target. Series declare their
 * `mark` (bar | line) and `axis` (left | right) on the server.
 */
export default function ComboChart({ metric }) {
  const theme = useTheme();
  const data = getChartData(metric);
  const config = metric?.metadata?.chart ?? {};
  const xAxisKey = getXAxisKey(metric, data, ["period", "date", "label"]);
  const { series, seriesByKey } = useChartSeries(metric, data, xAxisKey);
  const { hidden, toggle } = useHiddenSeries();

  const visible = series.filter((item) => !hidden.has(item.dataKey));
  const lines = config.referenceLines ?? [];
  const isTime = TIME_AXIS_KEYS.includes(xAxisKey);
  const formatX = isTime ? chartDateFormatter(metric, xAxisKey) : undefined;
  const showDots = data.length <= MAX_POINTS_WITH_DOTS;

  const axes = ["left", "right"]
    .map((id) => ({
      id,
      series: series.filter((item) => axisOf(item) === id),
      visible: visible.filter((item) => axisOf(item) === id),
    }))
    .filter((axis) => axis.series.length);

  if (!series.length) return null;

  return (
    <ChartFrame
      minHeight={180}
      legend={
        <ChartLegend
          hidden={hidden}
          onToggle={toggle}
          items={series.map((item) => ({
            key: item.dataKey,
            label: axisOf(item) === "right" && axes.length > 1 ? `${item.name} (right axis)` : item.name,
            color: item.color,
            shape: item.mark === "line" ? "line" : "dot",
          }))}
        />
      }
    >
      <ComposedChart data={data} margin={{ top: 12, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
        <CartesianGrid stroke={CHROME.grid} vertical={false} yAxisId={axes[0].id} />
        {categoryAxis({ theme, dataKey: xAxisKey, tickFormatter: formatX, dense: isTime })}

        {axes.map((axis) => {
          const scale = axisScale(data, axis.visible.length ? axis.visible : axis.series, lines.filter((line) => axisOf(line) === axis.id));
          return valueAxis({ theme, id: axis.id, orientation: axis.id, unit: scale.unit, domain: scale.domain, ticks: scale.ticks, hide: !axis.visible.length });
        })}

        <Tooltip
          cursor={{ fill: CHROME.cursor }}
          content={(props) => <ChartTooltip {...props} labelFormatter={formatX} seriesByKey={seriesByKey} />}
        />

        {referenceLines(lines, { axisFor: axisOf, unit: axes.find((axis) => axis.id === "right")?.series[0]?.unit })}

        {series.map((item) =>
          item.mark === "line" ? (
            <Line
              key={item.dataKey}
              yAxisId={axisOf(item)}
              type="monotone"
              dataKey={item.dataKey}
              name={item.name}
              hide={hidden.has(item.dataKey)}
              stroke={item.color}
              strokeWidth={2.5}
              strokeLinecap="round"
              dot={showDots ? { r: 3, strokeWidth: 2, stroke: CHROME.surface, fill: item.color } : false}
              activeDot={{ r: 5, strokeWidth: 2, stroke: CHROME.surface, fill: item.color }}
              connectNulls
              isAnimationActive={data.length < 120}
              animationDuration={450}
            />
          ) : (
            <Bar
              key={item.dataKey}
              yAxisId={axisOf(item)}
              dataKey={item.dataKey}
              name={item.name}
              stackId={config.stacked ? "stack" : undefined}
              hide={hidden.has(item.dataKey)}
              fill={item.color}
              stroke={config.stacked ? CHROME.surface : undefined}
              strokeWidth={config.stacked ? 1 : 0}
              radius={config.stacked ? 0 : [3, 3, 0, 0]}
              maxBarSize={MAX_BAR}
              activeBar={{ fillOpacity: 0.82 }}
              isAnimationActive={data.length < 60}
              animationDuration={450}
            />
          ),
        )}
      </ComposedChart>
    </ChartFrame>
  );
}
