import { refreshAdminTokens } from "./admin-refresh-coordinator.js";

// Refresh is isolated here to avoid recursive ApiClient calls during 401 recovery.
export async function refreshAccessToken() {
  try {
    const result = await refreshAdminTokens();
    return result.accessToken;
  } catch {
    return null;
  }
}
