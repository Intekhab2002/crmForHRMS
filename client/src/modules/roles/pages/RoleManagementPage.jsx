import { Suspense, lazy, useEffect, useState } from "react";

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
const RolePermissionMatrix = lazy(
  () => import("../components/RolePermissionMatrix"),
);
const RoleAssignedUsers = lazy(() => import("../components/RoleAssignedUsers"));
import PageHeader from "../../../components/page/PageHeader";
import {
  EMPTY_PAGINATION,
  getListRows,
  getPaginationMeta,
} from "../../../utils/pagination";

const DEFAULT_PAGE_SIZE = 20;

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

  const [searchInput, setSearchInput] = useState("");

  const [search, setSearch] = useState("");

  const [requestVersion, setRequestVersion] = useState(0);

  const [rolesRequest, setRolesRequest] = useState({
    requestKey: null,
    paramsKey: null,
    roles: [],
    pagination: EMPTY_PAGINATION,
  });

  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: DEFAULT_PAGE_SIZE,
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

  const [matrixRole, setMatrixRole] = useState(null);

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
    setSearch(searchInput.trim());

    setPaginationModel((current) => ({
      ...current,
      page: 0,
    }));
  };

  const handleReset = () => {
    setSearchInput("");
    setSearch("");

    setPaginationModel({
      page: 0,
      pageSize: DEFAULT_PAGE_SIZE,
    });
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

  const handlePermissions = (role) => {
    if (!canUpdate) {
      return;
    }

    if (!canManageRole(role, currentUserIsDeveloper)) {
      return;
    }

    setMatrixRole(role);
    setUsersRole(null);
  };

  const handleUsers = (role) => {
    setUsersRole(role);
    setMatrixRole(null);
  };

  const hasSearch = Boolean(search);

  const showList = !matrixRole && !usersRole;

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

      {matrixRole ? (
        <Suspense
          fallback={<LinearProgress aria-label="Loading permissions" />}
        >
          <RolePermissionMatrix
            role={matrixRole}
            open
            onClose={() => setMatrixRole(null)}
            canEdit={
              canUpdate && canManageRole(matrixRole, currentUserIsDeveloper)
            }
          />
        </Suspense>
      ) : usersRole ? (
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
                onPermissions={handlePermissions}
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
