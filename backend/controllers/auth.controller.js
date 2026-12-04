import crypto from "node:crypto";
import { appConfig } from "../config/app.config.js";
import { BaseController } from "./base.controller.js";
import { AuthService } from "../services/auth.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";
import { clearRefreshCookie, createRefreshCookieOptions } from "../utils/token.util.js";
import { logger } from "../utils/logger.util.js";
import { AUTH_ROLES } from "../config/auth.config.js";

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export class AuthController extends BaseController {
  constructor(service = new AuthService()) { super(); this.service = service; }

  login = asyncHandler(async (req, res) => {
    const audience = resolveRefreshAudience(req);
    let result;
    try { result = await this.service.login(req.body, audience); }
    catch (error) {
      if (Number(error?.statusCode || 0) < 500) await this.service.recordAuthenticationEvent?.({ action: "login.failure", outcome: "failure", audience, ipAddress: req.ip, userAgent: req.get?.("user-agent") });
      throw error;
    }
    await this.service.recordAuthenticationEvent?.({ actorId: result.user?.id, actorRole: result.user?.role, action: "login.success", audience, ipAddress: req.ip, userAgent: req.get?.("user-agent") });
    this.setRefreshCookie(res, result, Boolean(req.body.remember));
    return this.sendSuccess(res, publicTokenResult(result), "Đăng nhập thành công.");
  });
  shipperLogin = asyncHandler(async (req, res) => {
    let result;
    try { result = await this.service.loginShipper(req.body); }
    catch (error) {
      if (Number(error?.statusCode || 0) < 500) await this.service.recordAuthenticationEvent?.({ action: "login.failure", outcome: "failure", audience: "shipper", ipAddress: req.ip, userAgent: req.get?.("user-agent") });
      throw error;
    }
    await this.service.recordAuthenticationEvent?.({ actorId: result.user?.id, actorRole: result.user?.role, action: "login.success", audience: "shipper", ipAddress: req.ip, userAgent: req.get?.("user-agent") });
    this.setRefreshCookie(res, result, Boolean(req.body.remember));
    return this.sendSuccess(res, publicTokenResult(result), "Shipper signed in.");
  });
  register = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.register(req.body), "Đăng ký thành công.", 201));
  forgotPassword = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.forgotPassword(req.body), "Nếu email hợp lệ, mã xác thực đã được gửi."));
  resetPassword = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.resetPassword(req.body), "Mật khẩu đã được đặt lại thành công."));
  sendPhoneOtp = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.sendPhoneOtp(req.body.phone), "Mã OTP đã được tạo."));
  verifyPhoneOtp = asyncHandler(async (req, res) => {
    const result = await this.service.verifyPhoneOtp(req.body); this.setRefreshCookie(res, result, true);
    return this.sendSuccess(res, publicTokenResult(result), "Xác thực và đăng nhập thành công.");
  });
  oauthStart = provider => asyncHandler(async (req, res) => {
    res.setHeader("Cross-Origin-Opener-Policy", "unsafe-none");
    const state = createOAuthState(provider);
    res.cookie(oauthStateCookieName(provider), state, {
      httpOnly: true,
      secure: appConfig.isProduction,
      sameSite: "lax",
      signed: true,
      maxAge: OAUTH_STATE_TTL_MS,
      path: `${appConfig.apiPrefix}/auth/${provider}/callback`
    });
    const authorizationUrl = this.service.getOAuthAuthorization(provider, state);
    return res.redirect(authorizationUrl);
  });
  oauthCallback = provider => asyncHandler(async (req, res) => {
    res.setHeader("Cross-Origin-Opener-Policy", "unsafe-none");

    if (req.query.error) {
      const message = req.query.error_description || req.query.error;
      return redirectOAuthError(res, String(message), provider);
    }

    if (!req.query.code) {
      return redirectOAuthError(res, "OAuth không trả về mã xác thực.", provider);
    }

    const stateCookieName = oauthStateCookieName(provider);
    const expectedState = req.signedCookies?.[stateCookieName];
    res.clearCookie(stateCookieName, {
      httpOnly: true,
      secure: appConfig.isProduction,
      sameSite: "lax",
      path: `${appConfig.apiPrefix}/auth/${provider}/callback`
    });

    if (!isValidOAuthState(req.query.state, provider) || !safeEqual(req.query.state, expectedState)) {
      return redirectOAuthError(res, "Phiên đăng nhập OAuth không hợp lệ hoặc đã hết hạn.", provider);
    }

    try {
      const result = await this.service.handleOAuthCallback(provider, req.query.code);
      this.setRefreshCookie(res, result, true);

      const redirectUrl = createOAuthSuccessRedirectUrl(appConfig.customerAuthCallbackUrl, {
        token: result.accessToken,
        user: Buffer.from(JSON.stringify(result.user)).toString("base64url"),
        provider
      });

      if (provider === "google") {
        logger.info("[Google OAuth] token created", {
          userId: result.user?.id,
          email: result.user?.email
        });
        logger.info("[Google OAuth] callback url", {
          redirectUrl: redactOAuthToken(redirectUrl)
        });
        logger.info("[Google OAuth] redirect url", {
          redirectUrl: redactOAuthToken(redirectUrl)
        });
      }

      return res.redirect(redirectUrl);
    } catch (error) {
      if (provider === "google") {
        logger.error("[Google OAuth] callback failed", {
          message: error?.message,
          code: error?.code
        });
      }
      return redirectOAuthError(res, error.message || "Đăng nhập OAuth thất bại.", provider);
    }
  });
  refresh = asyncHandler(async (req, res) => {
    const audience = resolveRefreshAudience(req);
    const cookieName = refreshCookieNameForAudience(audience);
    const refreshToken = req.body?.refreshToken
      || req.signedCookies?.[cookieName]
      || req.signedCookies?.[appConfig.refreshCookieName];
    const result = await this.service.refresh(refreshToken, audience);
    this.setRefreshCookie(res, result, result.remember);
    return this.sendSuccess(res, publicTokenResult(result), "Token refreshed successfully.");
  });
  shipperRefresh = asyncHandler(async (req, res) => {
    const refreshToken = req.body?.refreshToken || req.signedCookies?.[appConfig.shipperRefreshCookieName];
    const result = await this.service.refresh(refreshToken, "shipper");
    this.setRefreshCookie(res, result, result.remember);
    return this.sendSuccess(res, publicTokenResult(result), "Shipper session refreshed.");
  });
  shipperLogout = asyncHandler(async (req, res) => {
    await this.service.logout(req.body?.refreshToken || req.signedCookies?.[appConfig.shipperRefreshCookieName], "shipper");
    res.clearCookie(appConfig.shipperRefreshCookieName, { httpOnly: true, secure: appConfig.isProduction, sameSite: appConfig.isProduction ? "none" : "lax", signed: true, path: appConfig.shipperRefreshCookiePath });
    return this.sendSuccess(res, null, "Shipper signed out.");
  });
  logout = asyncHandler(async (req, res) => {
    const audience = resolveRefreshAudience(req);
    const cookieName = refreshCookieNameForAudience(audience);
    await this.service.logout(req.body?.refreshToken || req.signedCookies?.[cookieName] || req.signedCookies?.[appConfig.refreshCookieName], audience);
    clearRefreshCookie(res, cookieName);
    return this.sendSuccess(res, null, "Logout successful.");
  });
  me = asyncHandler(async (req, res) => {
    const user = await this.service.getCurrentUser(req.user.id);
    return this.sendSuccess(res, { user }, "Current session retrieved successfully.");
  });
  setRefreshCookie(res, result, remember) {
    const role = String(result.user?.role || "").toUpperCase();
    const cookieName = role === AUTH_ROLES.SHIPPER ? appConfig.shipperRefreshCookieName : [AUTH_ROLES.ADMIN, AUTH_ROLES.STAFF].includes(role) ? appConfig.adminRefreshCookieName : appConfig.customerRefreshCookieName;
    const options = createRefreshCookieOptions(remember);
    if (role === AUTH_ROLES.SHIPPER) options.path = appConfig.shipperRefreshCookiePath;
    res.cookie(cookieName, result.refreshToken, options);
  }
}
function publicTokenResult(r) { return { user: r.user, accessToken: r.accessToken, tokenType: r.tokenType, expiresIn: r.expiresIn }; }

