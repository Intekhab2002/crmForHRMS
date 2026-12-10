import { Stack, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import BarChartOutlinedIcon from "@mui/icons-material/BarChartOutlined";
import TableViewOutlinedIcon from "@mui/icons-material/TableViewOutlined";

import MetricInfo from "./MetricInfo";
import WidgetMenu, { MaximizeButton } from "./WidgetMenu";
import { VIEW_MODE } from "../config/metricModel";

/**
 * Title and info button on the left; graph/table toggle, maximize and the
 * actions menu on the right. Controls are left out of PDF exports.
 */
export default function MetricHeader({ metric, viewMode, onViewChange, actions }) {
  const canToggle = metric.viewModes.includes(VIEW_MODE.GRAPH) && metric.viewModes.includes(VIEW_MODE.TABLE);

  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ minWidth: 0 }}>
      <Stack direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 0 }}>
        <Typography variant="subtitle1" fontWeight={800} noWrap title={metric.label} sx={{ minWidth: 0 }}>
          {metric.label}
        </Typography>
        <MetricInfo metric={metric} />
      </Stack>

      <Stack direction="row" alignItems="center" spacing={0.25} sx={{ flexShrink: 0 }} data-export-ignore>
        {canToggle && (
          <ToggleButtonGroup
            size="small"
            exclusive
            value={viewMode}
            onChange={(_, next) => next && onViewChange?.(next)}
            aria-label={`${metric.label} view mode`}
            sx={{ mr: 0.5, "& .MuiToggleButton-root": { px: 0.75, py: 0.25, minWidth: 30, borderRadius: 1.5 } }}
          >
            <ToggleButton value={VIEW_MODE.GRAPH} aria-label="Graph view" title="Graph view">
              <BarChartOutlinedIcon sx={{ fontSize: 18 }} />
            </ToggleButton>
            <ToggleButton value={VIEW_MODE.TABLE} aria-label="Table view" title="Table view">
              <TableViewOutlinedIcon sx={{ fontSize: 18 }} />
            </ToggleButton>
          </ToggleButtonGroup>
        )}
        <MaximizeButton metric={metric} onMaximize={actions.maximize} />
        <WidgetMenu metric={metric} actions={actions} />
      </Stack>
    </Stack>
  );
}
