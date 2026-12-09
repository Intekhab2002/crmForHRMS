import { IconButton, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from "@mui/material";
import BarChartOutlinedIcon from "@mui/icons-material/BarChartOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import TableViewOutlinedIcon from "@mui/icons-material/TableViewOutlined";

import MetricInfo from "./MetricInfo";
import { VIEW_MODE } from "../config/metricModel";

/** Title, info popover, "view tickets" action and the graph/table toggle. */
export default function MetricHeader({ metric, viewMode, onViewChange, onOpenTickets }) {
  const canToggle = metric.viewModes.includes(VIEW_MODE.GRAPH) && metric.viewModes.includes(VIEW_MODE.TABLE);

  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ minWidth: 0 }}>
      <Stack direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 0 }}>
        <Typography variant="subtitle1" fontWeight={800} noWrap title={metric.label} sx={{ minWidth: 0 }}>
          {metric.label}
        </Typography>
        <MetricInfo metric={metric} />
      </Stack>

      <Stack direction="row" alignItems="center" spacing={0.5} sx={{ flexShrink: 0 }}>
        {onOpenTickets && (
          <Tooltip title="View tickets">
            <IconButton size="small" onClick={onOpenTickets} aria-label={`View tickets for ${metric.label}`}>
              <OpenInNewRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}

        {canToggle && (
          <ToggleButtonGroup
            size="small"
            exclusive
            value={viewMode}
            onChange={(_, next) => next && onViewChange?.(next)}
            aria-label={`${metric.label} view mode`}
            sx={{ flexShrink: 0, "& .MuiToggleButton-root": { px: 1, minWidth: 34, borderRadius: 1.5 } }}
          >
            <ToggleButton value={VIEW_MODE.GRAPH} aria-label="Graph view">
              <BarChartOutlinedIcon fontSize="small" />
            </ToggleButton>
            <ToggleButton value={VIEW_MODE.TABLE} aria-label="Table view">
              <TableViewOutlinedIcon fontSize="small" />
            </ToggleButton>
          </ToggleButtonGroup>
        )}
      </Stack>
    </Stack>
  );
}
