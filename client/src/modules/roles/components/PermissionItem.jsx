import { memo } from "react";
import {
  Box,
  Checkbox,
  Chip,
  FormControlLabel,
  Typography,
} from "@mui/material";

/**
 * One permission: checkbox, name, what it allows, and its code.
 *
 * Accessibility
 * - The whole row is the <label>, so the click/touch target is the full row.
 * - The accessible name is the visible permission name; the description and
 *   the "Changed" state are attached with aria-describedby, so screen readers
 *   announce e.g. "Delete Reports, checkbox, checked, Permanently delete
 *   generated reports…, Changed".
 * - The focus ring is shown for keyboard focus only (:focus-visible), not
 *   after a mouse click.
 */
function PermissionItem({
  permission,
  changed = false,
  disabled = false,
  onChange,
}) {
  const baseId = `permission-${String(permission.id)}`;
  const descriptionId = `${baseId}-description`;
  const changedId = `${baseId}-changed`;

  const describedBy = [
    permission.description ? descriptionId : null,
    changed ? changedId : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <FormControlLabel
      htmlFor={baseId}
      disabled={disabled}
      sx={{
        m: 0,
        px: 1,
        py: 0.75,
        width: "100%",
        alignItems: "flex-start",
        borderRadius: 1.5,
        borderLeft: 3,
        borderColor: changed ? "warning.main" : "transparent",
        bgcolor: changed ? "action.hover" : "transparent",
        transition: "background-color 120ms ease",
        "&:hover": {
          bgcolor: disabled ? undefined : "action.hover",
        },
        "&:has(input:focus-visible)": {
          outline: "2px solid",
          outlineColor: "primary.main",
          outlineOffset: "-2px",
        },
        "& .MuiFormControlLabel-label": { minWidth: 0, flex: 1 },
        "@media (prefers-reduced-motion: reduce)": { transition: "none" },
      }}
      control={
        <Checkbox
          id={baseId}
          checked={permission.assigned}
          onChange={(event) => onChange(permission.id, event.target.checked)}
          sx={{ mt: -0.75, mr: 0.5 }}
          slotProps={{
            input: describedBy
              ? { "aria-describedby": describedBy }
              : undefined,
          }}
        />
      }
      label={
        <Box sx={{ py: 0.25 }}>
          <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
            <Typography
              component="span"
              variant="button"
              fontWeight={600}
              sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}
            >
              {permission.name}
            </Typography>

            {changed && (
              <Chip
                id={changedId}
                label="Changed"
                size="small"
                color="warning"
                variant="outlined"
                sx={{ height: 20, fontSize: 11, flexShrink: 0 }}
              />
            )}
          </Box>

          {/* {permission.description && (
            <Typography
              id={descriptionId}
              component="span"
              variant="body2"
              color="text.secondary"
              sx={{ display: "block", mt: 0.25, overflowWrap: "anywhere" }}
            >
              {permission.description}
            </Typography>
          )} */}

          {/* <Typography
            component="span"
            variant="caption"
            color="text.secondary"
            sx={{
              display: "block",
              mt: 0.25,
              fontFamily:
                "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
              overflowWrap: "anywhere",
            }}
          >
            {permission.code}
          </Typography> */}
        </Box>
      }
    />
  );
}

export default memo(PermissionItem);
