import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router";

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  FormControl,
  Grid,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";

import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";
import RestartAltOutlinedIcon from "@mui/icons-material/RestartAltOutlined";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";

import { roleService } from "../services/role.service";
import { useNotification } from "../../../components/feedback";
import ConfirmationDialog from "../../../components/feedback/ConfirmationDialog";
import ScrollPanel from "../../../components/layout/ScrollPanel";
import { visuallyHidden } from "../../../utils/visuallyHidden";

import PermissionGroupCard from "./PermissionGroupCard";

import {
  PERMISSION_STATUS_FILTER,
  filterPermissions,
  groupPermissions,
  normalizePermission,
  getPermissionResourceLabel,
} from "../utils/permissionGrouping";

/** Delay before announcing a new result count, so typing is not interrupted. */
const ANNOUNCE_DELAY_MS = 600;

function normalizeMatrix(response) {
  const data = response?.data ?? response ?? [];
  return Array.isArray(data) ? data : [];
}

function getErrorMessage(error) {
  return (
    error?.response?.data?.message ??
    error?.response?.data?.error?.message ??
    error?.message ??
    "Unable to complete the request."
  );
}

function getAssignedIds(permissions) {
  return permissions
    .filter((permission) => permission.assigned)
    .map((permission) => permission.id)
    .sort();
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Permission editor for one role. Rendered by the nested route
 * /roles/:roleId/permissions; the page owns the title and navigation.
 *
 * Leaving with unsaved changes (Back, breadcrumb, sidebar, browser Back) is
 * intercepted by the router's navigation blocker and confirmed first;
 * reloading or closing the tab triggers the browser's own warning.
 */
export default function RolePermissionMatrix({
  roleId,
  roleLabel = "this role",
  canEdit = false,
}) {
  const notification = useNotification();
  const bodyRef = useRef(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [permissions, setPermissions] = useState([]);
  const [initialAssignedIds, setInitialAssignedIds] = useState([]);

  const [searchInput, setSearchInput] = useState("");
  const [resourceFilter, setResourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState(
    PERMISSION_STATUS_FILTER.ALL,
  );
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    if (!roleId) {
      return undefined;
    }

    let cancelled = false;

    async function loadMatrix() {
      setLoading(true);
      setLoadError("");
      setSearchInput("");
      setResourceFilter("all");
      setStatusFilter(PERMISSION_STATUS_FILTER.ALL);

      try {
        const response = await roleService.getPermissionMatrix(roleId);

        if (cancelled) return;

        const normalized = normalizeMatrix(response).map(normalizePermission);

        setPermissions(normalized);
        setInitialAssignedIds(getAssignedIds(normalized));
      } catch (error) {
        if (!cancelled) {
          setLoadError(getErrorMessage(error));
          setPermissions([]);
          setInitialAssignedIds([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadMatrix();

    return () => {
      cancelled = true;
    };
  }, [roleId, reloadKey]);

  // A new search or filter shows a new list: start it at the top.
  useEffect(() => {
    bodyRef.current?.scrollTo?.({ top: 0 });
  }, [searchInput, resourceFilter, statusFilter, roleId]);

  const initialAssignedSet = useMemo(
    () => new Set(initialAssignedIds),
    [initialAssignedIds],
  );

  /** Permissions whose state differs from what is saved. */
  const changedIds = useMemo(
    () =>
      new Set(
        permissions
          .filter(
            (permission) =>
              permission.assigned !== initialAssignedSet.has(permission.id),
          )
          .map((permission) => permission.id),
      ),
    [permissions, initialAssignedSet],
  );

  const changeCount = changedIds.size;
  const isDirty = changeCount > 0;
  const isReady = !loading && !loadError && permissions.length > 0;

  // In-app navigation away from this screen with unsaved changes waits for
  // confirmation (dialog below). Query-only changes on the same path pass.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && currentLocation.pathname !== nextLocation.pathname,
  );

  // Warn before leaving the page (reload, tab close) with unsaved changes.
  useEffect(() => {
    if (!isDirty) return undefined;

    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const resources = useMemo(() => {
    const uniqueResources = [
      ...new Set(permissions.map((permission) => permission.resource)),
    ];

    return uniqueResources.sort((a, b) => {
      if (a === "dashboard") return -1;
      if (b === "dashboard") return 1;

      return getPermissionResourceLabel(a).localeCompare(
        getPermissionResourceLabel(b),
      );
    });
  }, [permissions]);

  const assignedCount = useMemo(
    () => permissions.filter((permission) => permission.assigned).length,
    [permissions],
  );

  const filteredPermissions = useMemo(
    () =>
      filterPermissions(permissions, searchInput, resourceFilter, statusFilter),
    [permissions, searchInput, resourceFilter, statusFilter],
  );

  const visibleGroups = useMemo(
    () => groupPermissions(filteredPermissions),
    [filteredPermissions],
  );

  const isFiltered =
    searchInput.trim() !== "" ||
    resourceFilter !== "all" ||
    statusFilter !== PERMISSION_STATUS_FILTER.ALL;

  const resultSummary = isFiltered
    ? `Showing ${plural(filteredPermissions.length, "permission")} of ${permissions.length} in ${plural(visibleGroups.length, "group")}.`
    : `${plural(permissions.length, "permission")} in ${plural(visibleGroups.length, "group")}.`;

  // Screen readers hear the new result count once typing pauses.
  useEffect(() => {
    if (!isReady) return undefined;

    const timer = window.setTimeout(
      () => setAnnouncement(resultSummary),
      ANNOUNCE_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [isReady, resultSummary]);

  const handlePermissionChange = useCallback(
    (permissionId, checked) => {
      if (!canEdit || saving) return;

      setPermissions((current) =>
        current.map((permission) =>
          permission.id === permissionId
            ? { ...permission, assigned: checked }
            : permission,
        ),
      );
    },
    [canEdit, saving],
  );

  const handleReset = () => {
    if (!canEdit || saving) return;

    setPermissions((current) =>
      current.map((permission) => ({
        ...permission,
        assigned: initialAssignedSet.has(permission.id),
      })),
    );
  };

  const clearFilters = () => {
    setSearchInput("");
    setResourceFilter("all");
    setStatusFilter(PERMISSION_STATUS_FILTER.ALL);
  };

  const handleSave = async () => {
    if (!canEdit || !roleId || saving || !isDirty) return;

    setSaving(true);

    try {
      const permissionIds = getAssignedIds(permissions);

      const response = await roleService.replacePermissions(
        roleId,
        permissionIds,
      );

      setInitialAssignedIds(permissionIds);

      notification.success(
        response?.message ?? "Role permissions updated successfully.",
      );
    } catch (error) {
      notification.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const statusCounts = {
    [PERMISSION_STATUS_FILTER.ALL]: permissions.length,
    [PERMISSION_STATUS_FILTER.GRANTED]: assignedCount,
    [PERMISSION_STATUS_FILTER.NOT_GRANTED]: permissions.length - assignedCount,
  };

  const header = (
    <Stack spacing={2}>
      {/* The page's h1 names the role; this labels the editor section. */}
      <Typography variant="h6" component="h2" sx={visuallyHidden}>
        Permission list
      </Typography>

      {isReady && (
        <Stack
          direction={{ xs: "column", md: "row" }}
          spacing={1.5}
          alignItems={{ md: "center" }}
        >
          <TextField
            fullWidth
            size="small"
            type="search"
            label="Search permissions"
            placeholder="Name, description or code"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" aria-hidden="true" />
                  </InputAdornment>
                ),
                endAdornment: searchInput ? (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      edge="end"
                      aria-label="Clear search"
                      onClick={() => setSearchInput("")}
                    >
                      <ClearIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : null,
              },
            }}
          />

          <FormControl size="small" sx={{ minWidth: { xs: "100%", md: 200 } }}>
            <InputLabel id="permission-resource-filter-label">
              Resource
            </InputLabel>

            <Select
              labelId="permission-resource-filter-label"
              id="permission-resource-filter"
              value={resourceFilter}
              label="Resource"
              onChange={(event) => setResourceFilter(event.target.value)}
            >
              <MenuItem value="all">All resources</MenuItem>

              {resources.map((resource) => (
                <MenuItem key={resource} value={resource}>
                  {getPermissionResourceLabel(resource)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <ToggleButtonGroup
            exclusive
            size="small"
            color="primary"
            value={statusFilter}
            onChange={(_, value) => value && setStatusFilter(value)}
            aria-label="Show permissions"
            sx={{
              flexShrink: 0,
              width: { xs: "100%", md: "auto" },
              "& .MuiToggleButton-root": {
                flex: { xs: 1, md: "initial" },
                px: 1.5,
                textTransform: "none",
                whiteSpace: "nowrap",
              },
            }}
          >
            <ToggleButton value={PERMISSION_STATUS_FILTER.ALL}>
              All ({statusCounts.all})
            </ToggleButton>
            <ToggleButton value={PERMISSION_STATUS_FILTER.GRANTED}>
              Granted ({statusCounts.granted})
            </ToggleButton>
            <ToggleButton value={PERMISSION_STATUS_FILTER.NOT_GRANTED}>
              Not granted ({statusCounts["not-granted"]})
            </ToggleButton>
          </ToggleButtonGroup>
        </Stack>
      )}

      {isReady && (
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          spacing={1}
        >
          <Typography variant="body2" color="text.secondary">
            {resultSummary}
          </Typography>

          {isFiltered && (
            <Button size="small" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </Stack>
      )}

      {/* Polite, debounced announcement of the result count. */}
      <Box role="status" aria-live="polite" sx={visuallyHidden}>
        {announcement}
      </Box>
    </Stack>
  );

  const footer =
    canEdit && isReady ? (
      <Stack
        direction={{ xs: "column", sm: "row" }}
        justifyContent="space-between"
        alignItems={{ xs: "stretch", sm: "center" }}
        spacing={1}
      >
        <Typography
          variant="body2"
          fontWeight={isDirty ? 600 : 400}
          color={isDirty ? "warning.main" : "text.secondary"}
        >
          {isDirty
            ? `${plural(changeCount, "unsaved change")}`
            : `All changes saved · ${assignedCount} of ${permissions.length} granted`}
        </Typography>

        <Stack direction={{ xs: "column-reverse", sm: "row" }} spacing={1}>
          <Button
            variant="outlined"
            startIcon={<RestartAltOutlinedIcon />}
            onClick={handleReset}
            disabled={saving || !isDirty}
          >
            Undo changes
          </Button>

          <Button
            variant="contained"
            startIcon={
              saving ? (
                <CircularProgress
                  size={18}
                  color="inherit"
                  aria-hidden="true"
                />
              ) : (
                <SaveOutlinedIcon />
              )
            }
            onClick={handleSave}
            disabled={saving || !isDirty}
          >
            {saving ? "Saving…" : "Save permissions"}
          </Button>
        </Stack>
      </Stack>
    ) : null;

  let body;

  if (loading) {
    body = (
      <Box
        role="status"
        aria-live="polite"
        sx={{
          minHeight: 220,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 1.5,
        }}
      >
        <CircularProgress size={26} aria-hidden="true" />
        <Typography>Loading permissions…</Typography>
      </Box>
    );
  } else if (loadError) {
    body = (
      <Alert
        severity="error"
        action={
          <Button
            color="inherit"
            size="small"
            onClick={() => setReloadKey((current) => current + 1)}
          >
            Try again
          </Button>
        }
      >
        {loadError}
      </Alert>
    );
  } else if (permissions.length === 0) {
    body = <Alert severity="info">No permissions are available.</Alert>;
  } else if (visibleGroups.length === 0) {
    body = (
      <Alert
        severity="info"
        action={
          <Button color="inherit" size="small" onClick={clearFilters}>
            Clear filters
          </Button>
        }
      >
        No permissions match your search and filters.
      </Alert>
    );
  } else {
    body = (
      <Grid container spacing={2} alignItems="stretch">
        {visibleGroups.map(([resource, resourcePermissions]) => (
          <Grid
            key={resource}
            size={{ xs: 12, sm: 6, lg: 4 }}
            sx={{ display: "flex", minWidth: 0 }}
          >
            <PermissionGroupCard
              resource={resource}
              permissions={resourcePermissions}
              changedIds={changedIds}
              canEdit={canEdit}
              saving={saving}
              onPermissionChange={handlePermissionChange}
            />
          </Grid>
        ))}
      </Grid>
    );
  }

  return (
    <>
      <ScrollPanel
        ref={bodyRef}
        // Fits under the page header on short laptop screens (~680px);
        // shorter windows scroll the page instead.
        minHeight={360}
        header={header}
        footer={footer}
        bodyLabel={`Permissions for ${roleLabel}`}
        bodySx={saving ? { opacity: 0.7 } : undefined}
      >
        <Box aria-busy={saving || loading}>{body}</Box>
      </ScrollPanel>

      <ConfirmationDialog
        open={blocker.state === "blocked"}
        title="Discard unsaved changes?"
        message={`You have ${plural(changeCount, "unsaved change")} to the ${roleLabel} role's permissions. If you leave now, they will be lost.`}
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        confirmColor="warning"
        onCancel={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
      />
    </>
  );
}
