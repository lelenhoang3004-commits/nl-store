/**
 * Authentication middleware.
 * It verifies Bearer access tokens and attaches the authenticated principal to request.user.
 */
import { AppError } from "../utils/app-error.util.js";
import { verifyAccessToken } from "../utils/jwt.util.js";
import { parseBearerToken } from "../utils/token.util.js";
import { AuthRepository } from "../repositories/auth.repository.js";
import { appConfig } from "../config/app.config.js";
import { hasCurrentPrivateMediaSession, setPrivateMediaSessionCookie } from "../utils/token.util.js";

export function createAuthenticationMiddleware(repository = new AuthRepository()) {
  return function authenticate(request, response, next) {
    const token = parseBearerToken(request.headers.authorization || "");

    if (!token) {
      return next(new AppError("Access token is required.", 401, "ACCESS_TOKEN_REQUIRED"));
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      return next(new AppError("Access token is invalid or expired.", 401, "INVALID_ACCESS_TOKEN"));
    }

    return Promise.resolve(repository.getAuthVersion(payload.sub))
      .then((currentVersion) => {
        const tokenVersion = Number(payload.authVersion ?? 0);
        if (currentVersion === null || !Number.isSafeInteger(tokenVersion) || tokenVersion !== Number(currentVersion)) {
          return next(new AppError("Access token has been revoked.", 401, "ACCESS_TOKEN_REVOKED"));
        }

        const role = String(payload.role || "").toUpperCase();
        const audience = payload.sessionAudience || (["ADMIN", "STAFF"].includes(role) ? "admin" : role === "SHIPPER" ? "shipper" : "customer");
        request.user = {
          id: payload.sub,
          role,
          permissions: payload.permissions || [],
          sessionAudience: audience,
          authVersion: Number(currentVersion)
        };
        if (response.locals) response.locals.authenticatedPrincipal = request.user;
        if (!hasCurrentPrivateMediaSession(request, request.user, appConfig)) {
          setPrivateMediaSessionCookie(response, request.user, appConfig);
        }
        return next();
      })
      .catch(next);
  };
}

export const authenticate = createAuthenticationMiddleware();

export function optionalAuthenticate(request, response, next) {
  if (!parseBearerToken(request.headers.authorization || "")) return next();
  return authenticate(request, response, next);
}

export function authenticateShipper(request, response, next) {
  return authenticate(request, response, (error) => {
    if (error) return next(error);
    if (request.user?.role !== "SHIPPER" || request.user?.sessionAudience !== "shipper") {
      return next(new AppError("Shipper session is required.", 403, "SHIPPER_SESSION_REQUIRED"));
    }
    return next();
  });
}
