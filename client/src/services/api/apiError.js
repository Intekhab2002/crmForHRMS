/**
 * Classification and user-facing messages for API errors.
 *
 * A request can fail without reaching the API (offline, server down, CORS,
 * timeout). Those failures have no server message and must never be shown as
 * "wrong credentials".
 */

export const API_ERROR_KIND = Object.freeze({
  OFFLINE: "offline",
  NETWORK: "network",
  TIMEOUT: "timeout",
  HTTP: "http",
  UNKNOWN: "unknown",
});

const TIMEOUT_CODES = new Set(["ECONNABORTED", "ETIMEDOUT"]);

/** Returns the kind of failure behind an axios (or other) error. */
export function getApiErrorKind(error) {
  if (error?.response) return API_ERROR_KIND.HTTP;
  if (TIMEOUT_CODES.has(error?.code)) return API_ERROR_KIND.TIMEOUT;

  if (error?.request || error?.code === "ERR_NETWORK") {
    return typeof navigator !== "undefined" && navigator.onLine === false
      ? API_ERROR_KIND.OFFLINE
      : API_ERROR_KIND.NETWORK;
  }

  return API_ERROR_KIND.UNKNOWN;
}

/** True when the request never got an answer from the API. */
export function isConnectivityError(error) {
  const kind = getApiErrorKind(error);
  return (
    kind === API_ERROR_KIND.NETWORK ||
    kind === API_ERROR_KIND.OFFLINE ||
    kind === API_ERROR_KIND.TIMEOUT
  );
}

/** HTTP status of the error response, or null. */
export function getApiErrorStatus(error) {
  return error?.response?.status ?? null;
}

/** Machine-readable error code sent by the API, or null. */
export function getApiErrorCode(error) {
  return error?.response?.data?.code ?? error?.response?.data?.error?.code ?? null;
}

const CONNECTIVITY_MESSAGES = Object.freeze({
  [API_ERROR_KIND.OFFLINE]:
    "You appear to be offline. Check your internet connection and try again.",
  [API_ERROR_KIND.NETWORK]:
    "Unable to reach the server. Please check that it is running and try again.",
  [API_ERROR_KIND.TIMEOUT]:
    "The server took too long to respond. Please try again.",
});

/**
 * User-facing message for an API error.
 *
 * @param {unknown} error
 * @param {string} fallback Message for HTTP errors without a server message.
 */
export function getApiErrorMessage(error, fallback = "Something went wrong. Please try again.") {
  const kind = getApiErrorKind(error);

  if (CONNECTIVITY_MESSAGES[kind]) {
    return CONNECTIVITY_MESSAGES[kind];
  }

  const data = error?.response?.data;
  const serverMessage = data?.message ?? data?.error?.message;

  if (serverMessage) return serverMessage;

  if (getApiErrorStatus(error) >= 500) {
    return "The server ran into a problem. Please try again shortly.";
  }

  return fallback;
}

export default Object.freeze({
  API_ERROR_KIND,
  getApiErrorKind,
  isConnectivityError,
  getApiErrorStatus,
  getApiErrorCode,
  getApiErrorMessage,
});
