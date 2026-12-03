import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";

import {
  Button,
  Card,
  CardContent,
  LinearProgress,
  Stack,
  TextField,
} from "@mui/material";
import { useNotification } from "../../../components/feedback";
import ConfirmationDialog from "../../../components/feedback/ConfirmationDialog";

import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import RestartAltOutlinedIcon from "@mui/icons-material/RestartAltOutlined";

import { useAuth } from "../../../context/useAuth";

import { PERMISSIONS } from "../../../config/permission.config";

import { SYSTEM_ROLE_CODES } from "../../../config/access.config";

import { roleService } from "../services/role.service";

import {
  isDeveloperRole,
  isSuperAdminRole,
  canManageRole,
} from "../roles.config";

import RoleTable from "../components/RoleTable";
// Secondary views load on demand so the initial page bundle stays small.
const RoleFormDialog = lazy(() => import("../components/RoleFormDialog"));
const RoleAssignedUsers = lazy(() => import("../components/RoleAssignedUsers"));
import PageHeader from "../../../components/page/PageHeader";
import {
  EMPTY_PAGINATION,
  getListRows,
  getPaginationMeta,
} from "../../../utils/pagination";

import { rememberRoleListSearch } from "../utils/roleListLocation";

const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_OPTIONS = [20, 50, 100];

