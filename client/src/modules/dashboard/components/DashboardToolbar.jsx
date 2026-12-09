import { useState } from "react";
import { Alert, Button, Stack, Typography } from "@mui/material";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import RestartAltRoundedIcon from "@mui/icons-material/RestartAltRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import WidgetsOutlinedIcon from "@mui/icons-material/WidgetsOutlined";

import DashboardCustomizeMenu from "./DashboardCustomizeMenu";

function subtitle({ generatedAt, saving, refreshing }) {
  const parts = [generatedAt ? `Updated ${new Date(generatedAt).toLocaleString()}` : "Loading dashboard"];
  if (refreshing) parts.push("Refreshing…");
  if (saving) parts.push("Saving layout…");
  return parts.join(" · ");
}

export default function DashboardToolbar({
  title,
  description,
  generatedAt,
  onRefresh,
  refreshing = false,
  layoutState,
  onToggleWidget,
  onReset,
}) {
  const [menuAnchor, setMenuAnchor] = useState(null);
  const { layout, saving, saveError, isCustomizing, startCustomization, finishCustomization } = layoutState;
  const widgets = layout?.widgets ?? [];

  const toggleCustomizing = () => {
    if (!isCustomizing) return startCustomization();
    setMenuAnchor(null);
    finishCustomization();
  };

  return (
    <Stack spacing={1.25} sx={{ minWidth: 0 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={2} flexWrap="wrap">
        <Stack sx={{ minWidth: 0 }}>
          <Typography variant="h5" fontWeight={800}>
            {title}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {description ? `${description} · ` : ""}
            {subtitle({ generatedAt, saving, refreshing })}
          </Typography>
        </Stack>

        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
          {isCustomizing && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<WidgetsOutlinedIcon />}
              onClick={(event) => setMenuAnchor(event.currentTarget)}
              disabled={!widgets.length}
            >
              Manage widgets
            </Button>
          )}
          <Button
            variant={isCustomizing ? "contained" : "outlined"}
            size="small"
            startIcon={isCustomizing ? <CheckRoundedIcon /> : <TuneRoundedIcon />}
            onClick={toggleCustomizing}
            disabled={!layout}
          >
            {isCustomizing ? "Done" : "Customize"}
          </Button>
          <Button
            variant="outlined"
            size="small"
            startIcon={<RefreshRoundedIcon />}
            onClick={onRefresh}
            disabled={refreshing}
          >
            Refresh
          </Button>
          {isCustomizing && (
            <Button
              variant="text"
              size="small"
              color="inherit"
              startIcon={<RestartAltRoundedIcon />}
              onClick={onReset}
              disabled={saving}
            >
              Reset to default
            </Button>
          )}
        </Stack>
      </Stack>

      {isCustomizing && (
        <Alert severity="info" variant="outlined">
          Drag cards by their handle and resize them from a bottom corner. Use “Manage widgets” to
          show or hide cards. Changes are saved automatically.
        </Alert>
      )}

      {saveError && (
        <Alert severity="warning" variant="outlined">
          {saveError}
        </Alert>
      )}

      <DashboardCustomizeMenu
        anchorEl={menuAnchor}
        onClose={() => setMenuAnchor(null)}
        widgets={widgets}
        onToggle={onToggleWidget}
      />
    </Stack>
  );
}
