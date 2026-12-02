import { useState } from "react";
import {
  AppBar,
  Box,
  Button,
  Drawer,
  IconButton,
  Toolbar,
  Typography,
  useMediaQuery,
} from "@mui/material";
import MenuOutlinedIcon from "@mui/icons-material/MenuOutlined";
import { Outlet, Link } from "react-router";
import { useTheme } from "@mui/material/styles";
import { PERMISSIONS } from "../../config/permission.config";

import { useAuth } from "../../context/useAuth";
import Sidebar from "../../components/navigation/Sidebar";
import PageViewport from "../../components/layout/PageViewport";

const DRAWER_WIDTH = 260;
const COLLAPSED_DRAWER_WIDTH = 72;

export default function DashboardLayout() {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up("md"));

  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);

  const { user, logout, hasPermission } = useAuth();

  const canCreateTicket = hasPermission(PERMISSIONS.TICKET_CREATE);

  const closeMobile = () => {
    setMobileOpen(false);
  };

  const desktopDrawerWidth = sidebarCollapsed
    ? COLLAPSED_DRAWER_WIDTH
    : DRAWER_WIDTH;

  return (
    <Box
      sx={{
        display: "flex",
        minHeight: "100vh",
        height: "100dvh",
        overflow: "hidden",
      }}
    >
      <AppBar
        position="fixed"
        sx={{
          width: {
            md: `calc(100% - ${desktopDrawerWidth}px)`,
          },
          ml: {
            md: `${desktopDrawerWidth}px`,
          },
          transition: (themeValue) =>
            themeValue.transitions.create(["width", "margin"], {
              duration: themeValue.transitions.duration.standard,
            }),
        }}
      >
        <Toolbar>
          {!desktop ? (
            <IconButton
              color="inherit"
              onClick={() => setMobileOpen(true)}
              sx={{ mr: 1 }}
              aria-label="Open navigation"
            >
              <MenuOutlinedIcon />
            </IconButton>
          ) : null}

          <Typography
            variant="h6"
            component="div"
            fontWeight={700}
            sx={{ flexGrow: 1 }}
          >
            CRM for HRMS
          </Typography>

          {canCreateTicket ? (
            <Button
              component={Link}
              to="/tickets/create"
              color="inherit"
              variant="outlined"
              size="small"
              sx={{
                mr: 2,
                whiteSpace: "nowrap",
              }}
            >
              Create Ticket
            </Button>
          ) : null}

          <Typography
            sx={{
              mr: 2,
              display: {
                xs: "none",
                sm: "block",
              },
            }}
          >
            {user?.username ?? user?.email}
          </Typography>

          <Button color="inherit" onClick={logout}>
            Logout
          </Button>
        </Toolbar>
      </AppBar>

      <Box
        component="nav"
        sx={{
          width: {
            md: desktopDrawerWidth,
          },
          flexShrink: {
            md: 0,
          },
          transition: (themeValue) =>
            themeValue.transitions.create("width", {
              duration: themeValue.transitions.duration.standard,
            }),
        }}
      >
        {desktop ? (
          <Drawer
            variant="permanent"
            open
            sx={{
              width: desktopDrawerWidth,
              flexShrink: 0,
              "& .MuiDrawer-paper": {
                width: desktopDrawerWidth,
                boxSizing: "border-box",
                overflowX: "hidden",
                transition: (themeValue) =>
                  themeValue.transitions.create("width", {
                    duration: themeValue.transitions.duration.standard,
                  }),
              },
            }}
          >
            <Sidebar
              collapsed={sidebarCollapsed}
              onToggle={() => setSidebarCollapsed((current) => !current)}
            />
          </Drawer>
        ) : (
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={closeMobile}
            ModalProps={{
              keepMounted: true,
            }}
            sx={{
              "& .MuiDrawer-paper": {
                width: DRAWER_WIDTH,
                boxSizing: "border-box",
              },
            }}
          >
            <Sidebar onNavigate={closeMobile} />
          </Drawer>
        )}
      </Box>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          minWidth: 0,
          minHeight: 0,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <Toolbar />

        <PageViewport>
          <Outlet />
        </PageViewport>
      </Box>
    </Box>
  );
}
