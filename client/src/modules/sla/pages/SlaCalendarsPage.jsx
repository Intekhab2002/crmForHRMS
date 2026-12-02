import { Alert, Button, Chip, Paper, Stack, TextField } from "@mui/material";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import { DataGrid } from "@mui/x-data-grid";
import { Link, useNavigate } from "react-router";
import CanAccess from "../../../components/rbac/CanAccess";
import PageHeader from "../../../components/page/PageHeader";
import { useSlaCalendars } from "../hooks/useSlaCalendars";
import { useServerListState } from "../hooks/useServerList";
import { SLA_PERMISSIONS, SLA_ROUTES } from "../config/sla.config";
import { getSlaErrorMessage } from "../utils/slaErrors";

const renderIncluded = ({ value }) => (value ? "Included" : "Excluded");

const renderActiveChip = ({ value }) => (
  <Chip
    size="small"
    label={value ? "Active" : "Inactive"}
    color={value ? "success" : "default"}
    variant="outlined"
  />
);

const COLUMNS = [
  { field: "name", headerName: "Calendar", flex: 1.3, minWidth: 220 },
  { field: "code", headerName: "Code", width: 170 },
  { field: "timezone", headerName: "Timezone", width: 170 },
  { field: "business_hours_per_day", headerName: "Hours/day", width: 110 },
  { field: "workday_start_time", headerName: "Start", width: 90 },
  { field: "workday_end_time", headerName: "End", width: 90 },
  { field: "include_saturday", headerName: "Sat", width: 80, renderCell: renderIncluded },
  { field: "include_sunday", headerName: "Sun", width: 80, renderCell: renderIncluded },
  { field: "is_active", headerName: "Status", width: 110, renderCell: renderActiveChip },
];

export default function SlaCalendarsPage() {
  const navigate = useNavigate();
  const { search, setSearch, pageModel, setPageModel, params } =
    useServerListState();
  const { rows, meta, loading, error } = useSlaCalendars(params);

  return (
    <Stack spacing={2.5} flex={1} minHeight={0}>
      <PageHeader
        title="SLA Calendars"
        description="Configure working hours, weekend behavior, timezone, and yearly holidays."
        actions={
          <CanAccess permission={SLA_PERMISSIONS.calendarCreate}>
            <Button
              component={Link}
              to={SLA_ROUTES.calendarCreate}
              variant="contained"
              startIcon={<AddOutlinedIcon />}
            >
              Create calendar
            </Button>
          </CanAccess>
        }
      />
      <TextField
        size="small"
        label="Search calendars"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        sx={{ maxWidth: 360 }}
      />
      {error ? (
        <Alert severity="error">
          {getSlaErrorMessage(error, "Unable to load calendars.")}
        </Alert>
      ) : null}
      <Paper variant="outlined" sx={{ flex: 1, minHeight: 420 }}>
        <DataGrid
          rows={rows}
          columns={COLUMNS}
          loading={loading}
          getRowId={(row) => row.id}
          paginationMode="server"
          rowCount={Number(meta.total ?? 0)}
          paginationModel={pageModel}
          onPaginationModelChange={setPageModel}
          pageSizeOptions={[10, 20, 50]}
          disableRowSelectionOnClick
          onRowClick={({ row }) => {
            if (typeof row?.id === "string" && row.id.trim()) {
              navigate(SLA_ROUTES.calendarDetail(row.id));
            }
          }}
          sx={{ border: 0 }}
        />
      </Paper>
    </Stack>
  );
}
