import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Divider,
  Stack,
  Typography,
} from "@mui/material";
import ExpandMoreOutlinedIcon from "@mui/icons-material/ExpandMoreOutlined";
import SlaStatusBadge from "./SlaStatusBadge";
import SlaDetailItem from "./SlaDetailItem";
import { SLA_END_REASON_LABELS } from "../config/sla.config";
import {
  formatClock,
  formatDateTime,
  formatDurationMinutes,
} from "../utils/slaFormatters";

function formatReason(reason) {
  if (!reason) return "Not recorded";
  return (
    SLA_END_REASON_LABELS[reason] ??
    String(reason)
      .toLowerCase()
      .replaceAll("_", " ")
      .replace(/^./, (letter) => letter.toUpperCase())
  );
}

/** Persisted consumption of a segment, in whole minutes. */
function consumedMinutes(segment) {
  const seconds = Number(segment.consumed_business_seconds);

  return Number.isFinite(seconds)
    ? Math.floor(seconds / 60)
    : Number(segment.consumed_minutes ?? 0);
}

function groupSegments(segments = []) {
  const groups = new Map();
  for (const segment of Array.isArray(segments) ? segments : []) {
    const runNumber = Number(segment.run_number ?? 1);
    if (!groups.has(runNumber)) groups.set(runNumber, []);
    groups.get(runNumber).push(segment);
  }
  return [...groups.entries()]
    .map(([runNumber, items]) => ({
      runNumber,
      segments: items.sort(
        (a, b) => new Date(a.started_at ?? 0) - new Date(b.started_at ?? 0),
      ),
    }))
    .sort((a, b) => b.runNumber - a.runNumber);
}

function SlaSegmentItem({ segment, index, openSegmentSeconds }) {
  const inProgress = !segment.ended_at;
  return (
    <Box
      sx={{
        pl: 1.5,
        borderLeft: "2px solid",
        borderColor: inProgress ? "success.main" : "divider",
      }}
    >
      <Stack spacing={1} sx={{ py: 1 }}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          flexWrap="wrap"
          gap={1}
        >
          <Typography variant="subtitle2">Segment {index + 1}</Typography>
          <SlaStatusBadge
            status={segment.status ?? (inProgress ? "RUNNING" : "COMPLETED")}
          />
        </Stack>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
            gap: 1.5,
          }}
        >
          <SlaDetailItem label="Started" value={formatDateTime(segment.started_at)} />
          <SlaDetailItem
            label="Ended"
            value={segment.ended_at ? formatDateTime(segment.ended_at) : "In progress"}
          />
          <SlaDetailItem label="Trigger value" value={segment.trigger_value_key} />
          <SlaDetailItem label="Duration rule" value={segment.duration_value_key} />
          <SlaDetailItem
            label="Resolution target"
            value={formatDurationMinutes(segment.target_minutes)}
          />
          <SlaDetailItem
            label="Business time consumed"
            value={
              inProgress
                ? openSegmentSeconds == null
                  ? "In progress"
                  : `${formatClock(openSegmentSeconds)} (in progress)`
                : formatDurationMinutes(consumedMinutes(segment))
            }
          />
        </Box>
        <SlaDetailItem
          label="Why this segment ended"
          value={
            segment.end_reason
              ? formatReason(segment.end_reason)
              : inProgress
                ? "This segment is currently active."
                : "Not recorded"
          }
        />
      </Stack>
    </Box>
  );
}

export default function SlaRunHistory({
  segments = [],
  currentRunNumber,
  currentStatus,
  currentElapsedMinutes,
  currentTargetMinutes,
  currentSegmentSeconds = null,
}) {
  const runs = groupSegments(segments);

  if (!runs.length) {
    return (
      <Alert severity="info">
        No SLA segments have been recorded for this ticket yet.
      </Alert>
    );
  }

  return (
    <Stack spacing={1.5}>
      {runs.map(({ runNumber, segments: runSegments }) => {
        const lastSegment = runSegments[runSegments.length - 1];
        const isCurrent = Number(runNumber) === Number(currentRunNumber);
        const target = isCurrent
          ? currentTargetMinutes
          : (lastSegment?.target_minutes ?? runSegments[0]?.target_minutes);
        const consumed = isCurrent
          ? currentElapsedMinutes
          : Math.floor(
              runSegments.reduce(
                (total, segment) =>
                  total +
                  Number(
                    segment.consumed_business_seconds ??
                      Number(segment.consumed_minutes ?? 0) * 60,
                  ),
                0,
              ) / 60,
            );
        const status = isCurrent ? currentStatus : (lastSegment?.status ?? "COMPLETED");
        const startedAt = runSegments[0]?.started_at;
        const endedAt = [...runSegments].reverse().find((segment) => segment.ended_at)?.ended_at;

        return (
          <Accordion
            key={runNumber}
            defaultExpanded={isCurrent}
            disableGutters
            variant="outlined"
            sx={{ "&:before": { display: "none" }, borderRadius: 1, overflow: "hidden" }}
          >
            <AccordionSummary expandIcon={<ExpandMoreOutlinedIcon />}>
              <Stack spacing={0.75} sx={{ width: "100%", pr: 1 }}>
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  gap={1}
                  flexWrap="wrap"
                >
                  <Typography variant="subtitle1" fontWeight={700}>
                    Run #{runNumber}{isCurrent ? " · Current run" : ""}
                  </Typography>
                  <SlaStatusBadge status={status} />
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  {formatDateTime(startedAt)} — {endedAt ? formatDateTime(endedAt) : "In progress"}
                </Typography>
                <Typography variant="body2">
                  Target: <strong>{formatDurationMinutes(target)}</strong>
                  {" · "}
                  Consumed: <strong>{formatDurationMinutes(consumed)}</strong>
                </Typography>
              </Stack>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={1.5}>
                <Divider />
                <Typography variant="caption" color="text.secondary">
                  Each segment records a period during which an SLA trigger and duration rule applied.
                </Typography>
                {runSegments.map((segment, index) => (
                  <SlaSegmentItem
                    key={segment.id ?? `${runNumber}-${index}`}
                    segment={segment}
                    index={index}
                    openSegmentSeconds={isCurrent ? currentSegmentSeconds : null}
                  />
                ))}
              </Stack>
            </AccordionDetails>
          </Accordion>
        );
      })}
    </Stack>
  );
}
