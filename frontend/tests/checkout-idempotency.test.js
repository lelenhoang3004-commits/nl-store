import test from "node:test";
import assert from "node:assert/strict";
import {
  clearCheckoutAttemptStatus,
  clearCheckoutIdempotencyKey,
  getCheckoutAttemptDetails,
  getCheckoutAttemptStatus,
  getCheckoutIdempotencyKey,
  getStoredCheckoutIdempotencyKey,
  setCheckoutAttemptStatus
} from "../customer/assets/js/checkout-idempotency.js";

function createStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

test("checkout retries reuse a persisted key across reloads for the same account", () => {
  const storage = createStorage();
  const cryptoProvider = { randomUUID: () => "12345678-1234-4234-8234-123456789012" };
  const first = getCheckoutIdempotencyKey(9, storage, cryptoProvider);
  const afterReload = getCheckoutIdempotencyKey(9, storage, { randomUUID: () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
  assert.equal(afterReload, first);
  assert.notEqual(getCheckoutIdempotencyKey(10, storage, { randomUUID: () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }), first);
});

test("legacy attempt recovery reads an existing key without creating a new one", () => {
  const storage = createStorage();
  assert.equal(getStoredCheckoutIdempotencyKey(9, storage), null);
  assert.equal(storage.getItem("nl-checkout-idempotency-v1:9"), null);

  const key = "12345678-1234-4234-8234-123456789012";
  storage.setItem("nl-checkout-idempotency-v1:9", key);
  assert.equal(getStoredCheckoutIdempotencyKey(9, storage), key);
  assert.equal(getStoredCheckoutIdempotencyKey(10, storage), null);
});

test("a completed checkout clears its key so a new order gets a fresh one", () => {
  const storage = createStorage();
  let sequence = 0;
  const cryptoProvider = { randomUUID: () => `12345678-1234-4234-8234-${String(++sequence).padStart(12, "0")}` };
  const first = getCheckoutIdempotencyKey(9, storage, cryptoProvider);
  clearCheckoutIdempotencyKey(9, storage);
  const next = getCheckoutIdempotencyKey(9, storage, cryptoProvider);
  assert.notEqual(next, first);
});

test("ambiguous checkout attempts persist their exact recovery key per account", () => {
  const storage = createStorage();
  const key = "12345678-1234-4234-8234-123456789012";
  assert.equal(setCheckoutAttemptStatus(9, "in_flight", storage, key), true);
  assert.equal(getCheckoutAttemptStatus(9, storage), "in_flight");
  assert.deepEqual(getCheckoutAttemptDetails(9, storage).attemptId, key);
  assert.equal(getCheckoutAttemptStatus(10, storage), null);
  assert.equal(setCheckoutAttemptStatus(9, "unknown", storage, key), true);
  assert.equal(getCheckoutAttemptStatus(9, storage), "unknown");
  assert.equal(clearCheckoutAttemptStatus(9, storage, "different-attempt"), false, "a stale recovery must not clear a newer checkout attempt");
  assert.equal(clearCheckoutAttemptStatus(9, storage, key), true);
  clearCheckoutAttemptStatus(9, storage);
  assert.equal(getCheckoutAttemptStatus(9, storage), null);
  assert.equal(setCheckoutAttemptStatus(9, "paid", storage), false);
});

test("legacy recovery metadata stays non-retriable unless the backend-correlated version is explicit", () => {
  const storage = createStorage();
  const key = "12345678-1234-4234-8234-123456789012";
  assert.equal(setCheckoutAttemptStatus(9, "unknown", storage, key, 1), true);
  assert.equal(getCheckoutAttemptDetails(9, storage).recoveryVersion, 1);
  assert.equal(setCheckoutAttemptStatus(9, "unknown", storage, key, 1), true);
  assert.equal(getCheckoutAttemptDetails(9, storage).recoveryVersion, 1);

  assert.equal(setCheckoutAttemptStatus(9, "unknown", storage, key, 2), true);
  assert.equal(getCheckoutAttemptDetails(9, storage).recoveryVersion, 2);
  storage.setItem("nl-checkout-attempt-v1:9", JSON.stringify({ status: "unknown", attemptId: key, recoveryVersion: 99 }));
  assert.equal(getCheckoutAttemptDetails(9, storage).recoveryVersion, 1, "unknown metadata versions cannot enable retries");
});
