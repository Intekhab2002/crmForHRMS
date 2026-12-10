import { useState } from "react";
import { Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from "@mui/material";
import GridOnOutlinedIcon from "@mui/icons-material/GridOnOutlined";
import MoreVertRoundedIcon from "@mui/icons-material/MoreVertRounded";
import OpenInFullRoundedIcon from "@mui/icons-material/OpenInFullRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import PictureAsPdfOutlinedIcon from "@mui/icons-material/PictureAsPdfOutlined";

/** Menu entries in display order; `group` separates navigation from downloads. */
const ITEMS = [
  { key: "openTickets", label: "View tickets", Icon: OpenInNewRoundedIcon, group: "view" },
  { key: "maximize", label: "Maximize", Icon: OpenInFullRoundedIcon, group: "view" },
  { key: "exportPdf", label: "Download PDF", Icon: PictureAsPdfOutlinedIcon, group: "download" },
  { key: "exportExcel", label: "Download Excel", Icon: GridOnOutlinedIcon, group: "download" },
];

/** Toolbar icons share this size so every widget header lines up. */
const WIDGET_ICON_SX = { width: 28, height: 28, color: "text.secondary", "&:hover": { color: "primary.main" } };

/** Grafana-style "maximize" shortcut shown next to the menu on charts and tables. */
export function MaximizeButton({ metric, onMaximize }) {
  if (!onMaximize) return null;
  return (
    <Tooltip title="Maximize">
      <IconButton size="small" onClick={onMaximize} aria-label={`Maximize ${metric.label}`} sx={WIDGET_ICON_SX}>
        <OpenInFullRoundedIcon sx={{ fontSize: 17 }} />
      </IconButton>
    </Tooltip>
  );
}

/**
 * The widget's ⋮ menu: view tickets, maximize, download as PDF or Excel.
 * Only the actions the widget offers are listed (see useWidgetActions).
 */
export default function WidgetMenu({ metric, actions }) {
  const [anchorEl, setAnchorEl] = useState(null);
  const items = ITEMS.filter((item) => actions[item.key]);
  if (!items.length) return null;

  const run = (action) => {
    setAnchorEl(null);
    action();
  };

  return (
    <>
      <Tooltip title="More actions">
        <IconButton
          size="small"
          onClick={(event) => setAnchorEl(event.currentTarget)}
          aria-label={`Actions for ${metric.label}`}
          aria-haspopup="menu"
          aria-expanded={Boolean(anchorEl)}
          sx={WIDGET_ICON_SX}
        >
          <MoreVertRoundedIcon fontSize="small" />
        </IconButton>
      </Tooltip>

      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { sx: { minWidth: 200 } } }}
      >
        {items.flatMap((item, index) => [
          index > 0 && items[index - 1].group !== item.group ? <Divider key={`${item.key}-divider`} /> : null,
          <MenuItem key={item.key} onClick={() => run(actions[item.key])}>
            <ListItemIcon>
              <item.Icon fontSize="small" />
            </ListItemIcon>
            <ListItemText>{item.label}</ListItemText>
          </MenuItem>,
        ])}
      </Menu>
    </>
  );
}
