import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authService } from "../modules/auth/services/auth.service";
import session from "../services/auth/sessionStore";
import { getApiErrorStatus, isConnectivityError } from "../services/api/apiError";
import {
  canAccess,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  hasRole,
  normalizePermissions,
  normalizeRoles,
} from "../utils/permissions";
import { AuthContext } from "./AuthContextValue";

/**
 * Session status:
 * - initializing: restoring a stored session on load
 * - authenticated
 * - unauthenticated
 * - unavailable: a stored session exists but the server could not be reached
 *   (the session is kept; the user can retry)
 */
const SIGNED_OUT = Object.freeze({
  status: "unauthenticated",
  user: null,
  roles: [],
  permissions: [],
});

function extractAuthData(body) {
  return body?.data ?? body;
}

function buildPrincipal(data) {
  const user = data?.user ?? null;

  return {
    user,
    roles: normalizeRoles(data?.roles ?? user?.roles ?? []),
    permissions: normalizePermissions(
      data?.permissions ?? user?.permissions ?? [],
    ),
  };
}

/** Errors that mean "could not verify right now", not "session invalid". */
function isTransientError(error) {
  const status = getApiErrorStatus(error);
  return isConnectivityError(error) || status === 429 || status >= 500;
}

export function AuthProvider({ children }) {
  const [state, setState] = useState(() => ({
    ...SIGNED_OUT,
    status: session.hasStoredSession() ? "initializing" : "unauthenticated",
  }));
  const [authenticating, setAuthenticating] = useState(false);

  const stateRef = useRef(state);
  const restoreRef = useRef(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const signOutLocally = useCallback(() => {
    setState(SIGNED_OUT);
  }, []);

  const applyPrincipal = useCallback((data) => {
    const principal = buildPrincipal(data);

    if (!principal.user) {
      throw new Error("The authentication response did not include a user.");
    }

    session.saveUser(principal.user);
    setState({ status: "authenticated", ...principal });

    return principal;
  }, []);

  /**
   * Verifies the stored session with the server (refreshing it when the
   * access token expired). Single-flight: concurrent callers share one run.
   * Results are discarded if the user signs in/out while it runs.
   */
  const restoreSession = useCallback(() => {
    if (restoreRef.current) {
      return restoreRef.current;
    }

    const epoch = session.getEpoch();

    const run = async () => {
      if (!session.hasStoredSession()) {
        if (session.isCurrentEpoch(epoch)) signOutLocally();
        return;
      }

      try {
        const data = extractAuthData(await authService.me());

        if (session.isCurrentEpoch(epoch)) {
          applyPrincipal(data);
        }
      } catch (error) {
        if (!session.isCurrentEpoch(epoch)) {
          return;
        }

        if (isTransientError(error)) {
          // Keep the stored session; the user can retry once the server is back.
          setState((current) => ({ ...current, status: "unavailable" }));
          return;
        }

        session.clearSession();
        signOutLocally();
      }
    };

    const promise = run().finally(() => {
      if (restoreRef.current === promise) {
        restoreRef.current = null;
      }
    });

    restoreRef.current = promise;
    return promise;
  }, [applyPrincipal, signOutLocally]);

  const login = useCallback(
    async (credentials) => {
      // A new epoch: anything still running for an earlier session (a slow
      // restore, refresh or page request) can no longer affect this sign-in.
      const epoch = session.beginSession();
      restoreRef.current = null;
      setAuthenticating(true);

      try {
        const data = extractAuthData(await authService.login(credentials));

        if (!data?.accessToken || !data?.refreshToken || !data?.user) {
          throw new Error("Invalid authentication response.");
        }

        if (!session.isCurrentEpoch(epoch)) {
          throw new Error("Sign-in was interrupted. Please try again.");
        }

        session.saveTokens(data);
        return applyPrincipal(data);
      } catch (error) {
        if (session.isCurrentEpoch(epoch)) {
          signOutLocally();
        }

        throw error;
      } finally {
        setAuthenticating(false);
      }
    },
    [applyPrincipal, signOutLocally],
  );

  /**
   * Signs out immediately in the UI, then revokes the server session in the
   * background (best effort, with the token captured before clearing).
   */
  const logout = useCallback(async () => {
    const accessToken = session.getAccessToken();

    session.clearSession();
    restoreRef.current = null;
    signOutLocally();

    if (accessToken) {
      try {
        await authService.logout(accessToken);
      } catch {
        // The session is already gone locally; the server revokes it on expiry.
      }
    }
  }, [signOutLocally]);

  useEffect(() => {
    const unsubscribe = session.subscribe((event) => {
      if (event.type === "expired" || event.type === "external-signed-out") {
        restoreRef.current = null;
        signOutLocally();
        return;
      }

      if (event.type === "external-changed") {
        // Another tab signed in, possibly as a different user. Token rotation
        // for the same user needs no action.
        const current = stateRef.current;
        const storedUser = session.getStoredUser();

        if (
          current.status !== "authenticated" ||
          (storedUser?.id && storedUser.id !== current.user?.id)
        ) {
          void restoreSession();
        }
      }
    });

    void restoreSession();

    return unsubscribe;
  }, [restoreSession, signOutLocally]);

  const { status, user, roles, permissions } = state;

  const value = useMemo(
    () => ({
      user,
      roles,
      permissions,
      status,
      isInitializing: status === "initializing",
      isAuthenticating: authenticating,
      isAuthenticated: status === "authenticated",
      isUnavailable: status === "unavailable",
      login,
      logout,
      restoreSession,
      hasPermission: (permission) => hasPermission(permissions, permission),
      hasRole: (role) => hasRole(roles, role),
      hasAnyPermission: (required) => hasAnyPermission(permissions, required),
      hasAllPermissions: (required) => hasAllPermissions(permissions, required),
      canAccess: (config) => canAccess(permissions, config),
    }),
    [authenticating, login, logout, permissions, restoreSession, roles, status, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
