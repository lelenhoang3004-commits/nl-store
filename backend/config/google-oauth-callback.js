const GOOGLE_CALLBACK_PATH = "/api/v1/auth/google/callback";

export function resolveGoogleOAuthCallbackUrl(configuredUrl, {
  isProduction = process.env.NODE_ENV === "production",
  frontendOrigin = process.env.PUBLIC_FRONTEND_ORIGIN || "https://nl-store.pages.dev",
  localFallbackOrigin = "http://localhost:5000"
} = {}) {
  if (!isProduction) {
    return String(configuredUrl || `${localFallbackOrigin}${GOOGLE_CALLBACK_PATH}`).trim();
  }

  const canonicalOrigin = new URL(frontendOrigin).origin;
  const canonicalCallback = `${canonicalOrigin}${GOOGLE_CALLBACK_PATH}`;
  const configured = String(configuredUrl || "").trim();

  if (!configured) return canonicalCallback;

  try {
    const candidate = new URL(configured);
    if (
      candidate.protocol === "https:"
      && candidate.origin === canonicalOrigin
      && candidate.pathname === GOOGLE_CALLBACK_PATH
      && !candidate.search
      && !candidate.hash
    ) {
      return candidate.toString();
    }
  } catch {
    // Invalid production values fall back to the fixed Pages callback.
  }

  return canonicalCallback;
}
