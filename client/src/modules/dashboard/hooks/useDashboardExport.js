import { useCallback, useMemo, useState } from "react";

import dashboardApi from "../services/dashboardApi";
import { describePeriod } from "../utils/period";
import { exportDashboardPdf as renderDashboardPdf, exportWidgetPdf as renderWidgetPdf, pdfFileName } from "../utils/pdfExport";
import { downloadBlob } from "../../../utils/fileDownload";

const FILTER_KEYS_EXCLUDED_FROM_COUNT = new Set(["periodStart", "periodEnd"]);

/** "Period: Last 30 days · 2 filters applied · Generated 10/12/2026, 14:05" */
function describeScope(filters, generatedAt) {
  const filterCount = Object.entries(filters).filter(
    ([key, value]) => !FILTER_KEYS_EXCLUDED_FROM_COUNT.has(key) && (Array.isArray(value) ? value.length : value),
  ).length;
  return [
    `Period: ${describePeriod(filters)}`,
    filterCount ? `${filterCount} filter${filterCount > 1 ? "s" : ""} applied` : "No other filters",
    generatedAt ? `Generated ${new Date(generatedAt).toLocaleString()}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Dashboard and per-metric downloads. PDF captures what is on screen;
 * Excel is built by the server from the same metrics, as tables.
 *
 * @param {object} options
 * @param {string} options.type Dashboard type.
 * @param {string} options.name Dashboard display name.
 * @param {object} options.filters Current dashboard filters.
 * @param {string} [options.generatedAt] When the shown data was computed.
 * @param {{ current: HTMLElement|null }} options.gridRef The grid container.
 * @param {string[]} options.visibleWidgetIds Widgets shown, in reading order.
 */
export function useDashboardExport({ type, name, filters, generatedAt, gridRef, visibleWidgetIds }) {
  const [status, setStatus] = useState(null);
  const busy = status?.severity === "info";

  const run = useCallback(async (label, task) => {
    setStatus({ severity: "info", message: `Preparing ${label}…` });
    try {
      await task();
      setStatus({ severity: "success", message: `${label} downloaded.` });
    } catch {
      setStatus({ severity: "error", message: `Could not create the ${label}. Please try again.` });
    }
  }, []);

  const title = `${name} Dashboard`;
  const scope = useMemo(() => describeScope(filters, generatedAt), [filters, generatedAt]);

  const exportMetricPdf = useCallback(
    (metric, node) =>
      run(`${metric.label} PDF`, () =>
        renderWidgetPdf({ node, title: metric.label, subtitle: `${title} · ${scope}`, fileName: pdfFileName(metric.label) }),
      ),
    [run, title, scope],
  );

  const exportMetricExcel = useCallback(
    (metric) =>
      run(`${metric.label} Excel file`, () => saveExcel(dashboardApi.exportMetricExcel(type, metric.code, filters))),
    [run, type, filters],
  );

  const exportDashboardPdf = useCallback(
    () =>
      run("dashboard PDF", () =>
        renderDashboardPdf({ container: gridRef.current, title, subtitle: scope, fileName: pdfFileName(title) }),
      ),
    [run, gridRef, title, scope],
  );

  const exportDashboardExcel = useCallback(
    () => run("dashboard Excel file", () => saveExcel(dashboardApi.exportExcel(type, { ...filters, widgets: visibleWidgetIds }))),
    [run, type, filters, visibleWidgetIds],
  );

  const clearStatus = useCallback(() => setStatus(null), []);

  return { status, busy, clearStatus, exportDashboardPdf, exportDashboardExcel, exportMetricPdf, exportMetricExcel };
}

async function saveExcel(request) {
  const { blob, fileName } = await request;
  downloadBlob(blob, fileName);
}
