import { API_CONFIG } from "./api.config.js?v=20261202-csrf-v1";
import { clearCsrfToken as clearSharedCsrfToken, getCsrfToken as getSharedCsrfToken } from "../../../assets/js/csrf-token.js?v=20261202-csrf-v1";

let csrfTokenPromise = null;

// CSRF token bootstrap for cookie-backed unsafe requests.
export async function getCsrfToken() {
  if (!API_CONFIG.csrf.enabled) {
    return "";
  }

  if (!csrfTokenPromise) {
    csrfTokenPromise = getSharedCsrfToken(API_CONFIG.baseURL).catch((error) => {
      csrfTokenPromise = null;
      throw error;
    });
  }
  return csrfTokenPromise;
}

export function clearCsrfToken() {
  csrfTokenPromise = null;
  clearSharedCsrfToken(API_CONFIG.baseURL);
}

// Bootstrap a safe token when the admin bundle loads so clicks do not wait on network.
void getCsrfToken().catch(() => {});
