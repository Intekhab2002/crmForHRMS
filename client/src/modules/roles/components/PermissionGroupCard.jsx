import { memo, useEffect, useId, useRef } from "react";
import {
  Box,
  Card,
  Checkbox,
  Divider,
  FormControlLabel,
  LinearProgress,
  Stack,
  Typography,
} from "@mui/material";

import PermissionItem from "./PermissionItem";
import { getPermissionResourceLabel } from "../utils/permissionGrouping";
import { visuallyHidden } from "../../../utils/visuallyHidden";

/**
 * Permissions of one resource (e.g. Reports), as a labelled checkbox group.
 *
 * Accessibility
 * - role="group" + aria-labelledby the h3 heading: screen readers announce
 *   "Reports, group" when entering, and headings allow jumping between
 *   groups (h1 page > h2 Permissions > h3 resource).
 * - "Select all" keeps its visible text at the start of its accessible name
 *   (WCAG 2.5.3 label in name) and adds the resource for context, so a list
 *   of form controls reads "Select all Reports permissions" rather than ten
 *   identical "All" checkboxes.
 * - Partly granted groups set the native `indeterminate` property, which
 *   browsers expose as "mixed". MUI only adds aria-checked="mixed", which is
 *   not allowed on a native checkbox and is ignored (axe
 *   aria-conditional-attr), so screen readers would hear "not checked".
 */
function PermissionGroupCard({
  resource,
  permissions,
  changedIds,
  canEdit,
  saving,
  onPermissionChange,
}) {
  const headingId = useId();
  const countId = useId();
  const label = getPermissionResourceLabel(resource);

  const grantedCount = permissions.reduce(
    (count, permission) => count + Number(permission.assigned),
    0,
  );
  const total = permissions.length;
  const allGranted = total > 0 && grantedCount === total;
  const someGranted = grantedCount > 0 && grantedCount < total;
  const disabled = !canEdit || saving;
  const selectAllRef = useRef(null);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someGranted;
    }
  }, [someGranted]);

  const handleSelectAll = (event) => {
    const checked = event.target.checked;

    for (const permission of permissions) {
      if (permission.assigned !== checked) {
        onPermissionChange(permission.id, checked);
      }
    }
  };

  return (
    <Card
      role="group"
      aria-labelledby={headingId}
      variant="outlined"
      sx={{
        width: "100%",
        height: "100%",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        borderRadius: 2,
      }}
    >
      <Box sx={{ px: 2, pt: 1.5, pb: 1.25 }}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          spacing={1}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography
              id={headingId}
              variant="subtitle1"
              component="h3"
              fontWeight={700}
            >
              {label}
            </Typography>

            <Typography id={countId} variant="body2" color="text.secondary">
              {grantedCount} of {total} granted
            </Typography>
          </Box>

          <FormControlLabel
            disabled={disabled || total === 0}
            sx={{ m: 0, flexShrink: 0, gap: 0.25 }}
            labelPlacement="start"
            label={
              <Typography component="span" variant="body2" fontWeight={600}>
                Select all
                <Box component="span" sx={visuallyHidden}>
                  {` ${label} permissions`}
                </Box>
              </Typography>
            }
            control={
              <Checkbox
                checked={allGranted}
                indeterminate={someGranted}
                onChange={handleSelectAll}
                inputRef={selectAllRef}
                slotProps={{
                  input: {
                    "aria-describedby": countId,
                    // Replaced by the native indeterminate property (above).
                    "aria-checked": undefined,
                  },
                }}
              />
            }
          />
        </Stack>

        <LinearProgress
          variant="determinate"
          value={total ? (grantedCount / total) * 100 : 0}
          color={allGranted ? "success" : "primary"}
          // Decorative: the same information is the text "x of y granted".
          aria-hidden="true"
          sx={{ mt: 1, height: 4, borderRadius: 2 }}
        />
      </Box>

      <Divider />

      <Stack spacing={0.5} sx={{ p: 1 }}>
        {permissions.map((permission) => (
          <PermissionItem
            key={permission.id}
            permission={permission}
            changed={changedIds.has(permission.id)}
            disabled={disabled}
            onChange={onPermissionChange}
          />
        ))}
      </Stack>
    </Card>
  );
}

export default memo(PermissionGroupCard);
