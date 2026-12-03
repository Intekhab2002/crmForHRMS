import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Link as RouterLink, useLocation, useParams } from "react-router";
import {
  Alert,
  Breadcrumbs,
  Button,
  LinearProgress,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";

import PageHeader from "../../../components/page/PageHeader";
import { useAuth } from "../../../context/useAuth";
import { PERMISSIONS } from "../../../config/permission.config";
import { SYSTEM_ROLE_CODES } from "../../../config/access.config";
import {
  getApiErrorMessage,
  getApiErrorStatus,
} from "../../../services/api/apiError";

import { roleService } from "../services/role.service";
import { canManageRole, permissionsActionLabel } from "../roles.config";
import { roleListLocation } from "../utils/roleListLocation";

const RolePermissionMatrix = lazy(
  () => import("../components/RolePermissionMatrix"),
);

function describeLoadError(error) {
  const status = getApiErrorStatus(error);

  if (status === 404) {
    return "This role does not exist or is no longer available.";
  }
  if (status === 403) {
    return "You do not have access to this role.";
  }
  return getApiErrorMessage(error, "Unable to load the role.");
}

/**
 * /roles/:roleId/permissions — manage one role's permissions.
 *
 * Opened from the roles table, the role arrives in navigation state and the
 * page renders at once. Opened directly (bookmark, new tab, reload), the
 * role is fetched first. Leaving returns to the roles list exactly as it was
 * (page, size, search) and puts focus back on that role's Permissions button.
 */
export default function RolePermissionsPage() {
  const { roleId } = useParams();
  const location = useLocation();
  const { roles: currentRoles, hasPermission } = useAuth();
  const titleRef = useRef(null);

  const stateRole =
    location.state?.role?.id === roleId ? location.state.role : null;

  const [request, setRequest] = useState(() => ({
    roleId: stateRole ? roleId : null,
    role: stateRole,
    error: null,
  }));

  const isCurrent = request.roleId === roleId;
  const role = isCurrent ? request.role : null;
  const loadError = isCurrent ? request.error : null;

  useEffect(() => {
    if (request.roleId === roleId) return undefined;

    let active = true;

    roleService
      .getById(roleId)
      .then((response) => {
        if (active) {
          setRequest({ roleId, role: response?.data ?? response, error: null });
        }
      })
      .catch((error) => {
        if (active) setRequest({ roleId, role: null, error });
      });

    return () => {
      active = false;
    };
  }, [roleId, request.roleId]);

  // Client-side navigation does not move focus; put it on the page title as
  // a full page load would, so screen readers announce the new page.
  useEffect(() => {
    titleRef.current?.focus();
  }, [roleId]);

  const currentUserIsDeveloper =
    currentRoles?.some(
      (current) =>
        (typeof current === "string" ? current : current?.code) ===
        SYSTEM_ROLE_CODES.DEVELOPER,
    ) ?? false;

  const roleLabel = role?.name ?? role?.code ?? "Role";
  const manageable = role ? canManageRole(role, currentUserIsDeveloper) : false;
  const canEdit = manageable && hasPermission(PERMISSIONS.ROLE_UPDATE);

  // Back to the list as the user left it; focus returns to this role's
  // Permissions button there.
  const backTo = roleListLocation();
  const backState = role ? { focusAction: permissionsActionLabel(role) } : null;

  const breadcrumbs = (
    <Breadcrumbs aria-label="Breadcrumb">
      <Link
        component={RouterLink}
        to={backTo}
        state={backState}
        underline="hover"
        color="inherit"
      >
        Role Management
      </Link>
      {role ? (
        <Typography color="text.secondary">{roleLabel}</Typography>
      ) : null}
      <Typography color="text.primary" aria-current="page">
        Permissions
      </Typography>
    </Breadcrumbs>
  );

  let content;

  if (loadError) {
    content = (
      <Alert severity="error" role="alert">
        {describeLoadError(loadError)}
      </Alert>
    );
  } else if (!role) {
    content = <LinearProgress aria-label="Loading role" />;
  } else if (!manageable) {
    content = (
      <Alert severity="info">
        The permissions of the {roleLabel} role are managed by the system and
        cannot be changed here.
      </Alert>
    );
  } else {
    content = (
      <Suspense fallback={<LinearProgress aria-label="Loading permissions" />}>
        <RolePermissionMatrix
          key={roleId}
          roleId={roleId}
          roleLabel={roleLabel}
          canEdit={canEdit}
        />
      </Suspense>
    );
  }

  return (
    <Stack spacing={3} sx={{ flex: 1, minHeight: 0 }}>
      {/* <PageHeader
        titleRef={titleRef}
        // breadcrumbs={breadcrumbs}
        // title={role ? `${roleLabel} permissions` : "Role permissions"}
        // description={
        //   role ? (
        //     <>
        //       Choose what the <strong>{roleLabel}</strong> role is allowed to
        //       do.
        //     </>
        //   ) : null
        // }
        actions={
          <Button
            component={RouterLink}
            to={backTo}
            state={backState}
            variant="outlined"
            startIcon={<ArrowBackOutlinedIcon />}
            sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
          >
            Back to roles
          </Button>
        }
      /> */}

      {content}
    </Stack>
  );
}
