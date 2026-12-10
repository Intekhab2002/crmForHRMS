import { useContext } from "react";

import { WidgetActionsContext } from "../context/WidgetActionsContext";
import { canDrillIntoMetric } from "../utils/drillDown";

/**
 * The actions one widget offers, bound to its metric. Each is a function or
 * null (not available). `getNode` returns the widget's DOM node for PDF
 * export, so the PDF shows exactly what is on screen (grid or maximized).
 */
export function useWidgetActions(metric, { getNode, maximized = false } = {}) {
  const { isCustomizing, drillDown, maximize, exportPdf, exportExcel } = useContext(WidgetActionsContext);
  const enabled = !isCustomizing;
  const bind = (action, run) => (enabled && action ? run : null);

  return {
    openTickets: bind(drillDown && canDrillIntoMetric(metric), () => drillDown(metric)),
    selectRow: bind(drillDown && metric.drillDown?.bucket, (row, seriesKey) => drillDown(metric, row, seriesKey)),
    maximize: bind(maximize && !maximized, () => maximize(metric.code)),
    exportPdf: bind(exportPdf, () => exportPdf(metric, getNode?.())),
    exportExcel: bind(exportExcel, () => exportExcel(metric)),
  };
}
