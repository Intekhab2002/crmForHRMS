import { useMemo } from "react";
import { Box, Button, Stack, Tooltip } from "@mui/material";

import LazyAppDataGrid from "../../../components/data-grid/LazyAppDataGrid";
import { formatDate } from "../utils/reportFormatters";

/** Runs the worker may still be writing; the server refuses to delete them. */
const IN_PROGRESS_STATUSES = new Set(["QUEUED", "PROCESSING"]);

export default function ReportHistoryGrid({
  rows,
  loading,
  meta,
  pageSize = 20,
  onPageChange,
  onRefresh,
  onDownload,
  onView,
  onDelete,
  canDownload = false,
  canDelete = false,
}) {
  const columns = useMemo(
    () => [
      { field: "report_id", headerName: "Report ID", minWidth: 210, flex: 1 },
      { field: "report_code", headerName: "Type", minWidth: 150 },
      {
        field: "period_start",
        headerName: "Period",
        minWidth: 260,
        flex: 1,
        sortable: false,
        valueGetter: (_, row) =>
          `${formatDate(row.period_start)} → ${formatDate(row.period_end)}`,
      },
      { field: "status", headerName: "Status", minWidth: 120 },
      {
        field: "created_at",
        headerName: "Created At",
        minWidth: 180,
        valueGetter: (_, row) => formatDate(row.created_at),
      },
      {
        field: "actions",
        headerName: "Actions",
        minWidth: canDelete ? 280 : 220,
        sortable: false,
        filterable: false,
        renderCell: ({ row }) => {
          const inProgress = IN_PROGRESS_STATUSES.has(row.status);

          return (
            <Stack direction="row" spacing={0.5} alignItems="center" height="100%">
              <Button size="small" onClick={() => onView(row.id)}>
                View
              </Button>
              {canDownload && row.status === "COMPLETED" && (
                <>
                  <Button size="small" onClick={() => onDownload(row.id, "pdf")}>
                    PDF
                  </Button>
                  <Button size="small" onClick={() => onDownload(row.id, "xlsx")}>
                    Excel
                  </Button>
                </>
              )}
              {canDelete && (
                <Tooltip
                  title={inProgress ? "Available once generation has finished" : ""}
                >
                  {/* span keeps the tooltip working on a disabled button */}
                  <span>
                    <Button
                      size="small"
                      color="error"
                      disabled={inProgress}
                      onClick={() => onDelete(row)}
                      aria-label={`Delete report ${row.report_id}`}
                    >
                      Delete
                    </Button>
                  </span>
                </Tooltip>
              )}
            </Stack>
          );
        },
      },
    ],
    [canDelete, canDownload, onDelete, onDownload, onView],
  );

  return (
    <Box sx={{ width: "100%" }}>
      <LazyAppDataGrid
        autoHeight
        rows={rows}
        columns={columns}
        loading={loading}
        ariaLabel="Generated reports"
        emptyMessage="No reports generated yet."
        disableRowSelectionOnClick
        pagination
        paginationMode="server"
        rowCount={meta.total ?? 0}
        paginationModel={{
          page: Math.max((meta.page || 1) - 1, 0),
          pageSize,
        }}
        onPaginationModelChange={({ page }) => onPageChange(page + 1)}
        pageSizeOptions={[pageSize]}
        minHeight={300}
      />
      <Button size="small" onClick={onRefresh} sx={{ mt: 1 }}>
        Refresh
      </Button>
    </Box>
  );
}
