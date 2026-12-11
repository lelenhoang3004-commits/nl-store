/**
 * Token utility.
 * It handles bearer parsing and secure refresh-token cookie options.
 */
import { appConfig } from "../config/app.config.js";
import { parseDurationToMs } from "./duration.util.js";
import { signPrivateMediaSessionToken, verifyPrivateMediaSessionToken } from "./jwt.util.js";

export const PRIVATE_MEDIA_SESSION_TTL_SECONDS = 600;

const PRIVATE_MEDIA_COOKIE_NAMES = Object.freeze({
  customer: "fashion_customer_media_session",
  admin: "fashion_admin_media_session",
  shipper: "fashion_shipper_media_session"
});

export function parseBearerToken(authorizationHeader = "") {
  const [scheme, token] = authorizationHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    return null;
  }

  return token;
}

export function createRefreshCookieOptions(remember = false) {
  const maxAge = parseDurationToMs(
    remember ? appConfig.jwtRememberRefreshExpiresIn : appConfig.jwtRefreshExpiresIn,
    remember ? 30 * 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000
  );

  return {
    httpOnly: true,
    secure: appConfig.isProduction,
    sameSite: appConfig.isProduction ? "none" : "lax",
    signed: true,
    path: appConfig.refreshCookiePath,
    maxAge
  };
}

export function clearRefreshCookie(response, cookieName = appConfig.customerRefreshCookieName) {
  response.clearCookie(cookieName, {
    httpOnly: true,
    secure: appConfig.isProduction,
    sameSite: appConfig.isProduction ? "none" : "lax",
    signed: true,
    path: appConfig.refreshCookiePath
  });
}

export function privateMediaSessionCookieName(audience) {
  return PRIVATE_MEDIA_COOKIE_NAMES[String(audience || "").toLowerCase()] || null;
}

export function privateMediaSessionCookieOptions(config = appConfig) {
  const prefix = String(config.apiPrefix || "/api/v1").replace(/\/+$/, "");
  return {
    httpOnly: true,
    secure: Boolean(config.isProduction),
    sameSite: "strict",
    path: `${prefix}/media/private`,
    maxAge: PRIVATE_MEDIA_SESSION_TTL_SECONDS * 1000
  };
}

export function setPrivateMediaSessionCookie(response, principal, config = appConfig) {
  const audience = String(principal?.sessionAudience || "").toLowerCase();
  const cookieName = privateMediaSessionCookieName(audience);
  if (!cookieName || !principal?.id || typeof response?.cookie !== "function") return false;
  const token = signPrivateMediaSessionToken({
    sub: String(principal.id),
    role: String(principal.role || "").toUpperCase(),
    sessionAudience: audience,
    authVersion: Number(principal.authVersion ?? 0)
  }, PRIVATE_MEDIA_SESSION_TTL_SECONDS, config);
  response.cookie(cookieName, token, privateMediaSessionCookieOptions(config));
  return true;
}

export function clearPrivateMediaSessionCookie(response, audience, config = appConfig) {
  const cookieName = privateMediaSessionCookieName(audience);
  if (!cookieName || typeof response?.clearCookie !== "function") return false;
  const { maxAge: _maxAge, ...options } = privateMediaSessionCookieOptions(config);
  response.clearCookie(cookieName, options);
  return true;
}

export function hasCurrentPrivateMediaSession(request, principal, config = appConfig, refreshWithinSeconds = 90) {
  const audience = String(principal?.sessionAudience || "").toLowerCase();
  const cookieName = privateMediaSessionCookieName(audience);
  const token = cookieName ? request?.cookies?.[cookieName] : null;
  const session = token ? verifyPrivateMediaSessionToken(token, config) : null;
  return Boolean(session
    && String(session.sub) === String(principal?.id)
    && String(session.role).toUpperCase() === String(principal?.role || "").toUpperCase()
    && String(session.sessionAudience).toLowerCase() === audience
    && Number(session.authVersion ?? 0) === Number(principal?.authVersion ?? 0)
    && Number(session.exp) > Math.floor(Date.now() / 1000) + refreshWithinSeconds);
}
