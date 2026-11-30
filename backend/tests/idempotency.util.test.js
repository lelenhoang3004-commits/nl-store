import test from "node:test";
import assert from "node:assert/strict";
import { createIdempotencyRequestHash, isDuplicateKeyError, requireIdempotencyKey } from "../utils/idempotency.util.js";

test("idempotency key accepts bounded URL-safe identifiers and rejects missing or unsafe values", () => {
  assert.equal(requireIdempotencyKey("12345678-1234-4234-8234-123456789012"), "12345678-1234-4234-8234-123456789012");
  assert.throws(() => requireIdempotencyKey(""), { code: "IDEMPOTENCY_KEY_REQUIRED" });
  assert.throws(() => requireIdempotencyKey("short"), { code: "IDEMPOTENCY_KEY_REQUIRED" });
  assert.throws(() => requireIdempotencyKey("12345678/unsafe"), { code: "IDEMPOTENCY_KEY_REQUIRED" });
});

test("request fingerprint is stable across object key order and bound to actor identity", () => {
  const first = createIdempotencyRequestHash("customer:17", { name: "A", address: { ward: "1", city: "HCM" } });
  const reordered = createIdempotencyRequestHash("customer:17", { address: { city: "HCM", ward: "1" }, name: "A" });
  const otherActor = createIdempotencyRequestHash("customer:18", { name: "A", address: { ward: "1", city: "HCM" } });
  assert.equal(first, reordered);
  assert.notEqual(first, otherActor);
});

test("duplicate-key detection recognizes MySQL and TiDB duplicate constraint errors", () => {
  assert.equal(isDuplicateKeyError({ code: "ER_DUP_ENTRY" }), true);
  assert.equal(isDuplicateKeyError({ errno: 1062 }), true);
  assert.equal(isDuplicateKeyError({ code: "ECONNRESET" }), false);
});