/** Positive integer from a query parameter, or the fallback. */
function readPositiveInt(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

// Card that fills the remaining page height so the grid can grow with it.
const FILL_SX = {
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
};

function getErrorMessage(error) {
  return (
    error?.response?.data?.message ??
    error?.response?.data?.error?.message ??
    error?.message ??
    "Unable to complete the request."
  );
}

export default function RoleManagementPage() {
  const { roles: currentRoles, hasPermission } = useAuth();

  const { success: notifySuccess, error: notifyError } = useNotification();

  const [roleToDeactivate, setRoleToDeactivate] = useState(null);
  const [roleToDelete, setRoleToDelete] = useState(null);

  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const currentUserIsDeveloper =
    currentRoles?.some(
      (role) =>
        (typeof role === "string" ? role : role?.code) ===
        SYSTEM_ROLE_CODES.DEVELOPER,
    ) ?? false;

  const canRead = hasPermission(PERMISSIONS.ROLE_READ);

  const canCreate = hasPermission(PERMISSIONS.ROLE_CREATE);

  const canUpdate = hasPermission(PERMISSIONS.ROLE_UPDATE);

  const canDelete = hasPermission(PERMISSIONS.ROLE_DELETE);

  /*
   * Page, page size and search live in the URL (?page=2&limit=50&search=x),
   * so the view survives reloads, can be shared, and is restored when coming
   * back from a nested screen such as /roles/:roleId/permissions.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const search = (searchParams.get("search") ?? "").trim();
  const limitParam = readPositiveInt(
    searchParams.get("limit"),
    DEFAULT_PAGE_SIZE,
  );
  const paginationModel = {
    page: readPositiveInt(searchParams.get("page"), 1) - 1,
    pageSize: PAGE_SIZE_OPTIONS.includes(limitParam)
      ? limitParam
      : DEFAULT_PAGE_SIZE,
  };

  const updateListParams = ({ page, pageSize, search: nextSearch }) => {
    const next = new URLSearchParams();
    if (page > 0) next.set("page", String(page + 1));
    if (pageSize !== DEFAULT_PAGE_SIZE) next.set("limit", String(pageSize));
    if (nextSearch) next.set("search", nextSearch);
    // Replace: paging and searching should not fill the Back history.
    setSearchParams(next, { replace: true });
  };

  const setPaginationModel = (model) =>
    updateListParams({ page: model.page, pageSize: model.pageSize, search });

  // Remember the list view for screens nested under /roles.
  useEffect(() => {
    rememberRoleListSearch(location.search);
  }, [location.search]);

  const [searchInput, setSearchInput] = useState(search);

  const [requestVersion, setRequestVersion] = useState(0);

  const [rolesRequest, setRolesRequest] = useState({
    requestKey: null,
    paramsKey: null,
    roles: [],
    pagination: EMPTY_PAGINATION,
  });

  const paramsKey = JSON.stringify({
    canRead,
    page: paginationModel.page + 1,
    limit: paginationModel.pageSize,
    search,
  });

  const requestKey = JSON.stringify([paramsKey, requestVersion]);

  const hasCurrentParams = rolesRequest.paramsKey === paramsKey;

  const roles = canRead && hasCurrentParams ? rolesRequest.roles : [];

  // Keep the last known total while the next page loads; resetting it to 0
  // would make the grid treat the requested page as out of range.
  const pagination = rolesRequest.pagination;

  const loading = canRead && rolesRequest.requestKey !== requestKey;

  const [formOpen, setFormOpen] = useState(false);

  const [editingRole, setEditingRole] = useState(null);

  // Mount the lazy form dialog after its first open, then keep it mounted.
  const [formRequested, setFormRequested] = useState(false);

  /**
   * aria-label of the table button to focus when the list shows again: the
   * one that opened the users view, or the Permissions button of the role
   * whose nested permissions screen we are returning from.
   */
  const returnFocusLabel = useRef(location.state?.focusAction ?? null);

  const [usersRole, setUsersRole] = useState(null);

  const loadRoles = () => {
    setRequestVersion((current) => current + 1);
  };

  useEffect(() => {
    if (!canRead) {
      return undefined;
    }

    let active = true;

    const fetchRoles = async () => {
      try {
        const response = await roleService.list({
          page: paginationModel.page + 1,
          limit: paginationModel.pageSize,
          search: search || undefined,
          isSystem: undefined,
        });

        if (!active) return;

        setRolesRequest({
          requestKey,
          paramsKey,
          // The server already excludes the Developer role (rows and total).
          roles: getListRows(response).filter((role) => !isDeveloperRole(role)),
          pagination: getPaginationMeta(response, {
            limit: paginationModel.pageSize,
          }),
        });
      } catch (requestError) {
        if (!active) return;

        setRolesRequest((current) => ({
          requestKey,
          paramsKey,
          roles: [],
          pagination: current.pagination ?? EMPTY_PAGINATION,
        }));

        notifyError(getErrorMessage(requestError));
      }
    };

    void fetchRoles();

    return () => {
      active = false;
    };
  }, [
    canRead,
    paginationModel.page,
    paginationModel.pageSize,
    search,
    requestKey,
    paramsKey,
    notifyError,
  ]);

  const handleSearch = () => {
    updateListParams({
      page: 0,
      pageSize: paginationModel.pageSize,
      search: searchInput.trim(),
    });
  };

  const handleReset = () => {
    setSearchInput("");
    updateListParams({ page: 0, pageSize: DEFAULT_PAGE_SIZE, search: "" });
  };

  const handleCreate = () => {
    if (!canCreate) {
      return;
    }

    setEditingRole(null);
    setFormRequested(true);
    setFormOpen(true);
  };

  const handleEdit = (role) => {
    if (!canUpdate) {
      return;
    }

    if (!canManageRole(role, currentUserIsDeveloper)) {
      return;
    }

    setEditingRole(role);
    setFormRequested(true);
    setFormOpen(true);
  };
  const handleSave = async (payload) => {
    if (editingRole) {
      await roleService.update(editingRole.id, payload);
      notifySuccess("Role updated successfully.");
    } else {
      await roleService.create(payload);
      notifySuccess("Role created successfully.");
    }

    setFormOpen(false);
    setEditingRole(null);

    loadRoles();
  };

  const handleDelete = (role) => {
    if (!canDelete || !canManageRole(role, currentUserIsDeveloper)) {
      return;
    }

    if (isDeveloperRole(role) || isSuperAdminRole(role)) {
      return;
    }

    setRoleToDelete(role);
  };

  const applyRoleStatusChange = async (role, nextIsActive) => {
    if (!canUpdate || updatingStatus) {
      return;
    }

    if (!canManageRole(role, currentUserIsDeveloper)) {
      return;
    }

    // System roles must not be deactivated through normal role management.
    if (!nextIsActive && (isDeveloperRole(role) || isSuperAdminRole(role))) {
      notifyError("This system role cannot be deactivated.");
      return;
    }

    setUpdatingStatus(true);

    try {
      await roleService.update(role.id, {
        isActive: nextIsActive,
      });

      notifySuccess(
        nextIsActive
          ? "Role activated successfully."
          : "Role deactivated successfully.",
      );

      setRoleToDeactivate(null);
      loadRoles();
    } catch (requestError) {
      notifyError(getErrorMessage(requestError));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleStatusChange = (role) => {
    if (!canUpdate || !canManageRole(role, currentUserIsDeveloper)) {
      return;
    }

    if (isDeveloperRole(role) || isSuperAdminRole(role)) {
      notifyError("This system role cannot be deactivated.");
      return;
    }

    if (role.is_active) {
      setRoleToDeactivate(role);
      return;
    }

    // Reactivation does not require a blocking/deactivation confirmation.
    void applyRoleStatusChange(role, true);
  };

  const handleConfirmDeactivate = async () => {
    if (!roleToDeactivate || updatingStatus) {
      return;
    }

    await applyRoleStatusChange(roleToDeactivate, false);
  };

  const handleConfirmDelete = async () => {
    if (!roleToDelete || deleting) {
      return;
    }

    setDeleting(true);

    try {
      await roleService.remove(roleToDelete.id);

      notifySuccess("Role deleted successfully.");
      setRoleToDelete(null);

      loadRoles();
    } catch (requestError) {
      notifyError(getErrorMessage(requestError));
    } finally {
      setDeleting(false);
    }
  };

  const handleUsers = (role) => {
    returnFocusLabel.current = `Users assigned to ${role.name ?? role.code}`;
    setUsersRole(role);
  };

  const hasSearch = Boolean(search);

  const showList = !usersRole;

  // When a detail view closes, return focus to the button that opened it
  // (WCAG 2.4.3), instead of dropping it to the top of the document. The
  // table re-mounts lazily, so wait a few frames for the button to appear.
  useEffect(() => {
    if (!showList || !returnFocusLabel.current) return undefined;

    const label = returnFocusLabel.current;
    returnFocusLabel.current = null;
    let frame = 0;
    let handle;

    const tryFocus = () => {
      const target = document.querySelector(
        `[aria-label="${CSS.escape(label)}"]`,
      );
      if (target) {
        target.focus();
      } else if (frame < 60) {
        frame += 1;
        handle = window.requestAnimationFrame(tryFocus);
      }
    };

    handle = window.requestAnimationFrame(tryFocus);
    return () => window.cancelAnimationFrame(handle);
  }, [showList]);

  return (
    <Stack spacing={3} sx={{ flex: 1, minHeight: 0 }}>
      <PageHeader
        title="Role Management"
        description="Manage roles, permissions and assigned users."
        actions={
          showList && canCreate ? (
            <Button
              variant="contained"
              startIcon={<AddOutlinedIcon />}
              onClick={handleCreate}
              sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
            >
              Create role
            </Button>
          ) : null
        }
      />

      {usersRole ? (
        <Suspense
          fallback={<LinearProgress aria-label="Loading assigned users" />}
        >
          <RoleAssignedUsers
            role={usersRole}
            open
            onClose={() => setUsersRole(null)}
          />
        </Suspense>
      ) : (
        <Card sx={FILL_SX}>
          <CardContent sx={FILL_SX}>
            <Stack spacing={2} sx={{ flex: 1, minHeight: 0 }}>
              <Stack
                component="form"
                role="search"
                aria-label="Filter roles"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleSearch();
                }}
                direction={{
                  xs: "column",
                  md: "row",
                }}
                spacing={1.5}
                alignItems={{ md: "center" }}
              >
                <TextField
                  fullWidth
                  size="small"
                  label="Search roles"
                  placeholder="Role name or code"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                />

                <Button type="submit" variant="outlined" sx={{ flexShrink: 0 }}>
                  Search
                </Button>

                <Button
                  variant="text"
                  startIcon={<RestartAltOutlinedIcon />}
                  disabled={!hasSearch && !searchInput}
                  onClick={handleReset}
                  sx={{ flexShrink: 0 }}
                >
                  Reset
                </Button>
              </Stack>

              <RoleTable
                roles={roles}
                loading={loading}
                pagination={pagination}
                paginationModel={paginationModel}
                onPaginationModelChange={setPaginationModel}
                onEdit={handleEdit}
                onDelete={handleDelete}
                onUsers={handleUsers}
                canUpdate={canUpdate}
                canDelete={canDelete}
                currentUserIsDeveloper={currentUserIsDeveloper}
                onStatusChange={handleStatusChange}
              />
            </Stack>
          </CardContent>
        </Card>
      )}

      {formRequested ? (
        <Suspense fallback={null}>
          <RoleFormDialog
            open={formOpen}
            onClose={() => {
              setFormOpen(false);
              setEditingRole(null);
            }}
            onSubmit={handleSave}
            role={editingRole}
            canEdit={
              editingRole
                ? canUpdate &&
                  canManageRole(editingRole, currentUserIsDeveloper)
                : canCreate
            }
          />
        </Suspense>
      ) : null}

      <ConfirmationDialog
        open={Boolean(roleToDeactivate)}
        title="Deactivate Role"
        message={
          roleToDeactivate
            ? `Deactivate "${roleToDeactivate.name}"? An inactive role cannot be assigned to users. The server will reject deactivation while users are still assigned to this role.`
            : "Deactivate this role?"
        }
        confirmLabel="Deactivate"
        confirmColor="warning"
        loading={updatingStatus}
        onCancel={() => {
          if (!updatingStatus) {
            setRoleToDeactivate(null);
          }
        }}
        onConfirm={handleConfirmDeactivate}
      />

      <ConfirmationDialog
        open={Boolean(roleToDelete)}
        title="Delete Role"
        message={
          roleToDelete
            ? `Permanently delete the role "${roleToDelete.name}"? Roles assigned to users cannot be deleted. Reassign users before retrying.`
            : "Permanently delete this role?"
        }
        confirmLabel="Delete Role"
        confirmColor="error"
        loading={deleting}
        onCancel={() => {
          if (!deleting) {
            setRoleToDelete(null);
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </Stack>
  );
}
