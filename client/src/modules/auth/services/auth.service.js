import apiClient, { refreshSession } from "../../../services/api/apiClient";
import { API_CONFIG } from "../../../config/api.config";

// Logout is best-effort: never keep the user waiting on it.
const LOGOUT_TIMEOUT_MS = 5000;

export const authService = Object.freeze({
  /** Signs in. Never sends a leftover access token. */
  async login(payload) {
    const response = await apiClient.post(
      API_CONFIG.endpoints.auth.login,
      payload,
      { skipAuth: true },
    );

    return response.data;
  },

  /** Rotates the stored session tokens (single-flight, cross-tab safe). */
  refresh() {
    return refreshSession();
  },

  /**
   * Revokes a session on the server. The token is passed explicitly because
   * the local session is cleared before this call completes.
   */
  async logout(accessToken) {
    const response = await apiClient.post(
      API_CONFIG.endpoints.auth.logout,
      null,
      { skipAuth: true, authToken: accessToken, timeout: LOGOUT_TIMEOUT_MS },
    );

    return response.data;
  },

  async me() {
    const response = await apiClient.get(API_CONFIG.endpoints.auth.me);

    return response.data;
  },
});
