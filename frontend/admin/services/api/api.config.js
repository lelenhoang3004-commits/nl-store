// Central API configuration for the admin frontend.
// app-config.js provides the production URL; this fallback is only for local development.
const DEFAULT_API_BASE_URL = globalThis.FASHION_API_BASE_URL ?? (
  ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
    ? "http://localhost:5000/api/v1"
    : "https://nl-store.onrender.com/api/v1"
);

export const API_CONFIG = Object.freeze({
  baseURL: DEFAULT_API_BASE_URL,
  timeout: 90000,
  retry: {
    attempts: 1,
    delay: 500,
    statuses: [408, 500, 502, 503, 504]
  },
  refreshEndpoint: "/auth/refresh",
  csrf: {
    // Match the backend's production-on default; deployments may opt out explicitly.
    enabled: globalThis.FASHION_CSRF_ENABLED !== false,
    endpoint: "/security/csrf-token",
    headerName: "X-CSRF-Token",
    protectedMethods: ["POST", "PUT", "PATCH", "DELETE"]
  },
  headers: {
    Accept: "application/json"
  },
  events: {
    unauthorized: "fashion-api:unauthorized",
    forbidden: "fashion-api:forbidden",
    serverError: "fashion-api:server-error"
  }
});
