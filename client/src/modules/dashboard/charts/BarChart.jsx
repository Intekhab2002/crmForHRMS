import { Bar, BarChart as RechartsBarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { useTheme } from "@mui/material/styles";

import ChartFrame from "./ChartFrame";
import ChartLegend from "./ChartLegend";
import ChartTooltip from "./ChartTooltip";
import { axisTick, categoryAxis, referenceLines, singleLineTick, valueAxis } from "./chartAxes";
import { CHROME } from "./chartColors";
import { formatCount, getChartData, getRowSelection, getXAxisKey } from "./chart.utils";
import { useChartSeries } from "../hooks/useChartSeries";
import { useHiddenSeries } from "../hooks/useHiddenSeries";

/**
 * When bars turn horizontal on their own (no `chart.orientation`): at
 * `categories` or more, or at `longLabelCategories` or more when any label
 * is longer than `longLabel` characters, since such labels would collide
 * along a bottom axis.
 */
const HORIZONTAL_WHEN = Object.freeze({ categories: 10, longLabelCategories: 6, longLabel: 12 });
const MAX_BAR = 28;
const RADIUS = 4;

function prefersHorizontal(data, xAxisKey) {
  if (data.length >= HORIZONTAL_WHEN.categories) return true;
  if (data.length < HORIZONTAL_WHEN.longLabelCategories) return false;
  return data.some((row) => String(row[xAxisKey] ?? "").length > HORIZONTAL_WHEN.longLabel);
}

/** Rounded outer end only: on the last visible segment of a stack, on every bar otherwise. */
function radiusFor({ horizontal, rounded }) {
  if (!rounded) return 0;
  return horizontal ? [0, RADIUS, RADIUS, 0] : [RADIUS, RADIUS, 0, 0];
}

/**
 * Bars and columns. Several series are grouped side by side, or stacked
 * when the metric says so (`chart.stacked`); a toggle legend shows/hides
 * each series. Many categories switch to horizontal bars so labels stay
 * readable. Clicking a bar (or one segment of it) drills into its tickets.
 */
export default function BarChart({ metric, onSelectRow }) {
  const theme = useTheme();
  const data = getChartData(metric);
  const selection = getRowSelection(metric, onSelectRow);
  const { hidden, toggle } = useHiddenSeries();

  const config = metric?.metadata?.chart ?? {};
  const xAxisKey = getXAxisKey(metric, data);
  const { series, seriesByKey } = useChartSeries(metric, data, xAxisKey);
  const stacked = Boolean(config.stacked);
  const visibleKeys = series.filter((item) => !hidden.has(item.dataKey)).map((item) => item.dataKey);
  const topOfStack = visibleKeys.at(-1);

  const horizontal =
    config.orientation === "horizontal" ||
    (config.orientation !== "vertical" && prefersHorizontal(data, xAxisKey));
  const lines = config.referenceLines ?? [];
  const unit = series[0]?.unit ?? "count";

  const hint = ({ payload }) => {
    const row = payload?.[0]?.payload;
    return selection?.isSelectable(row) || payload?.some((item) => selection?.isSelectable(row, item.dataKey))
      ? "Click a bar to view its tickets"
      : null;
  };

  return (
    <ChartFrame
      minHeight={horizontal ? Math.min(360, 40 + data.length * 18) : 180}
      legend={
        <ChartLegend
          hidden={hidden}
          onToggle={toggle}
          items={series.map((item) => ({ key: item.dataKey, label: item.name || item.dataKey, color: item.color }))}
        />
      }
    >
      <RechartsBarChart
        data={data}
        layout={horizontal ? "vertical" : "horizontal"}
        margin={{ top: 8, right: 16, bottom: 0, left: horizontal ? 4 : 0 }}
        barCategoryGap={horizontal ? "24%" : "22%"}
        barGap={2}
      >
        <CartesianGrid stroke={CHROME.grid} vertical={horizontal} horizontal={!horizontal} />

        {horizontal ? (
          <>
            <XAxis
              type="number"
              allowDecimals={false}
              tickFormatter={formatCount}
              tick={axisTick(theme)}
              axisLine={false}
              tickLine={false}
              tickMargin={6}
            />
            <YAxis
              type="category"
              yAxisId="left"
              dataKey={xAxisKey}
              width={130}
              interval={0}
              tick={singleLineTick(theme, 20)}
              axisLine={{ stroke: CHROME.axis }}
              tickLine={false}
              tickMargin={8}
            />
          </>
        ) : (
          [categoryAxis({ theme, dataKey: xAxisKey }), valueAxis({ theme, unit })]
        )}

        <Tooltip
          cursor={{ fill: CHROME.cursor }}
          content={(props) => <ChartTooltip {...props} seriesByKey={seriesByKey} hint={hint(props)} showTotal={stacked} />}
        />

        {!horizontal && referenceLines(lines, { unit })}

        {series.map((item) => (
          <Bar
            key={item.dataKey}
            yAxisId="left"
            dataKey={item.dataKey}
            name={item.name || item.dataKey}
            stackId={stacked ? "stack" : undefined}
            hide={hidden.has(item.dataKey)}
            fill={item.color}
            stroke={stacked ? CHROME.surface : undefined}
            strokeWidth={stacked ? 1 : 0}
            radius={radiusFor({ horizontal, rounded: !stacked || item.dataKey === topOfStack })}
            maxBarSize={MAX_BAR}
            activeBar={{ fillOpacity: 0.82 }}
            cursor={selection ? "pointer" : "default"}
            isAnimationActive={data.length < 30}
            animationDuration={450}
            onClick={selection ? (entry) => selection.select(entry?.payload, item.dataKey) : undefined}
          />
        ))}
      </RechartsBarChart>
    </ChartFrame>
  );
}
