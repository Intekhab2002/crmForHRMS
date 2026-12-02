import {
  Alert,
  Box,
  CircularProgress,
  Divider,
  Drawer,
  IconButton,
  Stack,
  Typography,
} from "@mui/material";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import SlaStatusBadge from "./SlaStatusBadge";
import SlaRunHistory from "./SlaRunHistory";
import SlaDetailItem from "./SlaDetailItem";
import slaApi from "../services/sla.api";
import { useAsyncResource } from "../hooks/useAsyncResource";
import { useSlaLiveClock } from "../hooks/useSlaLiveClock";
import { describeSlaDue } from "../utils/slaDue";
import {
  formatClock,
  formatDateTime,
  formatDurationMinutes,
} from "../utils/slaFormatters";
import { getSlaErrorMessage } from "../utils/slaErrors";

function SummaryMetric({ label, value }) {
  return (
    <Box
      sx={{
        p: 1.5,
        border: "1px solid",
        borderColor: "divider",
        borderRadius: 1,
        minWidth: 0,
      }}
    >
      <Typography variant="caption" color="text.secondary" display="block">
        {label}
      </Typography>
      <Typography
        variant="h6"
        fontWeight={700}
        sx={{ overflowWrap: "anywhere" }}
      >
        {value ?? "—"}
      </Typography>
    </Box>
  );
}

const policyName = (sla) =>
  sla?.policy_name ?? sla?.policy_snapshot?.policy?.name ?? null;

/**
 * Drawer body. It is mounted only while the drawer is open, so the run
 * history is fetched fresh every time the drawer opens.
 */
