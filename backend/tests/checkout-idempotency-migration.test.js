import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("checkout idempotency migration is additive, actor-scoped, and unique per key", async () => {
  const sql = (await readFile(new URL("../../database/migrations/20261130_checkout_idempotency.sql", import.meta.url), "utf8")).toLowerCase();
  assert.match(sql, /create table if not exists `checkout_idempotency`/);
  assert.match(sql, /unique key `uq_checkout_idempotency_actor_key` \(`actor_scope`, `idempotency_key`\)/);
  assert.match(sql, /`request_hash` char\(64\)/);
  assert.match(sql, /`response_json` json/);
  assert.doesNotMatch(sql, /\bdrop\s+|\btruncate\s+|\bdelete\s+from\s+|\bupdate\s+\w+\s+set\s+/);
});

test("QA migration runner refuses to connect without explicit confirmation and a QA database name", async () => {
  const script = await readFile(new URL("../scripts/apply-checkout-idempotency-qa.js", import.meta.url), "utf8");
  const confirmationCheck = script.indexOf("CHECKOUT_IDEMPOTENCY_QA_CONFIRMED !== \"YES\"");
  const qaNameCheck = script.indexOf("databaseConfig.database");
  const connectCall = script.indexOf("mysql.createConnection");
  assert.ok(confirmationCheck >= 0);
  assert.ok(qaNameCheck > confirmationCheck);
  assert.ok(connectCall > qaNameCheck);
  assert.match(script, /uq_checkout_idempotency_actor_key/);
});
