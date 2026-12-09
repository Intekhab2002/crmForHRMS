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

import ChartTooltip from "./ChartTooltip";
import { CHROME, seriesColor } from "./chartColors";
import { formatCount, getChartData } from "./chart.utils";

/** Distribution over ordered bins: one series, touching columns 2px apart. */
export default function HistogramChart({ metric }) {
  const theme = useTheme();
  const configured = metric?.metadata?.chart?.series?.[0];
  const series = useMemo(() => configured ?? { dataKey: "value", name: "Count" }, [configured]);
  const color = seriesColor(series, 0);
  const seriesByKey = useMemo(() => new Map([["value", series]]), [series]);
  const axisTick = { fill: theme.palette.text.secondary, fontSize: 11 };

  const data = getChartData(metric).map((item) => ({
    ...item,
    label: item.label ?? item.key ?? "",
    value: Number(item.value ?? item.count ?? 0),
  }));

  return (
    <Box sx={{ width: "100%", height: 270 }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsBarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barCategoryGap={2}>
          <CartesianGrid stroke={CHROME.grid} vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={{ stroke: CHROME.axis }} tickLine={false} tickMargin={8} />
          <YAxis
            allowDecimals={false}
            tickFormatter={formatCount}
            width={42}
            tick={axisTick}
            axisLine={false}
            tickLine={false}
            tickMargin={6}
          />
          <Tooltip cursor={{ fill: CHROME.cursor }} content={(props) => <ChartTooltip {...props} seriesByKey={seriesByKey} />} />
          <Bar dataKey="value" name={series.name || "Count"} fill={color} radius={[4, 4, 0, 0]} activeBar={{ fillOpacity: 0.82 }} />
        </RechartsBarChart>
      </ResponsiveContainer>
    </Box>
  );
}
