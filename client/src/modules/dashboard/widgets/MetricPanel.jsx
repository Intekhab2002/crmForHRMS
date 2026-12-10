import { Card, CardContent, Stack } from "@mui/material";

import MetricHeader from "./MetricHeader";
import { STATUS } from "../charts/chartColors";
import { EmptyMetricState, MetricErrorState } from "./WidgetStates";

/**
 * Card shell for chart and table widgets: header (title, info, view
 * toggle, actions), then the error / empty state or the content, filling
 * the height of the widget.
 */
export default function MetricPanel({
  metric,
  viewMode,
  onViewChange,
  actions,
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
        flex: 1,
        height: "100%",
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
        borderRadius: 3,
        boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
        borderTop: 3,
        borderTopColor: accent,
      }}
    >
      <CardContent
        sx={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, minHeight: 0, p: 2, "&:last-child": { pb: 1.5 } }}
      >
        <Stack spacing={1} sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          <MetricHeader metric={metric} viewMode={viewMode} onViewChange={onViewChange} actions={actions} />
          {error ? (
            <MetricErrorState message={error.message} />
          ) : hasData ? (
            <Stack sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>{children}</Stack>
          ) : (
            <EmptyMetricState />
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
