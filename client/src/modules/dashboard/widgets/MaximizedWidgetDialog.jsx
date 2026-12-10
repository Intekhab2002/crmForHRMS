import { Box, Dialog, IconButton, Tooltip } from "@mui/material";
import CloseFullscreenRoundedIcon from "@mui/icons-material/CloseFullscreenRounded";

import DashboardWidget from "./DashboardWidget";

/**
 * Grafana-style "view panel": the widget enlarged to most of the screen,
 * with the same view toggle, drill-down and downloads. Esc or the restore
 * button returns to the dashboard.
 */
export default function MaximizedWidgetDialog({ metric, onClose }) {
  return (
    <Dialog
      open={Boolean(metric)}
      onClose={onClose}
      fullWidth
      maxWidth="xl"
      aria-label={metric ? `${metric.label} (maximized)` : undefined}
      slotProps={{ paper: { sx: { height: "min(88vh, 960px)", borderRadius: 3, overflow: "hidden" } } }}
    >
      {metric && (
        <Box sx={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, px: 1.5, pb: 1.5, pt: 0.5 }}>
          <Box sx={{ display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>
            <Tooltip title="Restore (Esc)">
              <IconButton onClick={onClose} aria-label="Restore dashboard view" size="small">
                <CloseFullscreenRoundedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
          <Box sx={{ display: "flex", flex: 1, minHeight: 0 }}>
            <DashboardWidget metric={metric} maximized />
          </Box>
        </Box>
      )}
    </Dialog>
  );
}
