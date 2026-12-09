/**
 * CSRF protection middleware.
 * It uses a signed double-submit token and is enabled by default in production.
 */
import crypto from "node:crypto";
import { securityConfig } from "../config/security.config.js";
import { isVerifiedMomoIpnRequest } from "./momo-ipn-signature.middleware.js";
import { AppError } from "../utils/app-error.util.js";

export function issueCsrfToken(request, response) {
  const existingToken = request.signedCookies?.[securityConfig.csrf.cookieName];
  const token = typeof existingToken === "string" && /^[a-f0-9]{64}$/i.test(existingToken)
    ? existingToken
    : crypto.randomBytes(32).toString("hex");

  if (token !== existingToken) {
    response.cookie(securityConfig.csrf.cookieName, token, {
      httpOnly: true,
      secure: securityConfig.cookie.secure,
      sameSite: securityConfig.cookie.sameSite,
      signed: true,
      path: "/"
    });
  }

  return token;
}

export function csrfProtection(request, response, next) {
  if (!securityConfig.csrf.enabled) {
    return next();
  }

  if (!securityConfig.csrf.protectedMethods.includes(request.method)) {
    return next();
  }

  if (isVerifiedMomoIpnRequest(request)) return next();

  const cookieToken = request.signedCookies?.[securityConfig.csrf.cookieName];
  const headerToken = request.headers[securityConfig.csrf.headerName];

  const cookieBuffer = typeof cookieToken === "string" ? Buffer.from(cookieToken) : Buffer.alloc(0);
  const headerBuffer = typeof headerToken === "string" ? Buffer.from(headerToken) : Buffer.alloc(0);
  const tokenMatches = cookieBuffer.length === 64
    && headerBuffer.length === 64
    && /^[a-f0-9]{64}$/i.test(cookieToken)
    && /^[a-f0-9]{64}$/i.test(headerToken)
    && crypto.timingSafeEqual(cookieBuffer, headerBuffer);

  if (!tokenMatches) {
    return next(new AppError("CSRF token is missing or invalid.", 403, "CSRF_TOKEN_INVALID"));
  }

  return next();
}
