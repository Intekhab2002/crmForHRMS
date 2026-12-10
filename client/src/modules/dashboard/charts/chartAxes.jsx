/**
 * Axis and reference-line presets shared by the cartesian charts, so every
 * chart draws ticks, grid and targets the same way.
 *
 * Recharts reads its children's props directly, so these are plain
 * functions returning elements (called as `{valueAxis(...)}`), not
 * components.
 */
import { ReferenceLine, XAxis, YAxis } from "recharts";

import { CHROME, TONE } from "./chartColors";
import { formatCount, truncateLabel } from "./chart.utils";
import { formatValue } from "../utils/metricFormat";

export const axisTick = (theme) => ({ fill: theme.palette.text.secondary, fontSize: 11 });

/**
 * A category tick on one line, cut to `maxLength` with the full text as a
 * tooltip. Recharts' default tick wraps to the axis width, so long names
 * would stack into their neighbours.
 */
export function singleLineTick(theme, maxLength) {
  const { fill, fontSize } = axisTick(theme);
  // Recharts calls a function `tick` with the tick's props and draws what it returns.
  return ({ x, y, payload, textAnchor }) => (
    <text x={x} y={y} dy="0.355em" textAnchor={textAnchor} fill={fill} fontSize={fontSize}>
      <title>{payload.value}</title>
      {truncateLabel(payload.value, maxLength)}
    </text>
  );
}

/** Category / time axis along the bottom. */
export function categoryAxis({ theme, dataKey, tickFormatter, dense = false }) {
  return (
    <XAxis
      key="category-axis"
      dataKey={dataKey}
      interval={dense ? "preserveStartEnd" : 0}
      minTickGap={dense ? 24 : 4}
      tickFormatter={tickFormatter ?? ((value) => truncateLabel(value, 16))}
      tick={axisTick(theme)}
      axisLine={{ stroke: CHROME.axis }}
      tickLine={false}
      tickMargin={8}
    />
  );
}

/** Value axis for a unit; `domain`/`ticks` override the default zero-based scale. */
export function valueAxis({ theme, unit = "count", id = "left", orientation = "left", domain, ticks, hide = false }) {
  const percent = unit === "percent";
  return (
    <YAxis
      key={`value-axis-${id}`}
      yAxisId={id}
      orientation={orientation}
      hide={hide}
      allowDecimals={percent}
      domain={domain ?? [0, "auto"]}
      ticks={ticks}
      tickFormatter={percent ? (value) => formatValue(value, unit) : formatCount}
      width={percent ? 52 : 44}
      tick={axisTick(theme)}
      axisLine={false}
      tickLine={false}
      tickMargin={6}
    />
  );
}

/** Dashed target/threshold lines declared on the server (`metadata.chart.referenceLines`). */
export function referenceLines(lines = [], { axisFor = () => "left", unit } = {}) {
  return lines.map((line) => (
    <ReferenceLine
      key={`reference-${line.axis ?? "left"}-${line.value}`}
      yAxisId={axisFor(line)}
      y={line.value}
      stroke={TONE[line.tone] ?? TONE.neutral}
      strokeDasharray="5 4"
      strokeWidth={1.5}
      ifOverflow="extendDomain"
      label={{
        value: line.label ?? formatValue(line.value, unit),
        position: "insideTopRight",
        fill: TONE[line.tone] ?? TONE.neutral,
        fontSize: 11,
        fontWeight: 600,
      }}
    />
  ));
}
