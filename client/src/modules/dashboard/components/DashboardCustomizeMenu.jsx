import { Checkbox, ListItemText, ListSubheader, Menu, MenuItem } from "@mui/material";

/** Show/hide widgets. Labels come from the server with the layout. */
export default function DashboardCustomizeMenu({ anchorEl, onClose, widgets = [], onToggle }) {
  const shown = widgets.filter((widget) => widget.visible !== false);
  const hidden = widgets.filter((widget) => widget.visible === false);

  const item = (widget) => (
    <MenuItem key={widget.id} dense onClick={() => onToggle?.(widget.id)}>
      <Checkbox edge="start" size="small" checked={widget.visible !== false} tabIndex={-1} disableRipple />
      <ListItemText primary={widget.label ?? widget.id} />
    </MenuItem>
  );

  return (
    <Menu
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}
      onClose={onClose}
      slotProps={{ paper: { sx: { minWidth: 280, maxHeight: 480 } } }}
    >
      <ListSubheader>On this dashboard ({shown.length})</ListSubheader>
      {shown.map(item)}
      {hidden.length > 0 && <ListSubheader>Available ({hidden.length})</ListSubheader>}
      {hidden.map(item)}
    </Menu>
  );
}