function SlaDetailsContent({ ticketId, sla, live: externalLive, refreshKey }) {
  const ownLive = useSlaLiveClock(externalLive ? null : sla);
  const live = externalLive ?? ownLive;

  const historyQuery = useAsyncResource(
    () => slaApi.getTicketSlaHistory(ticketId),
    ticketId ?? null,
    { enabled: Boolean(ticketId), refreshKey },
  );

  const history = historyQuery.data ?? null;
  const segments = Array.isArray(history?.segments)
    ? history.segments
    : Array.isArray(sla?.segments)
      ? sla.segments
      : [];
  const timezone =
    sla?.calendar_timezone ?? sla?.policy_snapshot?.policy?.timezone;
  const currentRunNumber =
    sla?.run_number ??
    Math.max(1, ...segments.map((segment) => Number(segment.run_number ?? 1)));

  const due = describeSlaDue(live);

  if (!sla) {
    return (
      <Alert severity="info">
        No SLA runtime is currently available for this ticket.
      </Alert>
    );
  }

  return (
    <Stack spacing={2.5}>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        flexWrap="wrap"
        gap={1}
      >
        <Typography variant="subtitle1" fontWeight={700}>
          Current SLA summary
        </Typography>
        <SlaStatusBadge status={live?.status ?? sla.status} />
      </Stack>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: 1,
        }}
      >
        <SummaryMetric
          label="Resolution target"
          value={formatDurationMinutes(sla.target_resolution_minutes)}
        />
        <SummaryMetric
          label="Total elapsed (business time)"
          value={live ? formatClock(live.elapsedSeconds) : "—"}
        />
        <SummaryMetric
          label={
            sla.current_segment_duration_value_key
              ? `Current segment (${sla.current_segment_duration_value_key})`
              : "Current segment"
          }
          value={
            live?.currentSegmentSeconds == null
              ? "—"
              : formatClock(live.currentSegmentSeconds)
          }
        />
        <SummaryMetric label={due.label} value={due.value} />
        <SummaryMetric
          label="Time remaining"
          value={live?.remainingSeconds == null ? "—" : formatClock(live.remainingSeconds)}
        />
        <SummaryMetric
          label="Run number"
          value={currentRunNumber ? `#${currentRunNumber}` : "—"}
        />
      </Box>

      <Box>
        <Typography variant="subtitle2" fontWeight={700} gutterBottom>
          Policy and activation
        </Typography>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
            gap: 1.5,
          }}
        >
          <SlaDetailItem label="Policy" value={policyName(sla)} />
          <SlaDetailItem
            label="Calendar"
            value={sla.calendar_name ?? sla.policy_snapshot?.policy?.calendarCode}
          />
          <SlaDetailItem label="Started" value={formatDateTime(sla.activated_at)} />
          <SlaDetailItem label="Calendar timezone" value={timezone} />
          <SlaDetailItem
            label="Trigger"
            value={`${sla.activation_field_key ?? "—"} = ${sla.activation_field_value_key ?? "—"}`}
          />
          <SlaDetailItem
            label="Duration rule"
            value={`${sla.duration_field_key ?? "—"} = ${sla.duration_field_value_key ?? "—"}`}
          />
          {sla.breached_at ? (
            <SlaDetailItem label="Breached at" value={formatDateTime(sla.breached_at)} />
          ) : null}
          {sla.completed_at ? (
            <SlaDetailItem label="Completed at" value={formatDateTime(sla.completed_at)} />
          ) : null}
          {sla.stopped_at ? (
            <SlaDetailItem label="Stopped at" value={formatDateTime(sla.stopped_at)} />
          ) : null}
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: "block" }}>
          Dates and times are shown in your local timezone.
        </Typography>
      </Box>

      <Divider />
      <Stack spacing={1}>
        <Typography variant="subtitle1" fontWeight={700}>
          Run and segment history
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Each run is a separate SLA lifecycle. Segment durations belong to
          their respective run and are not combined across runs.
        </Typography>
        {historyQuery.loading ? (
          <Stack direction="row" alignItems="center" spacing={1}>
            <CircularProgress size={18} />
            <Typography variant="body2" color="text.secondary">
              Loading SLA history…
            </Typography>
          </Stack>
        ) : null}
        {historyQuery.error ? (
          <Alert severity="warning">
            {getSlaErrorMessage(
              historyQuery.error,
              "SLA history could not be loaded. Showing the available current SLA details.",
            )}
          </Alert>
        ) : null}
        <SlaRunHistory
          segments={segments}
          currentRunNumber={currentRunNumber}
          currentStatus={live?.status ?? sla.status}
          currentElapsedMinutes={
            live ? Math.floor(live.elapsedSeconds / 60) : sla.elapsed_business_minutes
          }
          currentTargetMinutes={sla.target_resolution_minutes}
          currentSegmentSeconds={live?.currentSegmentSeconds ?? null}
        />
      </Stack>
    </Stack>
  );
}

/**
 * @param {object} props
 * @param {object} [props.live] Live clock from useSlaLiveClock (optional).
 * @param {unknown} [props.refreshKey] Changes when the SLA snapshot refreshes,
 *   so an open drawer reloads the run history.
 */
export default function SlaDetailsDrawer({
  open,
  onClose,
  ticketId,
  sla,
  live = null,
  refreshKey = null,
}) {
  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: {
            width: { xs: "100%", sm: 560, md: 680 },
            maxWidth: "100vw",
            display: "flex",
            flexDirection: "column",
          },
        },
      }}
    >
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        spacing={2}
        sx={{ p: 2 }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h6" fontWeight={700}>
            SLA Details
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {policyName(sla) ?? "Ticket SLA"}
          </Typography>
        </Box>
        <IconButton aria-label="Close SLA details" onClick={onClose} edge="end">
          <CloseOutlinedIcon />
        </IconButton>
      </Stack>
      <Divider />
      <Box sx={{ p: 2, overflowY: "auto", flex: 1, minHeight: 0 }}>
        {open ? (
          <SlaDetailsContent
            ticketId={ticketId}
            sla={sla}
            live={live}
            refreshKey={refreshKey}
          />
        ) : null}
      </Box>
    </Drawer>
  );
}
