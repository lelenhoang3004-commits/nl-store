const STORAGE_PREFIX = "nl-checkout-idempotency-v1:";
const ATTEMPT_PREFIX = "nl-checkout-attempt-v1:";
const INTENT_STORAGE_PREFIX = "nl-checkout-idempotency-v2:";
const INTENT_ATTEMPT_PREFIX = "nl-checkout-attempt-v2:";
const KEY_PATTERN = /^[A-Za-z0-9._~-]{16,128}$/;
const ATTEMPT_STATES = new Set(["in_flight", "unknown"]);

export function getCheckoutAttemptDetails(userId, storage = globalThis.localStorage, intentId = null) {
  try {
    return parseCheckoutAttemptDetails(storage?.getItem(getCheckoutAttemptStorageKey(userId, intentId)));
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
      intentId: KEY_PATTERN.test(String(value.intentId || "")) ? value.intentId : null,
      recoveryVersion: Number(value.recoveryVersion) === 2 ? 2 : 1
    };
  } catch {
    return null;
  }
}

export function getCheckoutAttemptStorageKey(userId, intentId = null) {
  return KEY_PATTERN.test(String(intentId || ""))
    ? `${INTENT_ATTEMPT_PREFIX}${String(userId || "authenticated")}:${intentId}`
    : `${ATTEMPT_PREFIX}${String(userId || "authenticated")}`;
}

export function getStoredCheckoutIdempotencyKey(userId, storage = globalThis.localStorage, intentId = null) {
  try {
    const key = storage?.getItem(getIdempotencyStorageKey(userId, intentId)) || "";
    return KEY_PATTERN.test(key) ? key : null;
  } catch {
    return null;
  }
}

export function getCheckoutIdempotencyKey(userId, storage = globalThis.localStorage, cryptoProvider = globalThis.crypto, intentId = null) {
  const storageKey = getIdempotencyStorageKey(userId, intentId);
  try {
    const existing = storage?.getItem(storageKey);
    if (existing && KEY_PATTERN.test(existing)) return existing;
  } catch {}

  // A purchase intent is already a cryptographically random, cross-tab shared
  // identifier. Reuse it as the idempotency key so simultaneous tabs cannot
  // race while independently creating different keys for the same intent.
  const key = KEY_PATTERN.test(String(intentId || "")) ? String(intentId) : createKey(cryptoProvider);
  try { storage?.setItem(storageKey, key); } catch {}
  return key;
}

export function setStoredCheckoutIdempotencyKey(userId, key, storage = globalThis.localStorage, intentId = null) {
  const validKey = KEY_PATTERN.test(String(key || "")) ? String(key) : null;
  if (!validKey) return false;
  try {
    storage?.setItem(getIdempotencyStorageKey(userId, intentId), validKey);
    return true;
  } catch {
    return false;
  }
}

export function clearCheckoutIdempotencyKey(userId, storage = globalThis.localStorage, expectedKey = null, intentId = null) {
  try {
    const storageKey = getIdempotencyStorageKey(userId, intentId);
    if (expectedKey && storage?.getItem(storageKey) !== expectedKey) return false;
    storage?.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

export function getCheckoutAttemptStatus(userId, storage = globalThis.localStorage, intentId = null) {
  return getCheckoutAttemptDetails(userId, storage, intentId)?.status || null;
}

export function setCheckoutAttemptStatus(userId, status, storage = globalThis.localStorage, attemptId = null, recoveryVersion = 2, intentId = null) {
  if (!ATTEMPT_STATES.has(status)) return false;
  try {
    const validAttemptId = KEY_PATTERN.test(String(attemptId || "")) ? String(attemptId) : null;
    const validIntentId = KEY_PATTERN.test(String(intentId || "")) ? String(intentId) : null;
    storage?.setItem(getCheckoutAttemptStorageKey(userId, validIntentId), JSON.stringify({
      status,
      updatedAt: Date.now(),
      ...(validAttemptId ? { attemptId: validAttemptId, recoveryVersion: Number(recoveryVersion) === 2 ? 2 : 1 } : {}),
      ...(validIntentId ? { intentId: validIntentId } : {})
    }));
    return true;
  } catch {
    return false;
  }
}

export function clearCheckoutAttemptStatus(userId, storage = globalThis.localStorage, expectedAttemptId = null, intentId = null) {
  try {
    const storageKey = getCheckoutAttemptStorageKey(userId, intentId);
    const details = getCheckoutAttemptDetails(userId, storage, intentId);
    if (expectedAttemptId && details?.attemptId !== expectedAttemptId) return false;
    storage?.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

export function clearCheckoutStorageForAccount(userId, storage = globalThis.localStorage) {
  if (!storage) return 0;
  const accountId = String(userId || "authenticated").trim();
  const exactKeys = [
    `${STORAGE_PREFIX}${accountId}`,
    `${ATTEMPT_PREFIX}${accountId}`
  ];
  const scopedPrefixes = [
    `${INTENT_STORAGE_PREFIX}${accountId}:`,
    `${INTENT_ATTEMPT_PREFIX}${accountId}:`
  ];
  const keysToRemove = new Set(exactKeys);
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && scopedPrefixes.some((prefix) => key.startsWith(prefix))) keysToRemove.add(key);
    }
    let removed = 0;
    for (const key of keysToRemove) {
      if (storage.getItem(key) !== null) {
        storage.removeItem(key);
        removed += 1;
      }
    }
    return removed;
  } catch {
    return 0;
  }
}

export function createCheckoutIntentId(cryptoProvider = globalThis.crypto) {
  return createKey(cryptoProvider);
}

export function isCheckoutIntentId(value) {
  return KEY_PATTERN.test(String(value || ""));
}

function getIdempotencyStorageKey(userId, intentId = null) {
  const accountId = String(userId || "authenticated");
  return KEY_PATTERN.test(String(intentId || ""))
    ? `${INTENT_STORAGE_PREFIX}${accountId}:${intentId}`
    : `${STORAGE_PREFIX}${accountId}`;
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
