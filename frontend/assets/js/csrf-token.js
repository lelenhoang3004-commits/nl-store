const TOKEN_PREFIX = "nl-store-csrf-token-v1:";
const tokenCache = new Map();

export async function getCsrfToken(apiBaseUrl, fetchImpl = globalThis.fetch, lockManager = globalThis.navigator?.locks) {
  const baseUrl = String(apiBaseUrl || "").replace(/\/+$/, "");
  const origin = new URL(baseUrl, globalThis.location?.href || "http://localhost/").origin;
  const cached = tokenCache.get(origin);
  if (cached) return cached;

  const loadToken = async () => {
    const existing = tokenCache.get(origin);
    if (existing) return existing;

    const response = await fetchImpl(`${baseUrl}/security/csrf-token`, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "include"
    });
    if (!response?.ok) {
      const error = new Error("Không thể khởi tạo mã bảo mật cho yêu cầu.");
      error.code = "CSRF_BOOTSTRAP_FAILED";
      error.status = Number(response?.status) || 0;
      throw error;
    }

    const payload = await response.json();
    const token = typeof payload?.data?.csrfToken === "string" ? payload.data.csrfToken : "";
    if (token) tokenCache.set(origin, token);
    return token;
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
}
