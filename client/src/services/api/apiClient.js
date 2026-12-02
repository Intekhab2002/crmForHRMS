import axios from "axios";
import { API_CONFIG } from "../../config/api.config";
import { AUTH_CONFIG } from "../../config/auth.config";
import session from "../auth/sessionStore";
import { getApiErrorStatus, isConnectivityError } from "./apiError";

/**
 * Shared API client with session handling.
 *
 * Per-request options:
 * - `skipAuth`: never attach the stored access token and never refresh on 401
 *   (login, refresh, public endpoints).
 * - `authToken`: explicit token for a `skipAuth` request (e.g. logout).
 *
 * On a 401 the client either retries with a token that has changed since the
 * request was sent, or rotates the session once (shared by all concurrent
 * requests and serialized across tabs). The session ends only when the server
 * rejects it; connectivity or server errors keep the user signed in.
 */
export const apiClient = axios.create({
  baseURL: API_CONFIG.baseURL,
  timeout: API_CONFIG.timeout,
  paramsSerializer: {
    indexes: null,
  },
});

const REFRESH_LOCK_NAME = "crm_hrms.session-refresh";

/** In-flight refresh, keyed by the session epoch it belongs to. */
let refreshInFlight = null;

const bearer = (token) => `${AUTH_CONFIG.tokenType} ${token}`;

function sessionRejected(error, message = "The session is no longer valid.") {
  const rejected = error ?? new Error(message);
  rejected.sessionRejected = true;
  return rejected;
}

function staleSessionError() {
  const error = new Error("The session changed while the request was running.");
  error.staleSession = true;
  return error;
}

/** Runs `task` exclusively across tabs when the Web Locks API is available. */
function runExclusive(task) {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(REFRESH_LOCK_NAME, task);
  }

  return task();
}

/**
 * Rotates the session tokens once for the current epoch, however many
 * requests (or tabs) need it. Resolves with the new access token.
 *
 * Rejects with an error flagged `sessionRejected` when the server refused the
 * session, `staleSession` when the user signed in/out meanwhile, or the
 * original connectivity/server error (the session is then kept).
 */
export function refreshSession() {
  const epochAtStart = session.getEpoch();

  if (refreshInFlight?.epoch === epochAtStart) {
    return refreshInFlight.promise;
  }

  const refreshTokenBefore = session.getRefreshToken();

  const promise = runExclusive(async () => {
    const refreshToken = session.getRefreshToken();

    if (!refreshToken) {
      throw sessionRejected(null, "No refresh token is available.");
    }

    // Another tab rotated the tokens while this tab waited for the lock.
    if (refreshToken !== refreshTokenBefore && session.getAccessToken()) {
      return session.getAccessToken();
    }

    try {
      const response = await apiClient.post(
        API_CONFIG.endpoints.auth.refresh,
        { refreshToken },
        { skipAuth: true },
      );

      const data = response.data?.data;

      if (!data?.accessToken || !data?.refreshToken) {
        throw sessionRejected(null, "The refresh response did not contain tokens.");
      }

      if (!session.isCurrentEpoch(epochAtStart)) {
        throw staleSessionError();
      }

      session.saveTokens(data);
      session.saveUser(data.user);

      return data.accessToken;
    } catch (error) {
      if (
        error.staleSession ||
        error.sessionRejected ||
        isConnectivityError(error) ||
        getApiErrorStatus(error) >= 500 ||
        getApiErrorStatus(error) === 429
      ) {
        throw error;
      }

      // Lost a rotation race: another tab rotated first and stored new tokens.
      const latestRefreshToken = session.getRefreshToken();

      if (
        latestRefreshToken &&
        latestRefreshToken !== refreshToken &&
        session.getAccessToken()
      ) {
        return session.getAccessToken();
      }

      throw sessionRejected(error);
    }
  });

  refreshInFlight = { epoch: epochAtStart, promise };

  promise.then(
    () => {},
    () => {},
  ).finally(() => {
    if (refreshInFlight?.promise === promise) {
      refreshInFlight = null;
    }
  });

  return promise;
}

apiClient.interceptors.request.use((config) => {
  config.sessionEpoch = session.getEpoch();

  if (config.skipAuth) {
    if (config.authToken) {
      config.headers.Authorization = bearer(config.authToken);
    } else {
      delete config.headers.Authorization;
    }

    return config;
  }

  const accessToken = session.getAccessToken();
  config.sentAccessToken = accessToken ?? null;

  if (accessToken) {
    config.headers.Authorization = bearer(accessToken);
  } else {
    delete config.headers.Authorization;
  }

  return config;
});

function retryWithToken(config, accessToken) {
  config.authRetried = true;
  config.headers.Authorization = bearer(accessToken);
  return apiClient(config);
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;

    if (getApiErrorStatus(error) !== 401 || !config || config.skipAuth) {
      return Promise.reject(error);
    }

    const epochAtSend = config.sessionEpoch;

    // The user signed in/out after this request was sent: it belongs to an
    // older session and must not refresh or end the current one.
    if (!session.isCurrentEpoch(epochAtSend)) {
      return Promise.reject(error);
    }

    // Rejected again with a fresh token: the session itself is gone.
    if (config.authRetried) {
      session.expireSession(epochAtSend);
      return Promise.reject(error);
    }

    // The token changed since this request was sent (another request or tab
    // already refreshed it): retry once with the current token.
    const currentToken = session.getAccessToken();

    if (currentToken && currentToken !== config.sentAccessToken) {
      return retryWithToken(config, currentToken);
    }

    try {
      const accessToken = await refreshSession();
      return retryWithToken(config, accessToken);
    } catch (refreshError) {
      if (refreshError.sessionRejected) {
        session.expireSession(epochAtSend);
        return Promise.reject(error);
      }

      // Connectivity/server problem while refreshing: keep the session and
      // report the real cause to the caller.
      return Promise.reject(refreshError.staleSession ? error : refreshError);
    }
  },
);

export default apiClient;
