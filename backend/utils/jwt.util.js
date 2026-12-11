/**
 * JWT utility.
 * It signs and verifies access and refresh tokens with separate secrets.
 */
import jwt from "jsonwebtoken";
import { appConfig } from "../config/app.config.js";

export function signAccessToken(payload) {
  return jwt.sign(payload, appConfig.jwtAccessSecret, {
    issuer: appConfig.jwtIssuer,
    audience: appConfig.jwtAudience,
    expiresIn: appConfig.jwtAccessExpiresIn
  });
}

export function signRefreshToken(payload, remember = false) {
  return jwt.sign(payload, appConfig.jwtRefreshSecret, {
    issuer: appConfig.jwtIssuer,
    audience: appConfig.jwtAudience,
    expiresIn: remember ? appConfig.jwtRememberRefreshExpiresIn : appConfig.jwtRefreshExpiresIn
  });
}

export function signPrivateMediaSessionToken(payload, ttlSeconds = 600, config = appConfig) {
  return jwt.sign({ ...payload, tokenUse: "private-media-session" }, config.jwtAccessSecret, {
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    expiresIn: Math.min(Math.max(Number(ttlSeconds) || 600, 30), 600)
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, appConfig.jwtAccessSecret, {
    issuer: appConfig.jwtIssuer,
    audience: appConfig.jwtAudience
  });
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, appConfig.jwtRefreshSecret, {
    issuer: appConfig.jwtIssuer,
    audience: appConfig.jwtAudience
  });
}

export function verifyPrivateMediaSessionToken(token, config = appConfig) {
  try {
    const payload = jwt.verify(token, config.jwtAccessSecret, {
      issuer: config.jwtIssuer,
      audience: config.jwtAudience
    });
    return payload?.tokenUse === "private-media-session" ? payload : null;
  } catch {
    return null;
  }
}
