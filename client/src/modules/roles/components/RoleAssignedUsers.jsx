import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Stack,
  Typography,
} from "@mui/material";

import { useEffect, useRef, useState } from "react";

import { roleService } from "../services/role.service";
import { useNotification } from "../../../components/feedback";
import ScrollPanel from "../../../components/layout/ScrollPanel";

export default function RoleAssignedUsers({ role, open, onClose }) {
  const [users, setUsers] = useState([]);
  const notification = useNotification();
  const [loading, setLoading] = useState(false);
  const headingRef = useRef(null);

  // Move focus to the new content when the view opens.
  useEffect(() => {
    if (open) headingRef.current?.focus();
  }, [open, role?.id]);

  useEffect(() => {
    if (!open || !role?.id) {
      return;
    }

    let cancelled = false;

    async function loadUsers() {
      setLoading(true);

      try {
        const response = await roleService.getUsers(role.id);

        if (!cancelled) {
          setUsers(
            Array.isArray(response?.data)
              ? response.data
              : Array.isArray(response)
                ? response
                : [],
          );
        }
      } catch (requestError) {
        if (!cancelled) {
          notification.error(
            requestError?.response?.data?.message ??
              requestError?.response?.data?.error?.message ??
              requestError?.message ??
              "Unable to load assigned users.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadUsers();

    return () => {
      cancelled = true;
    };
  }, [open, role?.id, notification]);

  if (!open) {
    return null;
  }

  const roleLabel = role?.name ?? role?.code ?? "this role";

  return (
    <ScrollPanel
      minHeight={360}
      bodyLabel={`Users assigned to ${roleLabel}`}
      header={
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          spacing={1.5}
        >
          <Stack sx={{ minWidth: 0 }}>
            <Typography
              ref={headingRef}
              tabIndex={-1}
              variant="h6"
              component="h2"
              fontWeight={700}
              sx={{ outline: "none" }}
            >
              Assigned Users
            </Typography>

            <Typography color="text.secondary" noWrap>
              {roleLabel}
            </Typography>
          </Stack>

          <Stack direction="row" spacing={1} alignItems="center" flexShrink={0}>
            <Chip
              label={`${users.length} ${users.length === 1 ? "user" : "users"}`}
              size="small"
              variant="outlined"
            />

            <Button variant="text" onClick={onClose}>
              Close
            </Button>
          </Stack>
        </Stack>
      }
    >
      {loading ? (
        <Box display="flex" justifyContent="center" py={4}>
          <CircularProgress />
        </Box>
      ) : users.length === 0 ? (
        <Typography color="text.secondary">
          No users are assigned to this role.
        </Typography>
      ) : (
        <Stack divider={<Divider />}>
          {users.map((user) => (
            <Stack
              key={user.id}
              direction="row"
              justifyContent="space-between"
              py={1.5}
            >
              <Stack>
                <Typography fontWeight={600}>{user.username}</Typography>

                <Typography variant="body2" color="text.secondary">
                  {user.email}
                </Typography>
              </Stack>

              <Chip
                size="small"
                label={user.status ?? "unknown"}
                variant="outlined"
              />
            </Stack>
          ))}
        </Stack>
      )}
    </ScrollPanel>
  );
}
