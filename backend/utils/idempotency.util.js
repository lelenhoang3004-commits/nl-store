import crypto from "node:crypto";
import { AppError } from "./app-error.util.js";

export function isCheckoutIdempotencyEnabled() {
  return process.env.CHECKOUT_IDEMPOTENCY_ENABLED === "true";
}

export function requireIdempotencyKey(value) {
  const key = String(value || "").trim();
  if (!/^[A-Za-z0-9._~-]{16,128}$/.test(key)) {
    throw new AppError("A valid Idempotency-Key header is required.", 400, "IDEMPOTENCY_KEY_REQUIRED");
  }
  return key;
}

export function createIdempotencyRequestHash(actorScope, payload) {
  const canonical = canonicalize({ actorScope: String(actorScope), payload });
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function createCheckoutAttemptOrderCode(actorScope, checkoutAttemptId) {
  const key = requireIdempotencyKey(checkoutAttemptId);
  const digest = crypto.createHash("sha256")
    .update(`${String(actorScope)}:${key}`)
    .digest("hex")
    .slice(0, 24)
    .toUpperCase();
  return `ORD-${digest}`;
}

export function isDuplicateKeyError(error) {
  return error?.code === "ER_DUP_ENTRY" || Number(error?.errno) === 1062;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
}
