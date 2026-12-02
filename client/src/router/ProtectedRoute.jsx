import { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { Alert, Button, CircularProgress, Stack, Typography } from "@mui/material";

import { useAuth } from "../context/useAuth";
import { AUTH_CONFIG } from "../config/auth.config";

/** Shown when a stored session could not be verified because the server is unreachable. */
function SessionUnavailable({ onRetry, onSignOut }) {
  const [retrying, setRetrying] = useState(false);

  const retry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <Stack
      component="main"
      alignItems="center"
      justifyContent="center"
      minHeight="100vh"
      spacing={2}
      sx={{ px: 2 }}
    >
      <Typography variant="h5" component="h1" fontWeight={700}>
        Unable to reach the server
      </Typography>
      <Alert severity="warning" sx={{ maxWidth: 480 }}>
        Your session is still saved. Check your connection or that the server
        is running, then try again.
      </Alert>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" onClick={retry} disabled={retrying}>
          {retrying ? "Retrying…" : "Try again"}
        </Button>
        <Button variant="text" onClick={onSignOut} disabled={retrying}>
          Sign in again
        </Button>
      </Stack>
    </Stack>
  );
}

export default function ProtectedRoute({ children }) {
  const { isInitializing, isAuthenticated, isUnavailable, restoreSession, logout } =
    useAuth();

  const location = useLocation();

  if (isInitializing) {
    return (
      <Stack
        alignItems="center"
        justifyContent="center"
        minHeight="100vh"
        role="status"
        aria-label="Restoring your session"
      >
        <CircularProgress />
      </Stack>
    );
  }

  if (isUnavailable) {
    return <SessionUnavailable onRetry={restoreSession} onSignOut={logout} />;
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to={AUTH_CONFIG.loginPath}
        replace
        state={{ from: location }}
      />
    );
  }

  return children ?? <Outlet />;
}
