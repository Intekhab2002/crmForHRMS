import { useMemo } from "react";
import { DataGrid } from "@mui/x-data-grid";

import MetricPanel from "./MetricPanel";
import { formatValue, humanize } from "../utils/metricFormat";
import { getRowSelection } from "../charts/chart.utils";

const ROW_ID = "__dashboardRowId";
const HIDDEN_FIELDS = new Set([ROW_ID, "id", "key", "filterValue"]);

/**
 * Columns come from the metric definition (`metadata.table.columns`) when
 * configured, otherwise they are inferred from the first row.
 */
function buildColumns(metric, rows) {
  const configured = metric.metadata?.table?.columns;
  const columns = configured?.length
    ? configured
    : Object.keys(rows[0] ?? {})
        .filter((field) => !HIDDEN_FIELDS.has(field))
        .map((field) => ({ field, headerName: humanize(field) }));

  return columns.map(({ field, headerName, unit }) => ({
    field,
    headerName: headerName ?? humanize(field),
    flex: 1,
    minWidth: 110,
    type: unit && unit !== "datetime" ? "number" : "string",
    valueFormatter: unit ? (value) => formatValue(value, unit) : undefined,
  }));
}

export default function DataTableCard({ metric, viewMode, onViewChange, onOpenTickets, onSelectRow }) {
  const rows = useMemo(
    () =>
      (Array.isArray(metric.data) ? metric.data : []).map((row, index) => ({
        ...row,
        [ROW_ID]: row?.id ?? row?.key ?? `${metric.code}:${index}`,
      })),
    [metric.data, metric.code],
  );
  const columns = useMemo(() => buildColumns(metric, rows), [metric, rows]);
  const selection = getRowSelection(metric, onSelectRow);

  return (
    <MetricPanel
      metric={metric}
      viewMode={viewMode}
      onViewChange={onViewChange}
      onOpenTickets={onOpenTickets}
    >
      <DataGrid
        rows={rows}
        columns={columns}
        getRowId={(row) => row[ROW_ID]}
        density="compact"
        disableRowSelectionOnClick
        onRowClick={selection ? ({ row }) => selection.select(row) : undefined}
        getRowClassName={({ row }) => (selection?.isSelectable(row) ? "drillable-row" : "")}
        hideFooterSelectedRowCount
        pageSizeOptions={[5, 10, 25, 50]}
        initialState={{ pagination: { paginationModel: { pageSize: 5, page: 0 } } }}
        sx={{
          flex: 1,
          minHeight: 180,
          minWidth: 0,
          border: 0,
          "& .MuiDataGrid-columnHeaders": { backgroundColor: "action.hover" },
          "& .drillable-row": { cursor: "pointer" },
        }}
      />
    </MetricPanel>
  );
}
