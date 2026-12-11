/**
 * Application configuration.
 * Environment values are normalized here so the rest of the codebase avoids direct process.env usage.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { resolvePublicBackendOrigin } from "./public-backend-origin.js";
import { resolveGoogleOAuthCallbackUrl } from "./google-oauth-callback.js";
import { parseDurationToMs } from "../utils/duration.util.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, "..");
const projectRoot = path.resolve(backendRoot, "..");

// Always load the project environment regardless of the process working directory.
// A backend/.env file, when present, can override project-level values for backend-only deployments.
dotenv.config({ path: path.join(projectRoot, ".env") });
dotenv.config({ path: path.join(backendRoot, ".env"), override: true });

const jwtRefreshExpiresIn = resolveMinimumSessionLifetime(process.env.JWT_REFRESH_EXPIRES_IN, "30d");
const jwtRememberRefreshExpiresIn = resolveMinimumSessionLifetime(process.env.JWT_REMEMBER_REFRESH_EXPIRES_IN, "90d");
const publicBackendOrigin = resolvePublicBackendOrigin();

export const appConfig = Object.freeze({
  env: process.env.NODE_ENV || "development",
  isProduction: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT || 5000),
  apiPrefix: process.env.API_PREFIX || "/api/v1",
  publicBackendOrigin,
  clientOrigin: resolvePrimaryClientOrigin(),
  clientOrigins: resolveClientOrigins(),
  requestBodyLimit: process.env.REQUEST_BODY_LIMIT || "1mb",
  csrfEnabled: process.env.CSRF_ENABLED
    ? process.env.CSRF_ENABLED === "true"
    : process.env.NODE_ENV === "production",
  csrfCookieName: process.env.CSRF_COOKIE_NAME || "fashion_csrf_token",
  csrfHeaderName: process.env.CSRF_HEADER_NAME || "x-csrf-token",
  cookieSecret: process.env.COOKIE_SECRET || "change-this-cookie-secret",
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || "change-this-access-secret",
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || "change-this-refresh-secret",
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
  jwtRefreshExpiresIn,
  jwtRememberRefreshExpiresIn,
  jwtIssuer: process.env.JWT_ISSUER || "fashion-store-api",
  jwtAudience: process.env.JWT_AUDIENCE || "fashion-store-admin",
  refreshCookieName: process.env.REFRESH_COOKIE_NAME || "fashion_refresh_token",
  customerRefreshCookieName: process.env.CUSTOMER_REFRESH_COOKIE_NAME || "fashion_customer_refresh_token",
  adminRefreshCookieName: process.env.ADMIN_REFRESH_COOKIE_NAME || "fashion_admin_refresh_token",
  shipperRefreshCookieName: process.env.SHIPPER_REFRESH_COOKIE_NAME || "fashion_shipper_refresh_token",
  shipperRefreshCookiePath: process.env.SHIPPER_REFRESH_COOKIE_PATH || "/api/v1/shipper/auth",
  refreshCookiePath: process.env.REFRESH_COOKIE_PATH || "/api/v1/auth",
  uploadMaxFileSize: Number(process.env.UPLOAD_MAX_FILE_SIZE || 5 * 1024 * 1024),
  uploadImageMaxFileSize: Number(process.env.UPLOAD_IMAGE_MAX_FILE_SIZE || 5 * 1024 * 1024),
  uploadAllowedImageTypes: (process.env.UPLOAD_ALLOWED_IMAGE_TYPES || "image/jpeg,image/png,image/webp")
    .split(",")
    .map((type) => type.trim())
    .filter(Boolean),
  uploadAllowedFileTypes: (process.env.UPLOAD_ALLOWED_FILE_TYPES || "application/pdf,text/plain,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    .split(",")
    .map((type) => type.trim())
    .filter(Boolean),
  r2AccountId: process.env.R2_ACCOUNT_ID || "",
  r2AccessKeyId: process.env.R2_ACCESS_KEY_ID || "",
  r2SecretAccessKey: process.env.R2_SECRET_ACCESS_KEY || "",
  r2BucketName: process.env.R2_BUCKET_NAME || "",
  r2PrivateAccessKeyId: process.env.R2_PRIVATE_ACCESS_KEY_ID || "",
  r2PrivateSecretAccessKey: process.env.R2_PRIVATE_SECRET_ACCESS_KEY || "",
  r2PrivateBucketName: process.env.R2_PRIVATE_BUCKET_NAME || "",
  // Private media writes are opt-in so the backend can be deployed in a read-compatible,
  // no-new-private-references phase before storage and rollback gates are cleared.
  privateMediaWritesEnabled: process.env.PRIVATE_MEDIA_WRITES_ENABLED === "true",
  r2Endpoint: process.env.R2_ENDPOINT || "",
  r2PublicUrl: process.env.R2_PUBLIC_URL || "",
  r2Region: process.env.R2_REGION || "auto",
  r2Folder: process.env.R2_FOLDER || "products",
  logLevel: process.env.LOG_LEVEL || (process.env.NODE_ENV === "production" ? "info" : "debug"),
  logToFile: process.env.LOG_TO_FILE !== "false",
  logToConsole: process.env.LOG_TO_CONSOLE !== "false",
  logRetentionDays: Number(process.env.LOG_RETENTION_DAYS || 14),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  rateLimitMaxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS || 300),
  authRateLimitWindowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  authRateLimitMaxRequests: Number(process.env.AUTH_RATE_LIMIT_MAX_REQUESTS || 20),
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  googleCallbackUrl: resolveGoogleOAuthCallbackUrl(process.env.GOOGLE_CALLBACK_URL, {
    isProduction: process.env.NODE_ENV === "production",
    frontendOrigin: productionFrontendOrigin(),
    localFallbackOrigin: publicBackendOrigin
  }),
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiChatbotEnabled: process.env.GEMINI_CHATBOT_ENABLED === "true",
  geminiFreeTierConfirmed: process.env.GEMINI_FREE_TIER_CONFIRMED === "true",
  geminiPrimaryModel: process.env.GEMINI_PRIMARY_MODEL || "gemini-3.5-flash-lite",
  geminiFallbackModel: process.env.GEMINI_FALLBACK_MODEL || "gemini-3.1-flash-lite",
  geminiSystemInstruction: process.env.GEMINI_SYSTEM_INSTRUCTION || "",
  facebookAppId: process.env.FACEBOOK_APP_ID || "",
  facebookAppSecret: process.env.FACEBOOK_APP_SECRET || "",
  facebookCallbackUrl: resolveOAuthCallbackUrl(
    process.env.FACEBOOK_CALLBACK_URL,
    "/api/v1/auth/facebook/callback"
  ),
  customerAuthCallbackUrl: resolveCustomerAuthCallbackUrl(),
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: Number(process.env.SMTP_PORT || 587) === 587 ? false : (process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : Number(process.env.SMTP_PORT || 587) === 465),
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFromName: process.env.SMTP_FROM_NAME || "N&L Store",
  smtpFromEmail: process.env.SMTP_FROM_EMAIL || "no-reply@nl-store.com",
  brevoApiKey: process.env.BREVO_API_KEY || "",
  brevoApiUrl: process.env.BREVO_API_URL || "https://api.brevo.com/v3/smtp/email",
  brevoFromName: process.env.BREVO_FROM_NAME || process.env.SMTP_FROM_NAME || "N&L Store",
  brevoFromEmail: process.env.BREVO_FROM_EMAIL || "",
  brevoEmailTimeoutMs: Number(process.env.BREVO_EMAIL_TIMEOUT_MS || 15000),
  passwordResetExpiresInSeconds: Number(process.env.PASSWORD_RESET_EXPIRES_IN_SECONDS || 600),
  passwordResetResendCooldownSeconds: Number(process.env.PASSWORD_RESET_RESEND_COOLDOWN_SECONDS || 60),
  passwordResetMaxAttempts: Number(process.env.PASSWORD_RESET_MAX_ATTEMPTS || 5),
  otpExpiresInSeconds: Number(process.env.OTP_EXPIRES_IN_SECONDS || 300),
  otpResendCooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 60),
  uploadRateLimitWindowMs: Number(process.env.UPLOAD_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  uploadRateLimitMaxRequests: Number(process.env.UPLOAD_RATE_LIMIT_MAX_REQUESTS || 60),
  shutdownTimeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS || 10000),
  publicPath: path.join(backendRoot, "public"),
  uploadPath: path.join(backendRoot, "uploads"),
  uploadImagePath: path.join(backendRoot, "uploads", "images"),
  uploadFilePath: path.join(backendRoot, "uploads", "files"),
  uploadTempPath: path.join(backendRoot, "uploads", "temp"),
  logsPath: path.join(backendRoot, "logs")
});

if (appConfig.isProduction && hasUnsafeAuthSecret(appConfig)) {
  throw new Error("Production authentication secrets must be changed before starting the backend.");
}

function hasUnsafeAuthSecret(config) {
  return [
    config.cookieSecret,
    config.jwtAccessSecret,
    config.jwtRefreshSecret
  ].some((secret) => !secret || secret.startsWith("change-this"));
}

function resolveMinimumSessionLifetime(configuredValue, minimumValue) {
  const configured = String(configuredValue || "").trim();
  if (!configured) return minimumValue;
  return parseDurationToMs(configured, 0) >= parseDurationToMs(minimumValue, 0)
    ? configured
    : minimumValue;
}

function resolvePrimaryClientOrigin() {
  if (process.env.NODE_ENV === "production") {
    return productionFrontendOrigin();
  }
  return process.env.CLIENT_ORIGIN || "http://127.0.0.1:5500";
}

export function resolveClientOrigins(env = process.env) {
  const defaultOrigins = env.NODE_ENV === "production"
    ? ""
    : "http://127.0.0.1:5500,http://localhost:5500";
  const configured = String(
    env.CLIENT_ORIGINS
      || env.CLIENT_ORIGIN
      || defaultOrigins
  )
    .split(",")
    .map(normalizeClientOrigin)
    .filter(Boolean);

  if (env.NODE_ENV === "production") {
    configured.push(normalizeClientOrigin(productionFrontendOrigin(env)));
    configured.push("https://nl-store.pages.dev");
  }

  return [...new Set(configured.filter((origin) => origin && !(env.NODE_ENV === "production" && isLoopbackOrigin(origin))))];
}

export function normalizeClientOrigin(value) {
  const input = String(value || "").trim();
  if (!input) return null;
  try {
    const url = new URL(input);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function isLoopbackOrigin(value) {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return hostname === "localhost" || hostname === "::1" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
  } catch {
    return false;
  }
}

function resolveCustomerAuthCallbackUrl() {
  if (process.env.NODE_ENV === "production") {
    return productionFrontendOrigin() + "/customer/index.html#auth-callback";
  }

  return process.env.CUSTOMER_AUTH_CALLBACK_URL
    || "http://127.0.0.1:5500/frontend/customer/index.html#auth-callback";
}

function productionFrontendOrigin(env = process.env) {
  return String(
    env.PUBLIC_FRONTEND_ORIGIN || "https://nl-store.pages.dev"
  ).replace(/\/$/, "");
}

function resolveOAuthCallbackUrl(configuredUrl, callbackPath) {
  const localFallback = "http://localhost:5000" + callbackPath;
  const value = String(configuredUrl || localFallback).trim();

  if (process.env.NODE_ENV !== "production" || !isLocalUrl(value)) {
    return value;
  }

  return publicBackendOrigin + callbackPath;
}

function isLocalUrl(value) {
  try {
    return ["localhost", "127.0.0.1"].includes(new URL(value).hostname);
  } catch {
    return true;
  }
}