function resolveRefreshAudience(request) {
  const value = String(request.get?.("X-Auth-Audience") || request.body?.audience || "customer").toLowerCase();
  return value === "admin" ? "admin" : value === "shipper" ? "shipper" : "customer";
}

function refreshCookieNameForAudience(audience) {
  return audience === "admin" ? appConfig.adminRefreshCookieName : audience === "shipper" ? appConfig.shipperRefreshCookieName : appConfig.customerRefreshCookieName;
}

function createOAuthState(provider) {
  const payload = Buffer.from(JSON.stringify({
    provider,
    nonce: crypto.randomBytes(24).toString("hex"),
    expiresAt: Date.now() + OAUTH_STATE_TTL_MS
  })).toString("base64url");
  const signature = signOAuthState(payload);
  return `${payload}.${signature}`;
}

function isValidOAuthState(value, provider) {
  try {
    const [payload, signature, extra] = String(value || "").split(".");
    if (!payload || !signature || extra) return false;

    const expectedSignature = signOAuthState(payload);
    const providedBuffer = Buffer.from(signature, "base64url");
    const expectedBuffer = Buffer.from(expectedSignature, "base64url");
    if (providedBuffer.length !== expectedBuffer.length) return false;
    if (!crypto.timingSafeEqual(providedBuffer, expectedBuffer)) return false;

    const state = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return state.provider === provider
      && Number.isFinite(Number(state.expiresAt))
      && Number(state.expiresAt) >= Date.now();
  } catch {
    return false;
  }
}

function signOAuthState(payload) {
  return crypto
    .createHmac("sha256", appConfig.cookieSecret)
    .update(payload)
    .digest("base64url");
}

function oauthStateCookieName(provider) {
  return `fashion_oauth_${provider}_state`;
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function oauthProviderLabel(provider) {
  return provider === "google" ? "Google" : provider === "facebook" ? "Facebook" : "OAuth";
}
function createOAuthSuccessRedirectUrl(callbackUrl, params) {
  const url = new URL(callbackUrl);
  const rawHash = url.hash.replace(/^#/, "");
  const separatorIndex = rawHash.indexOf("?");
  const route = (separatorIndex >= 0 ? rawHash.slice(0, separatorIndex) : rawHash) || "auth-callback";
  const hashParams = new URLSearchParams(separatorIndex >= 0 ? rawHash.slice(separatorIndex + 1) : "");

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      hashParams.set(key, String(value));
    }
  });

  url.hash = [route, hashParams.toString()].filter(Boolean).join("?");
  return url.toString();
}

function redirectOAuthError(res, message, provider = "google") {
  const url = new URL(appConfig.customerAuthCallbackUrl);
  const params = new URLSearchParams({ error: message, provider });
  url.hash = `login?${params.toString()}`;
  return res.redirect(url.toString());
}

function redactOAuthToken(redirectUrl) {
  return redirectUrl.replace(/([?&]token=)[^&]+/i, "$1[REDACTED]");
}

