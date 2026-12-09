import { useState } from "react";
import { Box, Chip, Divider, IconButton, Popover, Stack, Tooltip, Typography } from "@mui/material";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";

import { formatValue } from "../utils/metricFormat";

const hasValue = (value) => value !== null && value !== undefined && value !== "";

const TEXT_SECTIONS = [
  ["description", "What does this metric mean?"],
  ["calculation", "How is it calculated?"],
  ["interpretation", "How should I interpret it?"],
];

const ACTION_SECTIONS = [
  ["belowTarget", "What to check if below target"],
  ["aboveTarget", "What to check if above target"],
];

const EXPECTED_VALUES = [
  ["idealValue", "Ideal value", "success"],
  ["minimum", "Minimum acceptable", "info"],
  ["maximum", "Maximum acceptable", "warning"],
  ["target", "Target", "primary"],
];

function Section({ title, text }) {
  if (!hasValue(text)) return null;
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" fontWeight={700} display="block" sx={{ mb: 0.25 }}>
        {title}
      </Typography>
      <Typography variant="body2" sx={{ overflowWrap: "anywhere", lineHeight: 1.55 }}>
        {text}
      </Typography>
    </Box>
  );
}

/** The documentation the server sends with each metric, in a popover. */
export default function MetricInfo({ metric }) {
  const [anchorEl, setAnchorEl] = useState(null);

  const info = { description: metric.description, ...(metric.metadata?.definition ?? {}) };
  const expected = EXPECTED_VALUES.filter(([key]) => hasValue(info[key]));
  const documented = [...TEXT_SECTIONS, ...ACTION_SECTIONS, ["dataSource"], ["direction"]].some(([key]) =>
    hasValue(info[key]),
  );

  if (!documented && !expected.length) return null;

  const label = metric.label ?? "this metric";

  return (
    <>
      <Tooltip title={`About ${label}`}>
        <IconButton
          size="small"
          onClick={(event) => {
            event.stopPropagation();
            setAnchorEl(event.currentTarget);
          }}
          aria-label={`About ${label}`}
          aria-haspopup="dialog"
          aria-expanded={Boolean(anchorEl)}
          sx={{ width: 28, height: 28, flexShrink: 0, color: "text.secondary", "&:hover": { color: "primary.main" } }}
        >
          <InfoOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>

      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{
          paper: {
            sx: {
              width: { xs: "calc(100vw - 32px)", sm: 420 },
              maxWidth: 420,
              maxHeight: "min(75vh, 620px)",
              overflowY: "auto",
              p: 2.25,
              borderRadius: 2.5,
            },
          },
        }}
      >
        <Stack spacing={1.5}>
          <Box>
            <Typography variant="subtitle1" fontWeight={800}>
              {label}
            </Typography>
            {hasValue(info.direction) && (
              <Typography variant="caption" color="text.secondary">
                Performance direction: {info.direction}
              </Typography>
            )}
          </Box>
          <Divider />

          {TEXT_SECTIONS.map(([key, title]) => (
            <Section key={key} title={title} text={info[key]} />
          ))}

          <Divider />
          {expected.length ? (
            <>
              <Typography variant="subtitle2" fontWeight={800}>
                Expected values
              </Typography>
              {expected.map(([key, title, color]) => (
                <Stack key={key} direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
                  <Typography variant="body2" color="text.secondary">
                    {title}
                  </Typography>
                  <Chip
                    size="small"
                    variant="outlined"
                    color={color}
                    label={formatValue(info[key], metric.unit)}
                    sx={{ fontWeight: 700 }}
                  />
                </Stack>
              ))}
            </>
          ) : (
            <Typography variant="caption" color="text.secondary">
              Expected values have not been configured for this metric.
            </Typography>
          )}

          {ACTION_SECTIONS.map(([key, title]) => (
            <Section key={key} title={title} text={info[key]} />
          ))}
          <Section title="Data source" text={info.dataSource} />
        </Stack>
      </Popover>
    </>
  );
}
