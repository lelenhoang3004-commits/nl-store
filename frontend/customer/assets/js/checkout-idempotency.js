const STORAGE_PREFIX = "nl-checkout-idempotency-v1:";
const ATTEMPT_PREFIX = "nl-checkout-attempt-v1:";
const KEY_PATTERN = /^[A-Za-z0-9._~-]{16,128}$/;
const ATTEMPT_STATES = new Set(["in_flight", "unknown"]);

export function getCheckoutIdempotencyKey(userId, storage = globalThis.localStorage, cryptoProvider = globalThis.crypto) {
  const storageKey = `${STORAGE_PREFIX}${String(userId || "authenticated")}`;
  try {
    const existing = storage?.getItem(storageKey);
    if (existing && KEY_PATTERN.test(existing)) return existing;
  } catch {}

  const key = createKey(cryptoProvider);
  try { storage?.setItem(storageKey, key); } catch {}
  return key;
}

export function clearCheckoutIdempotencyKey(userId, storage = globalThis.localStorage) {
  try { storage?.removeItem(`${STORAGE_PREFIX}${String(userId || "authenticated")}`); } catch {}
}

export function getCheckoutAttemptStatus(userId, storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(`${ATTEMPT_PREFIX}${String(userId || "authenticated")}`) || "null");
    return ATTEMPT_STATES.has(value?.status) ? value.status : null;
  } catch {
    return null;
  }
}

export function setCheckoutAttemptStatus(userId, status, storage = globalThis.localStorage) {
  if (!ATTEMPT_STATES.has(status)) return false;
  try {
    storage?.setItem(`${ATTEMPT_PREFIX}${String(userId || "authenticated")}`, JSON.stringify({ status, updatedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function clearCheckoutAttemptStatus(userId, storage = globalThis.localStorage) {
  try { storage?.removeItem(`${ATTEMPT_PREFIX}${String(userId || "authenticated")}`); } catch {}
}

function createKey(cryptoProvider) {
  if (typeof cryptoProvider?.randomUUID === "function") return cryptoProvider.randomUUID();
  if (typeof cryptoProvider?.getRandomValues === "function") {
    const bytes = cryptoProvider.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
