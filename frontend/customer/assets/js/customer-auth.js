import { getCsrfToken } from "../../../assets/js/csrf-token.js?v=20261202-csrf-v1";

const API_BASE_URL = globalThis.FASHION_API_BASE_URL ?? (
  ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
    ? "http://localhost:5000/api/v1"
    : "https://nl-store.onrender.com/api/v1"
);
const ACCESS_TOKEN_KEY = "fashion-customer-access-token";
const ACCESS_TOKEN_SESSION_KEY = "fashion-customer-session-access-token";
const USER_KEY = "fashion-customer-user";
const REMEMBER_KEY = "fashion-customer-remember";
const REMEMBERED_EMAIL_KEY = "fashion-customer-remembered-email";
const AUTH_SYNC_KEY = "fashion-customer-auth-sync";
const ACCESS_REFRESH_EARLY_MS = 2 * 60 * 1000;
const ACCESS_REFRESH_RETRY_MS = 60 * 1000;

let accessTokenMemory = readStoredAccessToken();
let refreshPromise = null;
let accessTokenRefreshTimer = null;
let csrfTokenPromise = null;
let lastRefreshFailureReason = null;  // Track why refresh last failed
let authEpoch = 0;
const activeCustomerRequests = new Set();

function prepareCsrfToken() {
  if (!csrfTokenPromise) {
    csrfTokenPromise = getCsrfToken(API_BASE_URL).catch((error) => {
      csrfTokenPromise = null;
      throw error;
    });
  }
  return csrfTokenPromise;
}

// Fetch the safe bootstrap token before the customer reaches checkout or submits a form.
void prepareCsrfToken().catch(() => {});

let hasTriedInitialRefresh = false;

// Initialization guard
let authInitialized = false;

// Login submission guard
// Accessible via customerAuth.isLoginSubmitting

