import { useCallback, useMemo, useState } from "react";
import { Alert, Button, Paper, Stack } from "@mui/material";

import DashboardToolbar from "../components/DashboardToolbar";
import DashboardFilterBar from "../components/DashboardFilterBar";
import DashboardSkeleton from "../components/DashboardSkeleton";
import DashboardLayoutGrid from "../layout/DashboardLayoutGrid";
import { getDashboardDefinition } from "../config/dashboardRegistry";
import { useDashboard } from "../hooks/useDashboard";
import { useDashboardFilters } from "../hooks/useDashboardFilters";
import { useDashboardLayout } from "../hooks/useDashboardLayout";
import { useMetricDrillDown } from "../hooks/useMetricDrillDown";

const visibleIds = (layout) =>
  (layout?.widgets ?? []).filter((widget) => widget.visible !== false).map((widget) => widget.id);

/**
 * Renders any dashboard type. What a dashboard contains (widgets, sizes,
 * defaults) is configured on the server in `modules/dashboard/dashboards`.
 */
export default function DashboardView({ type }) {
  const definition = getDashboardDefinition(type);
  const { filters, update: updateFilters } = useDashboardFilters();

  // Widgets to compute. null = let the server use the saved layout; set when
  // the user enables a widget whose data has not been loaded yet.
  const [requestedWidgets, setRequestedWidgets] = useState(null);

  const { data, loading, refreshing, error, reload } = useDashboard(type, filters, requestedWidgets);
  const layoutState = useDashboardLayout(type, data?.layout?.layout);
  const { layout, toggleWidgetVisibility, reset } = layoutState;
  const onDrillDown = useMetricDrillDown();

  const metrics = useMemo(() => data?.metrics ?? [], [data]);

  /** Fetch again if the layout now shows widgets we have no data for. */
  const ensureLoaded = useCallback(
    (nextLayout) => {
      if (!nextLayout) return;
      const loaded = new Set(metrics.map((metric) => metric.code));
      const ids = visibleIds(nextLayout);
      if (ids.some((id) => !loaded.has(id))) setRequestedWidgets(ids);
    },
    [metrics],
  );

  const handleToggleWidget = useCallback(
    (widgetId) => ensureLoaded(toggleWidgetVisibility(widgetId)),
    [ensureLoaded, toggleWidgetVisibility],
  );

  const handleReset = useCallback(async () => ensureLoaded(await reset()), [ensureLoaded, reset]);

  const title = `${data?.dashboard?.name ?? definition?.name ?? "Dashboard"} Dashboard`;

  return (
    <Stack spacing={2}>
      <DashboardToolbar
        title={title}
        description={data?.dashboard?.description}
        generatedAt={data?.generatedAt}
        onRefresh={reload}
        refreshing={refreshing}
        layoutState={layoutState}
        onToggleWidget={handleToggleWidget}
        onReset={handleReset}
      />

      <Paper variant="outlined" sx={{ p: 2 }}>
        <DashboardFilterBar filters={filters} onChange={updateFilters} />
      </Paper>

      {error && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={reload}>
              Retry
            </Button>
          }
        >
          Unable to load the {definition?.name?.toLowerCase() ?? ""} dashboard.
        </Alert>
      )}

      {loading || !layout ? (
        error ? null : <DashboardSkeleton />
      ) : (
        <DashboardLayoutGrid
          metrics={metrics}
          layout={layout}
          onLayoutChange={layoutState.setLayout}
          isCustomizing={layoutState.isCustomizing}
          onDrillDown={onDrillDown}
        />
      )}
    </Stack>
  );
}
