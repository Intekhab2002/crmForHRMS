import { Card, CardContent, Stack } from "@mui/material";

import MetricHeader from "./MetricHeader";
import { STATUS } from "../charts/chartColors";
import { EmptyMetricState, MetricErrorState } from "./WidgetStates";

/**
 * Card shell for chart and table widgets: header (title, info, view
 * toggle), then the error / empty state or the content.
 */
export default function MetricPanel({
  metric,
  viewMode,
  onViewChange,
  onOpenTickets,
  accent = STATUS.neutral.mark,
  children,
}) {
  const error = metric.metadata?.error;
  const hasData = Array.isArray(metric.data) && metric.data.length > 0;

  return (
    <Card
      variant="outlined"
      sx={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        overflow: "hidden",
        borderRadius: 3,
        boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
        borderTop: 3,
        borderTopColor: accent,
      }}
    >
      <CardContent sx={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, p: 2, "&:last-child": { pb: 2 } }}>
        <Stack spacing={1.5} sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          <MetricHeader
            metric={metric}
            viewMode={viewMode}
            onViewChange={onViewChange}
            onOpenTickets={onOpenTickets}
          />
          {error ? <MetricErrorState message={error.message} /> : hasData ? children : <EmptyMetricState />}
        </Stack>
      </CardContent>
    </Card>
  );
}
