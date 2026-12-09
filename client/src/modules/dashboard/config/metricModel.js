/**
 * Client-side shape of a metric. The server is the source of truth for
 * visualization, view modes, thresholds and documentation; this only fills
 * safe defaults for missing fields.
 */
export const VIEW_MODE = Object.freeze({ KPI: "kpi", GRAPH: "graph", TABLE: "table" });

function defaultViewModes(visualization) {
  if (visualization === "kpi") return [VIEW_MODE.KPI];
  if (visualization === "table") return [VIEW_MODE.TABLE];
  return [VIEW_MODE.GRAPH, VIEW_MODE.TABLE];
}

export function normalizeMetric(metric) {
  const visualization = metric.visualization || "kpi";
  const viewModes = metric.viewModes?.length ? metric.viewModes : defaultViewModes(visualization);

  return {
    ...metric,
    id: metric.code,
    label: metric.label || metric.code,
    visualization,
    viewModes,
    defaultView: viewModes.includes(metric.defaultView) ? metric.defaultView : viewModes[0],
    metadata: metric.metadata || {},
    drillDown: metric.drillDown || null,
  };
}
