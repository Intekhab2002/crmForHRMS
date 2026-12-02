import { useMemo } from "react";
import { Button, Paper } from "@mui/material";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";

import AppDataGrid from "../../../components/data-grid/AppDataGrid";
import OptionChip from "../../../components/display/OptionChip";
import { useAuth } from "../../../context/useAuth";

import {
  formatDateTime,
  formatTicketValue,
  getField,
} from "../utils/ticketFormatters";
import TicketGridToolbar from "./TicketGridToolbar";

function canReadColumn(column, hasPermission) {
  return !column.permission || hasPermission(column.permission);
}

function renderColumnCell(column, field, fallback) {
  if (
    column.presentation === "statusChip" ||
    column.presentation === "priorityChip"
  ) {
    return (params) => (
      <OptionChip
        value={params.row[column.field]}
        options={field?.options ?? []}
        fallback={fallback}
      />
    );
  }

  if (column.presentation === "optionLabel") {
    return (params) => (
      <span>
        {column.valueIsDisplay
          ? (params.row[column.field] ?? fallback)
          : formatTicketValue(
              field,
              params.row[column.field],
              fallback,
              params.row,
            )}
      </span>
    );
  }

  if (column.presentation === "dateTime") {
    return (params) => (
      <span>{formatDateTime(params.row[column.field], fallback)}</span>
    );
  }

  return undefined;
}

export default function TicketDataGrid({
  rows,
  rowCount = 0,
  paginationModel,
  onPaginationModelChange,
  paginationMode = "client",
  fields,
  columns,
  pageSizeOptions,
  defaultPageSize,
  title,
  fallback = "Not available",
  loading = false,
  onOpenTicket,
  search = "",
  onSearchChange,
  onOpenFilters,
  filters = {},
  activeFilterCount = 0,
  selectedTicketIds = [],
  onSelectedTicketIdsChange,
  onDuplicateTicket,
  onBulkEdit,
  filterModel,
  onFilterModelChange,
  onClearAllFilters,
  hasAnyFilters = false,
}) {
  const { hasPermission } = useAuth();
  const selectionModel = useMemo(
    () => ({
      type: "include",
      ids: new Set(selectedTicketIds),
    }),
    [selectedTicketIds],
  );

  const gridColumns = useMemo(
    () =>
      columns
        .filter((column) => canReadColumn(column, hasPermission))
        .map((column) => {
          if (column.type === "actions") {
            return {
              ...column,
              sortable: false,
              filterable: false,
              disableColumnMenu: true,

              getActions: (params) => [
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<VisibilityOutlinedIcon />}
                  onClick={() => onOpenTicket(params.row)}
                  aria-label={`View ticket ${params.row.ticketNumber}`}
                  sx={{
                    minWidth: 0,
                    whiteSpace: "nowrap",
                  }}
                >
                  View
                </Button>,
              ],
            };
          }

          const field = getField(fields, column.sourceField ?? column.field);

          return {
            ...column,
            renderCell: renderColumnCell(column, field, fallback),
          };
        }),
    [columns, fallback, fields, hasPermission, onOpenTicket],
  );

  return (
    <Paper
      variant="outlined"
      sx={{
        width: "100%",
        minWidth: 0,
        flex: 1,
        minHeight: 0,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <AppDataGrid
        rows={rows}
        columns={gridColumns}
        loading={loading}
        getRowId={(row) => row.id}
        paginationMode={paginationMode}
        rowCount={paginationMode === "server" ? rowCount : undefined}
        paginationModel={paginationModel}
        onPaginationModelChange={onPaginationModelChange}
        pageSizeOptions={pageSizeOptions}
        disableRowSelectionExcludeModel
        checkboxSelection
        keepNonExistentRowsSelected
        rowSelectionModel={selectionModel}
        filterMode="server"
        filterModel={filterModel}
        onFilterModelChange={onFilterModelChange}
        onRowSelectionModelChange={(nextSelection) => {
          onSelectedTicketIdsChange?.(Array.from(nextSelection.ids ?? []));
        }}
        initialState={{
          pagination: {
            paginationModel: {
              page: 0,
              pageSize: defaultPageSize,
            },
          },
        }}
        showToolbar
        slots={{
          toolbar: TicketGridToolbar,
        }}
        slotProps={{
          toolbar: {
            search,
            onSearchChange,
            filters,
            onOpenFilters,
            activeFilterCount,
            rowCount,
            selectedTicketIds,
            onDuplicateTicket,
            onBulkEdit,
            onClearAllFilters,
            hasAnyFilters,
          },
        }}
        aria-label={title}
      />
    </Paper>
  );
}
