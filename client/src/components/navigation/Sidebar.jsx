import {  useMemo, useState } from "react";
import {
  Box,
  Collapse,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Toolbar,
  Tooltip,
  Typography,
} from "@mui/material";

import ChevronLeftOutlinedIcon from "@mui/icons-material/ChevronLeftOutlined";
import ChevronRightOutlinedIcon from "@mui/icons-material/ChevronRightOutlined";
import ExpandLessOutlinedIcon from "@mui/icons-material/ExpandLessOutlined";
import ExpandMoreOutlinedIcon from "@mui/icons-material/ExpandMoreOutlined";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import PeopleOutlinedIcon from "@mui/icons-material/PeopleOutlined";
import ConfirmationNumberOutlinedIcon from "@mui/icons-material/ConfirmationNumberOutlined";
import DynamicFormOutlinedIcon from "@mui/icons-material/DynamicFormOutlined";
import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import TuneOutlinedIcon from "@mui/icons-material/TuneOutlined";
import TimerOutlinedIcon from "@mui/icons-material/TimerOutlined";
import PolicyOutlinedIcon from "@mui/icons-material/PolicyOutlined";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import SummarizeOutlinedIcon from "@mui/icons-material/SummarizeOutlined";
import ContactsOutlinedIcon from "@mui/icons-material/ContactsOutlined";

import { Link, useLocation } from "react-router";

import { useAuth } from "../../context/useAuth";
import { useAppConfig } from "../../context/useAppConfig";

const ICONS = Object.freeze({
  dashboard: DashboardOutlinedIcon,
  users: PeopleOutlinedIcon,
  tickets: ConfirmationNumberOutlinedIcon,
  formConfiguration: DynamicFormOutlinedIcon,
  roles: AdminPanelSettingsOutlinedIcon,
  options: TuneOutlinedIcon,
  sla: TimerOutlinedIcon,
  slaPolicies: PolicyOutlinedIcon,
  slaCalendars: CalendarMonthOutlinedIcon,
  reports: SummarizeOutlinedIcon,
  contacts: ContactsOutlinedIcon,
});

function hasActiveDescendant(item, pathname) {
  return (item.children ?? []).some(
    (child) =>
      pathname === child.path ||
      pathname.startsWith(`${child.path}/`) ||
      hasActiveDescendant(child, pathname),
  );
}

function filterNavigationItems(items, hasAllPermissions) {
  return items
    .filter((item) => hasAllPermissions(item.permissions ?? []))
    .map((item) => ({
      ...item,
      children: filterNavigationItems(item.children ?? [], hasAllPermissions),
    }));
}

function isPathActive(pathname, path) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Flattens a navigation tree into rows with their nesting depth. */
function flattenNavigation(items, depth = 0) {
  return items.flatMap((item) => [
    { item, depth },
    ...flattenNavigation(item.children ?? [], depth + 1),
  ]);
}

/**
 * Collapsed-sidebar entry for an item with children.
 *
 * The icon button opens a flyout menu listing every nested route (children
 * and deeper levels). MUI Menu provides keyboard support (Enter/Space to open,
 * arrow keys to move, Escape to close) and menu semantics for screen readers.
 */