export const customerAuth = {
  isLoginSubmitting: false,
  getAccessToken() {
    return accessTokenMemory || readStoredAccessToken();
  },

  getUser() {
    return readJson(USER_KEY);
  },

  setUser(user) {
    const nextUser = {
      ...(this.getUser() || {}),
      ...(user || {})
    };
    localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    notifyAuthChanged("profile-updated");
    return nextUser;
  },

  isAuthenticated() {
    return Boolean(this.getAccessToken() && this.getUser());
  },

  getRememberedEmail() {
    return localStorage.getItem(REMEMBERED_EMAIL_KEY) || "";
  },

  async login({ email, password, remember }) {
    const response = await customerApi("/auth/login", {
      method: "POST",
      body: { email, password, remember: Boolean(remember) },
      headers: { "X-Auth-Audience": "customer" },
      auth: false,
      refreshOnUnauthorized: false
    });

    saveSession(response.data, Boolean(remember));
    return response.data;
  },

  getOAuthUrl(provider) {
    return `${API_BASE_URL}/auth/${provider}`;
  },

  async completeExternalLogin(payload, remember = true, options = {}) {
    const provider = String(payload?.provider || "oauth").toLowerCase();
    const isGoogle = provider === "google";
    const accessToken = normalizeAccessToken(payload?.accessToken);
    const hasValidToken = Boolean(accessToken) && (!isGoogle || isJwtAccessToken(accessToken));

    if (!hasValidToken) {
      throw createOAuthTokenError(isGoogle
        ? "Không nhận được token Google"
        : "Token đăng nhập không hợp lệ hoặc chưa được lưu.");
    }

    // The OAuth callback is generated only after the backend has exchanged the
    // provider code and minted this access token. Its user payload is already
    // authoritative, so callback pages can enter the app without waiting for
    // an extra /auth/me round trip. Other callers keep the existing verification.
    const session = {
      accessToken,
      user: payload?.user || this.getUser() || null
    };
    saveSession(session, remember);

    if (options.deferVerification && payload?.user && typeof payload.user === "object") {
      return session;
    }

    let verifiedUser;
    try {
      verifiedUser = await this.loadCurrentUser(accessToken, { provider });
    } catch (error) {
      if (error?.status === 401) {
        if (isGoogle) {
        }
        throw createOAuthTokenError(isGoogle
          ? "Token đăng nhập Google không hợp lệ hoặc chưa được lưu."
          : "Token đăng nhập không hợp lệ hoặc chưa được lưu.", 401);
      }
      throw error;
    }
    if (!verifiedUser) {
      throw createOAuthTokenError("Không thể xác thực tài khoản OAuth.");
    }

    const verifiedSession = {
      accessToken,
      user: {
        ...(payload?.user || {}),
        ...verifiedUser
      }
    };

    saveSession(verifiedSession, remember);
    return verifiedSession;
  },
  clearExternalLogin(reason = "oauth-failed") {
    clearSession(reason);
  },

  async sendPhoneOtp(phone) {
    const response = await customerApi("/auth/phone/send-otp", {
      method: "POST", body: { phone }, auth: false, refreshOnUnauthorized: false
    });
    return response.data;
  },

  async verifyPhoneOtp(payload) {
    const response = await customerApi("/auth/phone/verify-otp", {
      method: "POST", body: payload, auth: false, refreshOnUnauthorized: false
    });
    saveSession(response.data, true);
    return response.data;
  },
  async forgotPassword(email, options = {}) {
    const response = await customerApi("/auth/forgot-password", {
      method: "POST",
      body: { email },
      auth: false,
      refreshOnUnauthorized: false,
      signal: options.signal
    });
    return response.data;
  },

  async resetPassword(payload) {
    const response = await customerApi("/auth/reset-password", {
      method: "POST",
      body: payload,
      auth: false,
      refreshOnUnauthorized: false
    });
    return response.data;
  },
  async register(payload) {
    const response = await customerApi("/auth/register", {
      method: "POST",
      body: payload,
      auth: false,
      refreshOnUnauthorized: false
    });

    return response.data;
  },

  logout(reason = "logout") {
    clearSession(reason);
    return customerApi("/auth/logout", {
      method: "POST",
      headers: { "X-Auth-Audience": "customer" },
      auth: false,
      refreshOnUnauthorized: false
    }).then((response) => response?.success !== false).catch(() => false);
  },

  async refresh() {
    if (refreshPromise) return refreshPromise;
    const refreshEpoch = authEpoch;
    const pendingRefresh = runWithCustomerRefreshLock(async () => {
      const csrfToken = await prepareCsrfToken();
      if (refreshEpoch !== authEpoch) return null;
      const headers = { ...jsonHeaders(), "X-Auth-Audience": "customer" };
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
      const response = await fetchWithTimeout(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers,
        credentials: "include"
      });
      if (refreshEpoch !== authEpoch) return null;

      if (!response.ok) {
        const err = await createApiError(response);
        if (refreshEpoch !== authEpoch) return null;
        lastRefreshFailureReason = err?.status || null;

        if ([401, 403, 429].includes(err.status)) {
          clearSession("refresh-failed");
          notifyAuthChanged("guest");
          return null;
        }

        throw err;
      }

      const payload = await response.json();
      if (refreshEpoch !== authEpoch) return null;
      lastRefreshFailureReason = null;
      saveSession(payload.data, isRemembered());
      return payload.data.accessToken;
    });
    refreshPromise = pendingRefresh;
    try {
      return await pendingRefresh;
    } finally {
      if (refreshPromise === pendingRefresh) refreshPromise = null;
    }
  },

  async loadCurrentUser(tokenOverride = null, options = {}) {
    const token = normalizeAccessToken(tokenOverride || this.getAccessToken());
    const requestEpoch = authEpoch;

    if (!token) {
      setGuestAuthState();
      return null;
    }
    const response = await fetchWithTimeout(`${API_BASE_URL}/auth/me`, {
      method: "GET",
      headers: {
        ...jsonHeaders(),
        Authorization: `Bearer ${token}`
      },
      credentials: "include"
    });
    if (requestEpoch !== authEpoch) throw createAuthChangedError();

    if (String(options.provider || "").toLowerCase() === "google") {
      console.info("[Google OAuth] /me status =", response.status);
    }

    if (!response.ok) {
      throw await createApiError(response);
    }

    const result = await response.json();
    if (requestEpoch !== authEpoch) throw createAuthChangedError();
    return result?.data?.user || null;
  },

  async restoreSession() {
    const token = normalizeAccessToken(this.getAccessToken());

    if (!token) {
      authInitialized = true;
      hasTriedInitialRefresh = true;
      // A non-remembered access token lives in sessionStorage. A new tab can
      // still reuse the same account's HttpOnly refresh cookie, so restore it
      // when this browser has a prior authenticated-session marker.
      if (hasStoredAuthSession()) {
        try {
          const refreshedToken = await this.refresh();
          if (refreshedToken) return this.getUser();
        } catch {
          // Keep the marker so a temporary network failure can be retried later.
          return null;
        }
      }
      setGuestAuthState();
      return null;
    }

    if (this.getUser()) {
      return this.getUser();
    }

    if (authInitialized) return null;
    authInitialized = true;
    const requestEpoch = authEpoch;

    try {
      const user = await this.loadCurrentUser(token);
      if (requestEpoch !== authEpoch || this.getAccessToken() !== token) return null;
      if (!user) return null;
      saveSession({ accessToken: token, user }, isRemembered());
      return user;
    } catch {
      if (requestEpoch !== authEpoch) return null;
      clearSession("restore-session-failed");
      return null;
    }
  }
};

