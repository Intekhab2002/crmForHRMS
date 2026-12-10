import { Box, ButtonBase, Card, CardContent, Stack, Typography } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ErrorRoundedIcon from "@mui/icons-material/ErrorRounded";
import WarningRoundedIcon from "@mui/icons-material/WarningRounded";

import MetricInfo from "./MetricInfo";
import WidgetMenu from "./WidgetMenu";
import { STATUS_LABEL, getMetricStatus, getMetricStatusTone } from "../utils/metricStatus";
import { formatValue } from "../utils/metricFormat";

/** Status is shown as icon + word, never by color alone. */
const STATUS_BADGE = Object.freeze({
  good: { Icon: CheckCircleRoundedIcon, label: "Healthy" },
  warning: { Icon: WarningRoundedIcon, label: "Attention" },
  critical: { Icon: ErrorRoundedIcon, label: "Critical" },
});

function StatusBadge({ status, tone }) {
  const badge = STATUS_BADGE[status];
  if (!badge) return null;
  const { Icon, label } = badge;

  return (
    <Box
      component="span"
      title={`Status: ${STATUS_LABEL[status]}`}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.4,
        flexShrink: 0,
        pl: 0.5,
        pr: 0.875,
        py: 0.25,
        borderRadius: 999,
        bgcolor: tone.soft,
        color: tone.text,
        fontSize: 11,
        fontWeight: 700,
        lineHeight: 1.4,
      }}
    >
      <Icon sx={{ fontSize: 14, color: tone.mark }} aria-hidden />
      {label}
    </Box>
  );
}

const valueSx = (color) => ({
  color,
  lineHeight: 1.2,
  letterSpacing: "-0.035em",
  fontSize: { xs: "1.75rem", sm: "2rem" },
  fontWeight: 800,
  overflowWrap: "anywhere",
  fontVariantNumeric: "tabular-nums",
});

/** Caption under the value: an error, or the basis the server worded for the value. */
function caption(metric) {
  const { metadata = {} } = metric;
  if (metadata.error) return metadata.error.message;
  if (metadata.status === "UNAVAILABLE") return "Metric unavailable";
  return metadata.basis ?? null;
}

/**
 * A single KPI filling its widget: label, info and actions menu, then the
 * value colored by status (clickable when it drills into tickets) beside its status badge.
 */
export default function MetricCard({ metric, actions }) {
  const onClick = actions.openTickets;
  const theme = useTheme();
  const status = getMetricStatus(metric);
  const tone = getMetricStatusTone(status);
  const valueColor = tone.text ?? theme.palette.text.primary;
  const clickable = Boolean(onClick);
  const value = formatValue(metric.value, metric.unit);
  const note = caption(metric);

  return (
    <Card
      variant="outlined"
      sx={{
        flex: 1,
        height: "100%",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        borderRadius: 3,
        borderTop: 3,
        borderTopColor: tone.mark,
        background: `linear-gradient(160deg, ${theme.palette.background.paper} 55%, ${tone.soft} 100%)`,
        boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
        transition: "border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease",
        "&:hover": {
          borderColor: alpha(tone.mark, 0.4),
          boxShadow: "0 6px 18px rgba(15, 23, 42, 0.08)",
          ...(clickable ? { transform: "translateY(-1px)" } : {}),
        },
      }}
    >
      <CardContent sx={{ flex: 1, display: "flex", p: { xs: 1.75, sm: 2 }, "&:last-child": { pb: { xs: 1.75, sm: 2 } } }}>
        <Stack spacing={0.75} justifyContent="center" sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 0 }}>
            <Typography
              variant="body2"
              color="text.secondary"
              fontWeight={700}
              noWrap
              title={metric.label}
              sx={{ minWidth: 0, flex: 1, lineHeight: 1.5 }}
            >
              {metric.label}
            </Typography>
            <MetricInfo metric={metric} />
            <Box data-export-ignore sx={{ display: "flex", mr: -1 }}>
              <WidgetMenu metric={metric} actions={actions} />
            </Box>
          </Stack>

          <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ minWidth: 0 }}>
            {clickable ? (
              <ButtonBase
                onClick={onClick}
                aria-label={`View tickets for ${metric.label}`}
                sx={{
                  alignSelf: "flex-start",
                  borderRadius: 1,
                  "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 3 },
                }}
              >
                <Typography variant="h4" component="span" sx={valueSx(valueColor)}>
                  {value}
                </Typography>
              </ButtonBase>
            ) : (
              <Typography variant="h4" component="div" sx={valueSx(valueColor)}>
                {value}
              </Typography>
            )}
            <StatusBadge status={status} tone={tone} />
          </Stack>

          {note && (
            <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>
              {note}
            </Typography>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
