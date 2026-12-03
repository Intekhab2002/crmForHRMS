import { useMemo } from "react";
import { Link as RouterLink } from "react-router";
import { Box, Chip, IconButton, Tooltip } from "@mui/material";
import { useEventCallback } from "@mui/material/utils";

import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutline";
import PeopleOutlinedIcon from "@mui/icons-material/PeopleOutlined";
import SecurityOutlinedIcon from "@mui/icons-material/SecurityOutlined";

import BlockOutlinedIcon from "@mui/icons-material/BlockOutlined";
import CheckCircleOutlineOutlinedIcon from "@mui/icons-material/CheckCircleOutlineOutlined";

import {
  ROLE_ROUTES,
  canManageRole,
  isDeveloperRole,
  isSuperAdminRole,
  permissionsActionLabel,
} from "../roles.config";
// Imported by path (not the barrel) so the DataGrid bundle stays lazy.
import LazyAppDataGrid from "../../../components/data-grid/LazyAppDataGrid";

function StatusChip({ active }) {
  return (
    <Chip
      size="small"
      label={active ? "Active" : "Inactive"}
      color={active ? "success" : "default"}
      variant="outlined"
    />
  );
}

export default function RoleTable({
  roles,
  loading,
  pagination,
  paginationModel,
  onPaginationModelChange,
  onEdit: onEditProp,
  onDelete: onDeleteProp,
  onStatusChange: onStatusChangeProp,
  onUsers: onUsersProp,
  canUpdate = false,
  canDelete = false,
  currentUserIsDeveloper = false,
}) {
  // Stable identities so the memoized columns are not rebuilt every render.
  const onEdit = useEventCallback((row) => onEditProp?.(row));
  const onDelete = useEventCallback((row) => onDeleteProp?.(row));
  const onStatusChange = useEventCallback((row) => onStatusChangeProp?.(row));
  const onUsers = useEventCallback((row) => onUsersProp?.(row));

  const columns = useMemo(
    () => [
      {
        field: "name",
        headerName: "Role",
        flex: 1,
        minWidth: 180,
      },

      {
        field: "code",
        headerName: "Code",
        flex: 0.9,
        minWidth: 160,
      },

      {
        field: "description",
        headerName: "Description",
        flex: 1.5,
        minWidth: 220,
      },

      {
        field: "is_system",
        headerName: "Type",
        width: 120,

        renderCell: ({ value }) => (
          <Chip
            size="small"
            label={value ? "System" : "Custom"}
            variant="outlined"
          />
        ),
      },

      {
        field: "is_active",
        headerName: "Status",
        width: 120,

        renderCell: ({ value }) => <StatusChip active={value} />,
      },

      {
        field: "actions",
        headerName: "Actions",
        width: 220,
        sortable: false,
        filterable: false,
        disableColumnMenu: true,

        renderCell: ({ row }) => {
          const developer = isDeveloperRole(row);

          const superAdmin = isSuperAdminRole(row);

          /*
           * Developer is never exposed
           * as an ordinary role.
           */
          if (developer) {
            return null;
          }

          const manageable = canManageRole(row, currentUserIsDeveloper);
          const name = row.name ?? row.code;

          return (
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
              {manageable && canUpdate ? (
                <Tooltip title="Edit role">
                  <IconButton
                    size="small"
                    onClick={() => onEdit(row)}
                    aria-label={`Edit role ${name}`}
                  >
                    <EditOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              ) : null}

              {manageable && canUpdate ? (
                <Tooltip title="Permissions">
                  {/* A link: it opens its own page (new tab, bookmark, back). */}
                  <IconButton
                    size="small"
                    component={RouterLink}
                    to={ROLE_ROUTES.permissions(row.id)}
                    // Lets the page show the role name without a fetch.
                    state={{ role: row }}
                    aria-label={permissionsActionLabel(row)}
                  >
                    <SecurityOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              ) : null}

              {manageable && canUpdate && !superAdmin ? (
                <Tooltip
                  title={row.is_active ? "Deactivate role" : "Activate role"}
                >
                  <IconButton
                    size="small"
                    color={row.is_active ? "warning" : "success"}
                    aria-label={`${row.is_active ? "Deactivate" : "Activate"} role ${name}`}
                    onClick={() => onStatusChange(row)}
                  >
                    {row.is_active ? (
                      <BlockOutlinedIcon fontSize="small" />
                    ) : (
                      <CheckCircleOutlineOutlinedIcon fontSize="small" />
                    )}
                  </IconButton>
                </Tooltip>
              ) : null}

              <Tooltip title="Assigned users">
                <IconButton
                  size="small"
                  onClick={() => onUsers(row)}
                  aria-label={`Users assigned to ${name}`}
                >
                  <PeopleOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>

              {manageable && canDelete ? (
                <Tooltip title="Delete role">
                  <IconButton
                    size="small"
                    color="error"
                    onClick={() => onDelete(row)}
                    aria-label={`Delete role ${name}`}
                  >
                    <DeleteOutlineOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              ) : null}

              {superAdmin && !currentUserIsDeveloper ? (
                <Chip size="small" label="Protected" variant="outlined" />
              ) : null}
            </Box>
          );
        },
      },
    ],
    [
      canUpdate,
      canDelete,
      currentUserIsDeveloper,
      onEdit,
      onDelete,
      onStatusChange,
      onUsers,
    ],
  );

  return (
    <LazyAppDataGrid
      rows={roles}
      ariaLabel="Roles"
      columns={columns}
      loading={loading}
      pagination
      paginationMode="server"
      rowCount={pagination?.total ?? 0}
      paginationModel={paginationModel}
      onPaginationModelChange={onPaginationModelChange}
      pageSizeOptions={[20, 50, 100]}
      minHeight={420}
      containerSx={{ flex: 1 }}
      emptyMessage="No roles found."
    />
  );
}
