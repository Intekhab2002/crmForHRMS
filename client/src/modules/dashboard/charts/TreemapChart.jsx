import { Box } from "@mui/material";
import { ResponsiveContainer, Tooltip, Treemap } from "recharts";

import ChartTooltip from "./ChartTooltip";
import { CATEGORICAL, CHROME } from "./chartColors";
import { formatCount, getChartData, getRowSelection, truncateLabel } from "./chart.utils";

const FILL = CATEGORICAL[0];
const MIN_LABEL_WIDTH = 64;
const MIN_LABEL_HEIGHT = 34;

/**
 * One cell per category. Area carries the value, so every cell shares one
 * hue; a 2px surface gap separates them, and labels are drawn only where
 * they fit (the tooltip and table view carry the rest).
 */
function Cell({ x, y, width, height, depth, name, size, selectable }) {
  if (depth !== 1 || width <= 0 || height <= 0) return null;
  const showLabel = width >= MIN_LABEL_WIDTH && height >= MIN_LABEL_HEIGHT;
  const maxChars = Math.max(4, Math.floor((width - 16) / 6.5));

  return (
    <g style={{ cursor: selectable ? "pointer" : "default" }}>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={4}
        fill={FILL}
        stroke={CHROME.surface}
        strokeWidth={2}
        className="treemap-cell"
      />
      {showLabel && (
        <>
          <text x={x + 8} y={y + 18} fill="#ffffff" fontSize={12} fontWeight={600}>
            {truncateLabel(name, maxChars)}
          </text>
          <text x={x + 8} y={y + 32} fill="#ffffff" fillOpacity={0.85} fontSize={11}>
            {formatCount(Math.round(size))}
          </text>
        </>
      )}
    </g>
  );
}

export default function TreemapChart({ metric, onSelectRow }) {
  const selection = getRowSelection(metric, onSelectRow);

  const data = getChartData(metric)
    .map((item) => ({
      name: item.label ?? item.key ?? "Unknown",
      size: Number(item.value ?? 0),
      row: item,
      selectable: Boolean(selection?.isSelectable(item)),
    }))
    .filter((item) => item.size > 0)
    .slice(0, 20);

  return (
    <Box
      sx={{
        width: "100%",
        height: 300,
        "& .treemap-cell": { transition: "fill-opacity 120ms ease" },
        "& .treemap-cell:hover": { fillOpacity: 0.85 },
      }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <Treemap
          data={data}
          dataKey="size"
          nameKey="name"
          content={<Cell />}
          isAnimationActive={false}
          onClick={selection ? (node) => selection.select(node?.row) : undefined}
        >
          <Tooltip
            content={(props) => (
              <ChartTooltip
                {...props}
                labelFormatter={() => ""}
                hint={props.payload?.[0]?.payload?.selectable ? "Click to view tickets" : null}
              />
            )}
          />
        </Treemap>
      </ResponsiveContainer>
    </Box>
  );
}
