/**
 * Session store: the single owner of the browser-side authentication state.
 *
 * Tokens live in localStorage (shared by all tabs). Every change of identity
 * (sign-in, sign-out, expiry, a change made by another tab) advances the
 * session "epoch". Asynchronous work captures the epoch when it starts and
 * may only act on the session if the epoch is unchanged when it finishes.
 * This prevents a slow response from an earlier session from signing out,
 * or overwriting, the session the user has just started.
 */
import { AUTH_CONFIG } from "../../config/auth.config";
import {
  clearStoredAuth,
  getStoredJson,
  getStoredValue,
  setStoredJson,
  setStoredValue,
} from "../../utils/storage";

const KEYS = AUTH_CONFIG.storageKeys;
const WATCHED_KEYS = new Set([KEYS.accessToken, KEYS.refreshToken, KEYS.user]);

let epoch = 0;
const listeners = new Set();

function emit(event) {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch {
      // A failing listener must not break session handling.
    }
  });
}

/** Current session epoch. */
export function getEpoch() {
  return epoch;
}

/** True while no identity change happened since `capturedEpoch`. */
export function isCurrentEpoch(capturedEpoch) {
  return capturedEpoch === epoch;
}

export function getAccessToken() {
  return getStoredValue(KEYS.accessToken);
}

export function getRefreshToken() {
  return getStoredValue(KEYS.refreshToken);
}

export function hasStoredSession() {
  return Boolean(getAccessToken() || getRefreshToken());
}

export function getStoredUser() {
  return getStoredJson(KEYS.user);
}

export function saveUser(user) {
  if (user) setStoredJson(KEYS.user, user);
}

/** Stores a token pair (after sign-in or rotation). Does not change the epoch. */
export function saveTokens({ accessToken, refreshToken }) {
  if (!accessToken || !refreshToken) {
    throw new Error("Both access and refresh tokens are required.");
  }

  setStoredValue(KEYS.accessToken, accessToken);
  setStoredValue(KEYS.refreshToken, refreshToken);
}

/**
 * Starts a new identity epoch and removes any previous session data.
 * Called before signing in so leftovers of an older session can no longer
 * act. Returns the new epoch.
 */
export function beginSession() {
  clearStoredAuth(KEYS);
  epoch += 1;
  return epoch;
}

/** Removes the session locally and starts a new epoch. */
export function clearSession() {
  clearStoredAuth(KEYS);
  epoch += 1;
  return epoch;
}

/**
 * Ends the session because the server rejected it, but only if no newer
 * session has started meanwhile. Notifies listeners with `{ type: "expired" }`.
 */
export function expireSession(capturedEpoch) {
  if (!isCurrentEpoch(capturedEpoch)) {
    return false;
  }

  clearSession();
  emit({ type: "expired" });
  return true;
}

/**
 * Subscribes to session events:
 * - `expired`: the server rejected the session (this tab).
 * - `external-signed-out`: another tab removed the session.
 * - `external-changed`: another tab signed in or rotated the tokens.
 * Returns an unsubscribe function.
 */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Changes made by other tabs arrive as `storage` events (never for own writes).
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.storageArea !== window.localStorage) return;

    // localStorage.clear() in another tab reports key === null.
    if (event.key !== null && !WATCHED_KEYS.has(event.key)) return;

    if (!hasStoredSession()) {
      epoch += 1;
      emit({ type: "external-signed-out" });
      return;
    }

    // Token rotation by another tab keeps the same identity: no new epoch,
    // requests simply pick up the new token. A different session (sign-in as
    // another user) is detected by AuthContext through `external-changed`.
    emit({ type: "external-changed" });
  });
}

export default Object.freeze({
  getEpoch,
  isCurrentEpoch,
  getAccessToken,
  getRefreshToken,
  hasStoredSession,
  getStoredUser,
  saveUser,
  saveTokens,
  beginSession,
  clearSession,
  expireSession,
  subscribe,
});
