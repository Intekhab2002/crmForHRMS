import { useState } from "react";
import {
  Alert,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { useTicketSla } from "../hooks/useTicketSla";
import { useSlaLiveClock } from "../hooks/useSlaLiveClock";
import SlaCountdown from "./SlaCountdown";
import SlaStatusBadge from "./SlaStatusBadge";
import SlaDetailsDrawer from "./SlaDetailsDrawer";
import { describeSlaDue } from "../utils/slaDue";
import { formatClock, formatDurationMinutes } from "../utils/slaFormatters";

const CLOCK_STATUSES = new Set(["RUNNING", "BREACHED", "PAUSED"]);

function MessageCard({ title, children }) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={0.75}>
        {title ? (
          <Typography variant="subtitle1" fontWeight={700}>
            {title}
          </Typography>
        ) : null}
        <Typography variant="body2" color="text.secondary">
          {children}
        </Typography>
      </Stack>
    </Paper>
  );
}

function InlineMetric({ label, value, color, title }) {
  return (
    <Typography variant="body2" color={color} title={title}>
      <strong>{label}:</strong>{" "}
      <span style={{ fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </Typography>
  );
}

/**
 * SLA summary for a ticket.
 *
 * @param {string} ticketId
 * @param {unknown} [refreshKey] Changes when the ticket is edited (e.g. its
 *   updatedAt), so severity/status changes are reflected immediately.
 */
export default function TicketSlaCard({ ticketId, refreshKey = null }) {
  const { sla, receivedAt, loading, error } = useTicketSla(ticketId, {
    refreshKey,
  });
  const live = useSlaLiveClock(sla, receivedAt);
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (!sla) {
    if (error) {
      return (
        <Alert severity="warning">
          SLA information is currently unavailable.
        </Alert>
      );
    }

    return loading ? (
      <MessageCard>Loading SLA…</MessageCard>
    ) : (
      <MessageCard title="SLA">
        This ticket is not currently tracked by an SLA policy.
      </MessageCard>
    );
  }

  if (sla.status === "NOT_TRACKED") {
    return (
      <MessageCard title="SLA">
        This ticket is not currently tracked by an SLA policy
        {live.elapsedSeconds > 0
          ? ` (business time already counted: ${formatClock(live.elapsedSeconds)}).`
          : "."}
      </MessageCard>
    );
  }

  const due = describeSlaDue(live);
  const progress =
    live.targetSeconds > 0
      ? Math.min(100, Math.max(0, (live.elapsedSeconds / live.targetSeconds) * 100))
      : 0;

  return (
    <>
      <Paper variant="outlined" sx={{ p: 1, minWidth: 0 }}>
        <Stack spacing={1}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={{ xs: 1, sm: 2 }}
            alignItems={{ xs: "flex-start", sm: "center" }}
            justifyContent="space-between"
          >
            {CLOCK_STATUSES.has(live.status) ? <SlaCountdown live={live} /> : null}

            <Stack
              direction="row"
              spacing={{ xs: 1.25, sm: 2 }}
              flexWrap="wrap"
              alignItems="center"
              useFlexGap
            >
              <InlineMetric
                label="Target"
                value={formatDurationMinutes(sla.target_resolution_minutes)}
              />
              <InlineMetric
                label="Total elapsed"
                value={formatClock(live.elapsedSeconds)}
                title="Business time counted across all segments of this run"
              />
              <InlineMetric
                label="Current segment"
                value={
                  live.currentSegmentSeconds == null
                    ? "—"
                    : formatClock(live.currentSegmentSeconds)
                }
                title={
                  sla.current_segment_duration_value_key
                    ? `Elapsed since ${sla.current_segment_duration_value_key} applied`
                    : "No active segment"
                }
              />
              {/* <InlineMetric
                label={due.label}
                value={due.value}
                color={due.overdue ? "error" : undefined}
                title="Total elapsed − target"
              /> */}
            </Stack>

            <Stack direction="row" spacing={0.5} alignItems="center">
              <SlaStatusBadge status={live.status} />
              <Tooltip title="View SLA details" arrow>
                <IconButton
                  size="small"
                  aria-label="View SLA details"
                  onClick={() => setDetailsOpen(true)}
                >
                  <InfoOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Stack>
          </Stack>

          <LinearProgress
            variant="determinate"
            value={progress}
            color={live.status === "BREACHED" ? "error" : "primary"}
            aria-label={`SLA progress ${Math.round(progress)} percent`}
          />
        </Stack>
      </Paper>

      <SlaDetailsDrawer
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        ticketId={ticketId}
        sla={sla}
        live={live}
        refreshKey={receivedAt}
      />
    </>
  );
}
