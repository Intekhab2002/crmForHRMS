import { createContext } from "react";

/**
 * Dashboard-level actions every widget can offer, provided once by the
 * dashboard page (see `useWidgetActions` for the per-metric view):
 *
 *   {
 *     isCustomizing: boolean,                       // layout editing: actions off
 *     drillDown(metric, row?, seriesKey?),          // open the ticket list
 *     maximize(metricCode),                         // show in the large view
 *     exportPdf(metric, node),                      // download what `node` shows
 *     exportExcel(metric),                          // download the metric's tables
 *   }
 *
 * Every entry is optional: a missing action is simply not offered.
 */
export const WidgetActionsContext = createContext({ isCustomizing: false });