export async function customerApi(path, options = {}) {
  const requiresCurrentSession = options.auth !== false;
  const requestAuthEpoch = authEpoch;
  const requestOptions = createRequestOptions(options);
  const method = String(requestOptions.method || "GET").toUpperCase();
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrfToken = await prepareCsrfToken();
    if (requiresCurrentSession && requestAuthEpoch !== authEpoch) throw createAuthChangedError();
    if (csrfToken) requestOptions.headers["X-CSRF-Token"] = csrfToken;
  }
  if (requiresCurrentSession && requestAuthEpoch !== authEpoch) throw createAuthChangedError();
  const isRouteRead = method === "GET" && !options.signal && options.routeScoped !== false;
  const routeSignal = isRouteRead ? window.__FASHION_CUSTOMER_ROUTE_SIGNAL__ : options.signal;
  const controller = new AbortController();
  if (requiresCurrentSession) activeCustomerRequests.add(controller);
  const timeoutId = window.setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), options.timeout ?? 90000);
  const abortFromSource = () => controller.abort(routeSignal?.reason);
  if (routeSignal?.aborted) abortFromSource();
  else routeSignal?.addEventListener("abort", abortFromSource, { once: true });
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...requestOptions, signal: controller.signal });
  } catch (error) {
    if (requiresCurrentSession && requestAuthEpoch !== authEpoch) throw createAuthChangedError();
    if (routeSignal?.aborted) {
      const canceled = new Error("Request cancelled after route change.", { cause: error });
      canceled.name = "AbortError";
      canceled.code = "NAVIGATION_ABORT";
      canceled.isCanceled = true;
      throw canceled;
    }
    if (controller.signal.aborted) {
      const timeout = new Error("Yêu cầu đang chậm do máy chủ khởi động. Vui lòng thử lại.", { cause: error });
      timeout.code = "REQUEST_TIMEOUT";
      timeout.isTimeout = true;
      throw timeout;
    }
    throw error;
  } finally {
    routeSignal?.removeEventListener?.("abort", abortFromSource);
    window.clearTimeout(timeoutId);
    activeCustomerRequests.delete(controller);
  }
  if (requiresCurrentSession && requestAuthEpoch !== authEpoch) throw createAuthChangedError();
  if (routeSignal?.aborted) {
    const canceled = new Error("Request cancelled after route change.");
    canceled.name = "AbortError";
    canceled.code = "NAVIGATION_ABORT";
    canceled.isCanceled = true;
    throw canceled;
  }
  // Do not attempt automatic refresh for auth endpoints themselves
  const isAuthEndpoint = String(path || "").startsWith("/auth/refresh") || String(path || "").startsWith("/auth/login") || String(path || "").startsWith("/auth/logout");

  // Retry-once logic for 401 responses (attempt refresh) but avoid retry loops and skip auth endpoints
  if (response.status === 401 && options.refreshOnUnauthorized !== false && !options._retried && !isAuthEndpoint && lastRefreshFailureReason !== 401) {
    try {
      const nextToken = await customerAuth.refresh();
      if (nextToken) {
        return customerApi(path, {
          ...options,
          _retried: true,
          signal: routeSignal
        });
      }
    } catch (err) {
      // If refresh throws, do not call logout automatically; bubble up the original 401 below
    }
  }

  if (!response.ok) {
    throw await createApiError(response);
  }

  const result = response.status === 204 ? null : await response.json();
  if (requiresCurrentSession && requestAuthEpoch !== authEpoch) throw createAuthChangedError();
  return result;
}

export function showCustomerMessage(root, message, type = "error") {
  let target = root.querySelector("[data-auth-message]");

  if (!target) {
    target = document.createElement("div");
    target.className = "validation-summary";
    target.dataset.authMessage = "";
    root.prepend(target);
  }

  target.hidden = false;
  target.textContent = message;
  target.style.display = "block";
  target.style.borderColor = type === "success" ? "rgba(22, 163, 74, 0.28)" : "rgba(220, 38, 38, 0.28)";
  target.style.background = type === "success" ? "rgba(22, 163, 74, 0.08)" : "rgba(220, 38, 38, 0.08)";
  target.style.color = type === "success" ? "#166534" : "#991b1b";
}

