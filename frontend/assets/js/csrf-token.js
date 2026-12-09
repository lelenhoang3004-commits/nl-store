const TOKEN_PREFIX = "nl-store-csrf-token-v1:";
const tokenCache = new Map();
const pendingTokens = new Map();
const tokenEpochs = new Map();

export async function getCsrfToken(apiBaseUrl, fetchImpl = globalThis.fetch, lockManager = globalThis.navigator?.locks) {
  const baseUrl = String(apiBaseUrl || "").replace(/\/+$/, "");
  const origin = new URL(baseUrl, globalThis.location?.href || "http://localhost/").origin;
  const cached = tokenCache.get(origin);
  if (cached) return cached;

  const loadToken = async () => {
    const existing = tokenCache.get(origin);
    if (existing) return existing;

    const pending = pendingTokens.get(origin);
    if (pending) return pending;

    const epoch = tokenEpochs.get(origin) || 0;
    const request = (async () => {
      const response = await fetchImpl(`${baseUrl}/security/csrf-token`, {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "include",
        cache: "no-store"
      });
      if (!response?.ok) {
        const error = new Error("Không thể khởi tạo mã bảo mật cho yêu cầu.");
        error.code = "CSRF_BOOTSTRAP_FAILED";
        error.status = Number(response?.status) || 0;
        throw error;
      }

      const payload = await response.json();
      const token = typeof payload?.data?.csrfToken === "string" ? payload.data.csrfToken.trim() : "";
      if (!token) {
        const error = new Error("Máy chủ không trả về CSRF token.");
        error.code = "CSRF_TOKEN_MISSING";
        error.status = Number(response?.status) || 0;
        throw error;
      }
      if ((tokenEpochs.get(origin) || 0) === epoch) tokenCache.set(origin, token);
      return token;
    })();

    pendingTokens.set(origin, request);
    try {
      return await request;
    } finally {
      if (pendingTokens.get(origin) === request) pendingTokens.delete(origin);
    }
  };

  if (typeof lockManager?.request === "function") {
    return lockManager.request(`${TOKEN_PREFIX}${origin}`, { mode: "exclusive" }, loadToken);
  }
  return loadToken();
}

export function clearCsrfToken(apiBaseUrl) {
  const baseUrl = String(apiBaseUrl || "").replace(/\/+$/, "");
  const origin = new URL(baseUrl, globalThis.location?.href || "http://localhost/").origin;
  tokenCache.delete(origin);
  pendingTokens.delete(origin);
  tokenEpochs.set(origin, (tokenEpochs.get(origin) || 0) + 1);
}

/** Fetch an unsafe browser request with a server-issued double-submit token. */
export async function fetchWithCsrf(apiBaseUrl, input, init = {}, options = {}) {
  const method = String(init.method || "GET").toUpperCase();
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    return (options.fetchImpl || globalThis.fetch)(input, init);
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const headerName = options.headerName || "X-CSRF-Token";
  const headers = new Headers(init.headers || {});
  const requestOptions = { ...init, credentials: init.credentials || "include", headers };
  headers.set(headerName, await getCsrfToken(apiBaseUrl, fetchImpl));

  const response = await fetchImpl(input, requestOptions);
  if (response.status !== 403 || init.signal?.aborted || !isReplayableBody(init.body)) return response;

  if (typeof response.clone !== "function") return response;
  const rejectedForCsrf = await response.clone().json().then((payload) => (
    payload?.error?.code === "CSRF_TOKEN_INVALID" || payload?.code === "CSRF_TOKEN_INVALID"
  )).catch(() => false);
  if (!rejectedForCsrf) return response;

  clearCsrfToken(apiBaseUrl);
  const retryHeaders = new Headers(init.headers || {});
  retryHeaders.set(headerName, await getCsrfToken(apiBaseUrl, fetchImpl));
  return fetchImpl(input, { ...init, credentials: init.credentials || "include", headers: retryHeaders });
}

function isReplayableBody(body) {
  if (body === undefined || body === null || typeof body === "string") return true;
  if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) return true;
  if (typeof FormData !== "undefined" && body instanceof FormData) return true;
  if (typeof Blob !== "undefined" && body instanceof Blob) return true;
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return true;
  return false;
}
