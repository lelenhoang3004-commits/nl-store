const STORAGE_PREFIX = "nl-checkout-idempotency-v1:";
const ATTEMPT_PREFIX = "nl-checkout-attempt-v1:";
const KEY_PATTERN = /^[A-Za-z0-9._~-]{16,128}$/;
const ATTEMPT_STATES = new Set(["in_flight", "unknown"]);

export function getCheckoutAttemptDetails(userId, storage = globalThis.localStorage) {
  try {
    return parseCheckoutAttemptDetails(storage?.getItem(getCheckoutAttemptStorageKey(userId)));
  } catch {
    return null;
  }
}

export function parseCheckoutAttemptDetails(serializedValue) {
  try {
    const value = typeof serializedValue === "string" ? JSON.parse(serializedValue || "null") : serializedValue;
    if (!ATTEMPT_STATES.has(value?.status)) return null;
    return {
      status: value.status,
      updatedAt: Number(value.updatedAt) || 0,
      attemptId: KEY_PATTERN.test(String(value.attemptId || "")) ? value.attemptId : null,
      recoveryVersion: Number(value.recoveryVersion) === 2 ? 2 : 1
    };
  } catch {
    return null;
  }
}

export function getCheckoutAttemptStorageKey(userId) {
  return `${ATTEMPT_PREFIX}${String(userId || "authenticated")}`;
}

export function getStoredCheckoutIdempotencyKey(userId, storage = globalThis.localStorage) {
  try {
    const key = storage?.getItem(`${STORAGE_PREFIX}${String(userId || "authenticated")}`) || "";
    return KEY_PATTERN.test(key) ? key : null;
  } catch {
    return null;
  }
}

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

export function clearCheckoutIdempotencyKey(userId, storage = globalThis.localStorage, expectedKey = null) {
  try {
    const storageKey = `${STORAGE_PREFIX}${String(userId || "authenticated")}`;
    if (expectedKey && storage?.getItem(storageKey) !== expectedKey) return false;
    storage?.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

export function getCheckoutAttemptStatus(userId, storage = globalThis.localStorage) {
  return getCheckoutAttemptDetails(userId, storage)?.status || null;
}

export function setCheckoutAttemptStatus(userId, status, storage = globalThis.localStorage, attemptId = null, recoveryVersion = 2) {
  if (!ATTEMPT_STATES.has(status)) return false;
  try {
    const validAttemptId = KEY_PATTERN.test(String(attemptId || "")) ? String(attemptId) : null;
    storage?.setItem(`${ATTEMPT_PREFIX}${String(userId || "authenticated")}`, JSON.stringify({
      status,
      updatedAt: Date.now(),
      ...(validAttemptId ? { attemptId: validAttemptId, recoveryVersion: Number(recoveryVersion) === 2 ? 2 : 1 } : {})
    }));
    return true;
  } catch {
    return false;
  }
}

export function clearCheckoutAttemptStatus(userId, storage = globalThis.localStorage, expectedAttemptId = null) {
  try {
    const storageKey = getCheckoutAttemptStorageKey(userId);
    const details = getCheckoutAttemptDetails(userId, storage);
    if (expectedAttemptId && details?.attemptId !== expectedAttemptId) return false;
    storage?.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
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