function createRequestOptions(options) {
  const headers = {
    ...jsonHeaders(),
    ...(options.headers || {})
  };
  const token = customerAuth.getAccessToken();

  if (options.auth !== false && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (options.body instanceof FormData) {
    delete headers["Content-Type"];
  }

  return {
    method: options.method || "GET",
    headers,
    credentials: "include",
    body: createRequestBody(options.body),
    signal: options.signal
  };
}

function createRequestBody(body) {
  if (body === undefined || body === null) {
    return undefined;
  }

  return body instanceof FormData ? body : JSON.stringify(body);
}

async function fetchWithTimeout(url, options, timeoutMs = 90000) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function hasStoredAuthSession() {
  return (
    localStorage.getItem("fashion_auth_session") === "true" ||
    Boolean(localStorage.getItem(ACCESS_TOKEN_KEY)) ||
    Boolean(sessionStorage.getItem(ACCESS_TOKEN_SESSION_KEY))
  );
}

function jsonHeaders() {
  return {
    Accept: "application/json",
    "Content-Type": "application/json"
  };
}

async function createApiError(response) {
  let payload = null;

  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  const error = new Error(payload?.message || "Yêu cầu không thành công. Vui lòng thử lại.");
  error.status = response.status;
  error.code = payload?.error?.code || "API_ERROR";
  error.details = payload?.error?.details || null;
  return error;
}

function normalizeAccessToken(value) {
  const token = typeof value === "string" ? value.trim() : "";
  return token && token !== "undefined" && token !== "null" ? token : "";
}

function isJwtAccessToken(token) {
  return token.startsWith("eyJ") && token.split(".").length === 3;
}

function createOAuthTokenError(message, status = 0) {
  const error = new Error(message);
  error.status = status;
  error.code = "OAUTH_TOKEN_INVALID";
  return error;
}

function saveSession(payload = {}, remember) {
  const accessToken = normalizeAccessToken(payload.accessToken);
  const user = payload.user || null;
  const previousUser = readJson(USER_KEY);
  const previousId = previousUser?.id ?? previousUser?.userId ?? previousUser?.user_id;
  const nextId = user?.id ?? user?.userId ?? user?.user_id;
  if (!accessTokenMemory || previousId == null || nextId == null || String(previousId) !== String(nextId)) {
    invalidateCustomerRequests();
  }

  accessTokenMemory = accessToken;
  sessionStorage.removeItem(ACCESS_TOKEN_SESSION_KEY);
  localStorage.removeItem(ACCESS_TOKEN_KEY);

  if (remember) {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    localStorage.setItem(REMEMBERED_EMAIL_KEY, user?.email || "");
  } else {
    sessionStorage.setItem(ACCESS_TOKEN_SESSION_KEY, accessToken);
    localStorage.removeItem(REMEMBERED_EMAIL_KEY);
  }

  localStorage.setItem(REMEMBER_KEY, remember ? "1" : "0");
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  // Mark that this client has an authenticated session (used to gate initial refresh)
  try {
    localStorage.setItem("fashion_auth_session", "true");
  } catch {
    // ignore
  }
  scheduleCustomerTokenRefresh(accessToken);
  notifyAuthChanged("login");
}

function setGuestAuthState() {
  window.clearTimeout(accessTokenRefreshTimer);
  accessTokenRefreshTimer = null;
  if (accessTokenMemory || readStoredAccessToken()) invalidateCustomerRequests();
  accessTokenMemory = null;
  sessionStorage.removeItem(ACCESS_TOKEN_SESSION_KEY);
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(REMEMBER_KEY);
}

function clearSession(reason, { broadcast = true, crossTab = false, accountId: syncedAccountId = null } = {}) {
  const previousUser = readJson(USER_KEY);
  const accountId = syncedAccountId ?? previousUser?.id ?? previousUser?.userId ?? previousUser?.user_id ?? null;
  invalidateCustomerRequests();
  window.clearTimeout(accessTokenRefreshTimer);
  accessTokenRefreshTimer = null;
  accessTokenMemory = null;
  try { sessionStorage.removeItem(ACCESS_TOKEN_SESSION_KEY); } catch {}
  try { localStorage.removeItem(ACCESS_TOKEN_KEY); } catch {}
  try { localStorage.removeItem(USER_KEY); } catch {}
  try { localStorage.removeItem(REMEMBER_KEY); } catch {}
  if (reason === "logout") {
    try { localStorage.removeItem(REMEMBERED_EMAIL_KEY); } catch {}
  }
  lastRefreshFailureReason = null;  // ✓ FIX: Clear on logout so retry is possible on next login
  try {
    localStorage.removeItem("fashion_auth_session");
  } catch {}
  if (broadcast) {
    try {
      localStorage.setItem(AUTH_SYNC_KEY, JSON.stringify({
        reason,
        accountId: accountId == null ? null : String(accountId),
        at: Date.now()
      }));
    } catch {}
  }
  notifyAuthChanged(reason, { accountId: accountId == null ? null : String(accountId), crossTab });
}

function invalidateCustomerRequests() {
  authEpoch += 1;
  for (const controller of activeCustomerRequests) controller.abort();
  activeCustomerRequests.clear();
}

function readStoredAccessToken() {
  return normalizeAccessToken(
    sessionStorage.getItem(ACCESS_TOKEN_SESSION_KEY)
      || localStorage.getItem(ACCESS_TOKEN_KEY)
  );
}

function getAccessTokenExpiration(token) {
  try {
    const payload = String(token || "").split(".")[1];
    if (!payload) return 0;
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const expiresAt = Number(JSON.parse(atob(padded)).exp) * 1000;
    return Number.isFinite(expiresAt) ? expiresAt : 0;
  } catch {
    return 0;
  }
}

function runWithCustomerRefreshLock(callback) {
  const lockManager = globalThis.navigator?.locks;
  return typeof lockManager?.request === "function"
    ? lockManager.request("fashion-customer-session-refresh", { mode: "exclusive" }, callback)
    : callback();
}

function scheduleCustomerTokenRefresh(token, retryDelay = null) {
  window.clearTimeout(accessTokenRefreshTimer);
  accessTokenRefreshTimer = null;
  const expiresAt = getAccessTokenExpiration(token);
  if (!expiresAt) return;

  const delay = retryDelay ?? Math.max(5000, expiresAt - Date.now() - ACCESS_REFRESH_EARLY_MS);
  accessTokenRefreshTimer = window.setTimeout(async () => {
    if (!customerAuth.isAuthenticated()) return;
    try {
      const refreshedToken = await customerAuth.refresh();
      if (!refreshedToken && customerAuth.isAuthenticated()) {
        scheduleCustomerTokenRefresh(customerAuth.getAccessToken(), ACCESS_REFRESH_RETRY_MS);
      }
    } catch {
      if (customerAuth.isAuthenticated()) {
        scheduleCustomerTokenRefresh(customerAuth.getAccessToken(), ACCESS_REFRESH_RETRY_MS);
      }
    }
  }, delay);
}

async function refreshCustomerSessionWhenVisible() {
  if (document.visibilityState === "hidden" || !customerAuth.isAuthenticated()) return;
  const token = customerAuth.getAccessToken();
  const expiresAt = getAccessTokenExpiration(token);
  if (!expiresAt || expiresAt - Date.now() > ACCESS_REFRESH_EARLY_MS) return;
  try {
    await customerAuth.refresh();
  } catch {
    if (customerAuth.isAuthenticated()) {
      scheduleCustomerTokenRefresh(customerAuth.getAccessToken(), ACCESS_REFRESH_RETRY_MS);
    }
  }
}

function isRemembered() {
  return localStorage.getItem(REMEMBER_KEY) === "1";
}

function readJson(key) {
  try {
    const rawValue = localStorage.getItem(key);
    return rawValue ? JSON.parse(rawValue) : null;
  } catch {
    localStorage.removeItem(key);
    return null;
  }
}

function notifyAuthChanged(reason, extra = {}) {
  window.dispatchEvent(new CustomEvent("fashion-customer-auth-changed", {
    detail: { reason, ...extra }
  }));
}

function createAuthChangedError() {
  const error = new Error("Customer session changed while the request was in progress.");
  error.name = "AbortError";
  error.code = "AUTH_SESSION_CHANGED";
  error.isCanceled = true;
  return error;
}

window.addEventListener("storage", (event) => {
  if (event.key === AUTH_SYNC_KEY) {
    let sync = {};
    try { sync = JSON.parse(event.newValue || "{}"); } catch {}
    clearSession(String(sync.reason || "storage-sync"), {
      broadcast: false,
      crossTab: true,
      accountId: sync.accountId == null ? null : String(sync.accountId)
    });
  }
});

document.addEventListener("visibilitychange", () => void refreshCustomerSessionWhenVisible());
window.addEventListener("focus", () => void refreshCustomerSessionWhenVisible());
scheduleCustomerTokenRefresh(customerAuth.getAccessToken());
