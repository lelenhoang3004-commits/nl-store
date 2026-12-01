import test from "node:test";
import assert from "node:assert/strict";
import {
  clearCheckoutAttemptStatus,
  clearCheckoutIdempotencyKey,
  getCheckoutAttemptStatus,
  getCheckoutIdempotencyKey,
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

test("a completed checkout clears its key so a new order gets a fresh one", () => {
  const storage = createStorage();
  let sequence = 0;
  const cryptoProvider = { randomUUID: () => `12345678-1234-4234-8234-${String(++sequence).padStart(12, "0")}` };
  const first = getCheckoutIdempotencyKey(9, storage, cryptoProvider);
  clearCheckoutIdempotencyKey(9, storage);
  const next = getCheckoutIdempotencyKey(9, storage, cryptoProvider);
  assert.notEqual(next, first);
});

test("ambiguous checkout attempts persist per account until explicitly reconciled", () => {
  const storage = createStorage();
  assert.equal(setCheckoutAttemptStatus(9, "in_flight", storage), true);
  assert.equal(getCheckoutAttemptStatus(9, storage), "in_flight");
  assert.equal(getCheckoutAttemptStatus(10, storage), null);
  assert.equal(setCheckoutAttemptStatus(9, "unknown", storage), true);
  assert.equal(getCheckoutAttemptStatus(9, storage), "unknown");
  clearCheckoutAttemptStatus(9, storage);
  assert.equal(getCheckoutAttemptStatus(9, storage), null);
  assert.equal(setCheckoutAttemptStatus(9, "paid", storage), false);
});
