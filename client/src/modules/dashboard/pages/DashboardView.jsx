import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, Paper, Snackbar, Stack } from "@mui/material";

import DashboardToolbar from "../components/DashboardToolbar";
import DashboardFilterBar from "../components/DashboardFilterBar";
import DashboardSkeleton from "../components/DashboardSkeleton";
import DashboardLayoutGrid from "../layout/DashboardLayoutGrid";
import MaximizedWidgetDialog from "../widgets/MaximizedWidgetDialog";
import { WidgetActionsContext } from "../context/WidgetActionsContext";
import { getDashboardDefinition } from "../config/dashboardRegistry";
import { useDashboard } from "../hooks/useDashboard";
import { useDashboardExport } from "../hooks/useDashboardExport";
import { useDashboardFilters } from "../hooks/useDashboardFilters";
import { useDashboardLayout } from "../hooks/useDashboardLayout";
import { useMetricDrillDown } from "../hooks/useMetricDrillDown";

/** Visible widget ids in reading order (top to bottom, left to right). */
const visibleIds = (layout) =>
  (layout?.widgets ?? [])
    .filter((widget) => widget.visible !== false)
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
    .map((widget) => widget.id);

/**
 * Renders any dashboard type. What a dashboard contains (widgets, sizes,
 * defaults) is configured on the server in `modules/dashboard/dashboards`.
 */
export default function DashboardView({ type }) {
  const definition = getDashboardDefinition(type);
  const { filters, update: updateFilters } = useDashboardFilters();
  const gridRef = useRef(null);

  // Widgets to compute. null = let the server use the saved layout; set when
  // the user enables a widget whose data has not been loaded yet.
  const [requestedWidgets, setRequestedWidgets] = useState(null);
  const [maximizedCode, setMaximizedCode] = useState(null);

  const { data, loading, refreshing, error, reload } = useDashboard(type, filters, requestedWidgets);
  const layoutState = useDashboardLayout(type, data?.layout?.layout);
  const { layout, toggleWidgetVisibility, reset, isCustomizing } = layoutState;
  const drillDown = useMetricDrillDown();

  const metrics = useMemo(() => data?.metrics ?? [], [data]);
  const name = data?.dashboard?.name ?? definition?.name ?? "Dashboard";
  const shownWidgetIds = useMemo(() => visibleIds(layout), [layout]);

  const exportState = useDashboardExport({
    type,
    name,
    filters,
    generatedAt: data?.generatedAt,
    gridRef,
    visibleWidgetIds: shownWidgetIds,
  });

  const { exportMetricPdf, exportMetricExcel } = exportState;
  const widgetActions = useMemo(
    () => ({
      isCustomizing,
      drillDown,
      maximize: setMaximizedCode,
      exportPdf: exportMetricPdf,
      exportExcel: exportMetricExcel,
    }),
    [isCustomizing, drillDown, setMaximizedCode, exportMetricPdf, exportMetricExcel],
  );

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

  const maximizedMetric = metrics.find((metric) => metric.code === maximizedCode) ?? null;

  return (
    <WidgetActionsContext.Provider value={widgetActions}>
      <Stack spacing={2}>
        <DashboardToolbar
          title={`${name} Dashboard`}
          description={data?.dashboard?.description}
          generatedAt={data?.generatedAt}
          onRefresh={reload}
          refreshing={refreshing}
          layoutState={layoutState}
          onToggleWidget={handleToggleWidget}
          onReset={handleReset}
          exportState={exportState}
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
          <Box ref={gridRef}>
            <DashboardLayoutGrid
              metrics={metrics}
              layout={layout}
              onLayoutChange={layoutState.setLayout}
              isCustomizing={isCustomizing}
            />
          </Box>
        )}
      </Stack>

      <MaximizedWidgetDialog metric={maximizedMetric} onClose={() => setMaximizedCode(null)} />

      <Snackbar
        open={Boolean(exportState.status)}
        onClose={(_, reason) => reason !== "clickaway" && exportState.clearStatus()}
        autoHideDuration={exportState.busy ? null : 5000}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      >
        {exportState.status ? (
          <Alert severity={exportState.status.severity} variant="filled" onClose={exportState.busy ? undefined : exportState.clearStatus}>
            {exportState.status.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </WidgetActionsContext.Provider>
  );
}
