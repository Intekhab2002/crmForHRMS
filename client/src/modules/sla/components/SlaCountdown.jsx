import { Stack, Typography } from "@mui/material";
import AccessTimeOutlinedIcon from "@mui/icons-material/AccessTimeOutlined";
import ErrorOutlineOutlinedIcon from "@mui/icons-material/ErrorOutlineOutlined";
import { useSlaLiveClock } from "../hooks/useSlaLiveClock";
import { formatClock } from "../utils/slaFormatters";

/**
 * Live SLA clock: time remaining while running, time overdue (elapsed −
 * target) once breached.
 *
 * Pass `live` (from useSlaLiveClock) when the parent already tracks the
 * clock; otherwise pass `sla` (and optionally `receivedAt`).
 */
export default function SlaCountdown({ sla, receivedAt = null, live: externalLive }) {
  const ownLive = useSlaLiveClock(externalLive ? null : sla, receivedAt);
  const live = externalLive ?? ownLive;

  if (!live || live.dueSeconds == null) return null;

  const overdue = live.status === "BREACHED";
  const Icon = overdue ? ErrorOutlineOutlinedIcon : AccessTimeOutlinedIcon;

  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      aria-live="polite"
      title={overdue ? "Overdue (elapsed − target)" : "Time remaining"}
    >
      <Icon
        fontSize="small"
        color={overdue ? "error" : "inherit"}
        aria-hidden="true"
      />
      <Typography
        component="span"
        variant="h6"
        fontWeight={700}
        color={overdue ? "error" : "text.primary"}
        sx={{ fontVariantNumeric: "tabular-nums" }}
      >
        {overdue
          ? `+${formatClock(live.overdueSeconds)}`
          : formatClock(live.remainingSeconds)}
      </Typography>
      <Typography component="span" variant="caption" color="text.secondary">
        {overdue ? "overdue" : "remaining"}
      </Typography>
    </Stack>
  );
}