function CollapsedNavigationMenu({ item, Icon, pathname, active, onNavigate }) {
  const [anchorEl, setAnchorEl] = useState(null);
  const open = Boolean(anchorEl);
  const menuId = `navigation-menu-${item.id}`;
  const rows = flattenNavigation(item.children ?? []);

  const close = () => setAnchorEl(null);

  return (
    <>
      <Tooltip title={open ? "" : item.label} placement="right" arrow>
        <ListItemButton
          aria-label={item.label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          selected={active}
          onClick={(event) => setAnchorEl(event.currentTarget)}
          sx={{
            mx: 0.5,
            mb: 0.5,
            minHeight: 44,
            borderRadius: 1.5,
            justifyContent: "center",
            px: 1,
          }}
        >
          <ListItemIcon sx={{ minWidth: 0, justifyContent: "center" }}>
            {Icon ? <Icon /> : null}
          </ListItemIcon>
        </ListItemButton>
      </Tooltip>

      <Menu
        id={menuId}
        anchorEl={anchorEl}
        open={open}
        onClose={close}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{
          list: { "aria-label": item.label, dense: true },
          paper: { sx: { minWidth: 220, ml: 0.5 } },
        }}
      >
        <ListSubheader sx={{ lineHeight: "36px", fontWeight: 700 }}>
          {item.label}
        </ListSubheader>

        {rows.map(({ item: child, depth }) => {
          const ChildIcon = ICONS[child.iconKey ?? child.icon];
          const indent = { pl: 2 + depth * 2 };

          // A nested group heading (it has its own children) is not a link,
          // matching the expanded sidebar where groups only toggle.
          if (child.children?.length) {
            return (
              <ListSubheader
                key={child.id}
                sx={{ ...indent, lineHeight: "32px", color: "text.secondary" }}
              >
                {child.label}
              </ListSubheader>
            );
          }

          const childActive = isPathActive(pathname, child.path);

          return (
            <MenuItem
              key={child.id}
              component={Link}
              to={child.path}
              selected={childActive}
              aria-current={childActive ? "page" : undefined}
              onClick={() => {
                close();
                onNavigate?.();
              }}
              sx={indent}
            >
              {ChildIcon ? (
                <ListItemIcon>
                  <ChildIcon fontSize="small" />
                </ListItemIcon>
              ) : null}
              <ListItemText>{child.label}</ListItemText>
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}

function NavigationItem({ item, pathname, collapsed, onNavigate, depth = 0 }) {
  const Icon = ICONS[item.iconKey ?? item.icon];
  const children = item.children ?? [];
  const hasChildren = children.length > 0;

  const selected =
    pathname === item.path || pathname.startsWith(`${item.path}/`);

  const descendantActive = hasActiveDescendant(item, pathname);

  const routeWantsOpen = selected || descendantActive;

  const [openOverride, setOpenOverride] = useState(null);

  const open = openOverride ?? routeWantsOpen;

  const handleToggle = () => {
    setOpenOverride((current) => {
      const currentOpen = current ?? routeWantsOpen;
      return !currentOpen;
    });
  };

  if (collapsed) {
    if (hasChildren) {
      return (
        <CollapsedNavigationMenu
          item={item}
          Icon={Icon}
          pathname={pathname}
          active={selected || descendantActive}
          onNavigate={onNavigate}
        />
      );
    }

    return (
      <Tooltip title={item.label} placement="right" arrow>
        <ListItemButton
          component={Link}
          to={item.path}
          selected={selected}
          onClick={onNavigate}
          sx={{
            mx: 0.5,
            mb: 0.5,
            minHeight: 44,
            borderRadius: 1.5,
            justifyContent: "center",
            px: 1,
          }}
        >
          <ListItemIcon
            sx={{
              minWidth: 0,
              justifyContent: "center",
            }}
          >
            {Icon ? <Icon /> : null}
          </ListItemIcon>
        </ListItemButton>
      </Tooltip>
    );
  }

  return (
    <>
      <ListItemButton
        component={hasChildren ? "button" : Link}
        to={hasChildren ? undefined : item.path}
        selected={selected || descendantActive}
        onClick={hasChildren ? handleToggle : onNavigate}
        aria-expanded={hasChildren ? open : undefined}
        aria-haspopup={hasChildren ? "true" : undefined}
        sx={{
          mx: depth === 0 ? 1 : 0,
          mb: 0.5,
          minHeight: 44,
          borderRadius: 1.5,
          px: 1.5,
          justifyContent: "flex-start",
          width: depth === 0 ? "auto" : "100%",
        }}
      >
        <ListItemIcon
          sx={{
            minWidth: depth === 0 ? 36 : 32,
            mr: depth === 0 ? 0.5 : 0,
            justifyContent: "center",
            color: "text.secondary",
          }}
        >
          {Icon ? <Icon fontSize={depth === 0 ? "medium" : "small"} /> : null}
        </ListItemIcon>

        <ListItemText
          primary={item.label}
          primaryTypographyProps={{ noWrap: true }}
          sx={{
            pl: 0,
          }}
        />

        {hasChildren ? (
          open ? (
            <ExpandLessOutlinedIcon fontSize="small" />
          ) : (
            <ExpandMoreOutlinedIcon fontSize="small" />
          )
        ) : null}
      </ListItemButton>

      {hasChildren ? (
        <Collapse in={open} timeout="auto" unmountOnExit>
          <List
            disablePadding
            component="div"
            sx={{
              pl: 2.5,
              pr: 1,
            }}
          >
            {children.map((child) => (
              <NavigationItem
                key={child.id}
                item={child}
                pathname={pathname}
                collapsed={false}
                onNavigate={onNavigate}
                depth={depth + 1}
              />
            ))}
          </List>
        </Collapse>
      ) : null}
    </>
  );
}

export default function Sidebar({ onNavigate, collapsed = false, onToggle }) {
  const location = useLocation();
  const { hasAllPermissions } = useAuth();
  const { navigation } = useAppConfig();

  const visibleItems = useMemo(
    () => filterNavigationItems(navigation.app, hasAllPermissions),
    [navigation.app, hasAllPermissions],
  );

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <Toolbar
        sx={{
          minHeight: 64,
          px: collapsed ? 1 : 2,
          justifyContent: collapsed ? "center" : "space-between",
          flexShrink: 0,
        }}
      >
        {collapsed ? (
          <Tooltip title="Expand navigation" placement="right" arrow>
            <IconButton
              onClick={onToggle}
              aria-label="Expand navigation"
              size="small"
            >
              <ChevronRightOutlinedIcon />
            </IconButton>
          </Tooltip>
        ) : (
          <>
            <Typography
              fontWeight={800}
              noWrap
              sx={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              CRM for HRMS
            </Typography>

            {onToggle ? (
              <Tooltip title="Collapse navigation" placement="right" arrow>
                <IconButton
                  onClick={onToggle}
                  aria-label="Collapse navigation"
                  size="small"
                >
                  <ChevronLeftOutlinedIcon />
                </IconButton>
              </Tooltip>
            ) : null}
          </>
        )}
      </Toolbar>

      <List
        disablePadding
        sx={{
          px: collapsed ? 0.75 : 0,
          pb: 1,
          overflowY: "auto",
          overflowX: "hidden",
          minHeight: 0,
        }}
      >
        {visibleItems.map((item) => (
          // Each entry is an <li> so the <ul> only contains list items.
          <ListItem
            key={`${item.id}-${location.pathname}`}
            disablePadding
            sx={{ display: "block" }}
          >
            <NavigationItem
              item={item}
              pathname={location.pathname}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          </ListItem>
        ))}
      </List>
    </Box>
  );
}
