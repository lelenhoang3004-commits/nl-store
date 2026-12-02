import { API_CONFIG } from "./api.config.js?v=20261202-csrf-v1";
import { tokenService } from "./token.service.js";
import { getCsrfToken } from "./csrf.service.js?v=20261202-csrf-v1";

let refreshPromise = null;

export function refreshAdminTokens() {
  if (refreshPromise) return refreshPromise;

  const refreshToken = tokenService.getRefreshToken();
  refreshPromise = getCsrfToken().then((csrfToken) => {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Auth-Audience": "admin"
    };
    if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
    return fetch(`${API_CONFIG.baseURL}${API_CONFIG.refreshEndpoint}`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ audience: "admin", ...(refreshToken ? { refreshToken } : {}) })
    });
  })
    .then(async (response) => {
      let payload = null;
      try { payload = await response.json(); } catch {}
      if (!response.ok || payload?.success === false) {
        const error = new Error(payload?.message || "Admin session refresh failed.");
        error.status = response.status;
        error.code = payload?.error?.code || "ADMIN_REFRESH_FAILED";
        throw error;
      }

      const accessToken = payload?.data?.accessToken
        ?? payload?.data?.tokens?.accessToken
        ?? payload?.data?.token
        ?? payload?.accessToken;
      if (!accessToken) throw new Error("Refresh response did not include an access token.");
      tokenService.setAccessToken(accessToken);
      return { accessToken, payload };
    })
    .finally(() => { refreshPromise = null; });

  return refreshPromise;
}
