import { useState } from "react";
import { Box } from "@mui/material";
import { DataGrid } from "@mui/x-data-grid";

const DEFAULT_PAGE_SIZE_OPTIONS = [20, 50, 100];

function NoRowsOverlay({ message = "No records found." }) {
  return (
    <Box
      role="status"
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        px: 2,
        color: "text.secondary",
        typography: "body2",
      }}
    >
      {message}
    </Box>
  );
}

// Keyboard focus must stay visible (WCAG 2.4.7). Mouse clicks do not show
// the ring because :focus-visible only matches keyboard-originated focus.
const focusRing = {
  outline: "none",
  "&:focus-visible": {
    outline: "2px solid",
    outlineColor: "primary.main",
    outlineOffset: "-2px",
  },
};

const DEFAULT_GRID_SX = {
  width: "100%",
  height: "100%",
  border: 0,

  "& .MuiDataGrid-columnHeaderTitle": {
    fontWeight: 800,
  },

  "& .MuiDataGrid-cell, & .MuiDataGrid-columnHeader": {
    display: "flex",
    alignItems: "center",
    "&:focus, &:focus-within": { outline: "none" },
    ...focusRing,
  },

  // Pagination stays right-aligned: MUI's toolbar uses a flexible spacer that
  // pushes the controls to the right. Do not enable flex-wrap on the toolbar;
  // the spacer would take a full line and push the controls to the left.
  "& .MuiDataGrid-footerContainer": {
    justifyContent: "space-between",
  },
  "& .MuiTablePagination-root": {
    marginLeft: "auto",
  },
  "& .MuiTablePagination-displayedRows": {
    display: "block",
    fontVariantNumeric: "tabular-nums",
  },
};

/**
 * Keeps the last known row count while a server page is loading. With
 * rowCount 0 the grid treats any page > 0 as out of range and resets to the
 * first page, and the footer flashes "0–0 of 0".
 */
function useStableRowCount(rowCount, loading) {
  const [stable, setStable] = useState(rowCount);

  if (!loading && rowCount !== undefined && rowCount !== stable) {
    setStable(rowCount);
  }

  return loading ? (stable ?? rowCount) : rowCount;
}

/**
 * Shared application DataGrid.
 *
 * Owns common DataGrid infrastructure:
 * - sizing (fills its parent; pass `minHeight` for a floor)
 * - density and pagination defaults
 * - total-count display for server pagination
 * - selection behavior, loading and empty state
 * - accessible name and visible keyboard focus
 *
 * Domain-specific behavior must remain in module adapters.
 */
export default function AppDataGrid({
  rows = [],
  columns = [],
  loading = false,

  getRowId = (row) => row.id,

  pagination = true,
  paginationMode = "client",
  rowCount,

  paginationModel,
  onPaginationModelChange,

  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  initialState,

  showToolbar = false,
  slots,
  slotProps,

  emptyMessage = "No records found.",
  ariaLabel,

  autoHeight = false,
  height = "100%",
  minHeight = 0,

  containerSx,
  gridSx,

  ...dataGridProps
}) {
  const isServer = paginationMode === "server";
  const stableRowCount = useStableRowCount(
    isServer ? (rowCount ?? 0) : undefined,
    loading,
  );

  const mergedInitialState = {
    ...initialState,
    ...(initialState?.density ? {} : { density: "compact" }),
  };

  return (
    <Box
      sx={{
        width: "100%",
        height: autoHeight ? "auto" : height,
        minHeight,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        ...containerSx,
      }}
    >
      <DataGrid
        aria-label={ariaLabel}
        {...dataGridProps}
        rows={rows}
        columns={columns}
        loading={loading}
        getRowId={getRowId}
        pagination={pagination}
        paginationMode={paginationMode}
        rowCount={isServer ? stableRowCount : undefined}
        paginationModel={paginationModel}
        onPaginationModelChange={onPaginationModelChange}
        pageSizeOptions={pageSizeOptions}
        initialState={mergedInitialState}
        showToolbar={showToolbar}
        slots={{ noRowsOverlay: NoRowsOverlay, ...slots }}
        slotProps={{
          ...slotProps,
          noRowsOverlay: { message: emptyMessage, ...slotProps?.noRowsOverlay },
        }}
        disableRowSelectionOnClick
        sx={{
          ...DEFAULT_GRID_SX,
          flex: 1,
          minHeight: 0,
          ...gridSx,
        }}
      />
    </Box>
  );
}
