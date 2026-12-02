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

test("schema repair can create the optional idempotency table without changing existing rows", async () => {
  const schema = (await readFile(new URL("../../database/repair_tidb_schema.sql", import.meta.url), "utf8")).toLowerCase();
  assert.match(schema, /create table if not exists `checkout_idempotency`/);
  assert.doesNotMatch(schema, /\bdrop\s+table\s+`?checkout_idempotency`?/);
  assert.doesNotMatch(schema, /\bdelete\s+from\s+`?checkout_idempotency`?/);
});

test("customer address book migration is additive and preserves a single default per account", async () => {
  const sql = (await readFile(new URL("../../database/migrations/20261202_customer_address_book.sql", import.meta.url), "utf8")).toLowerCase();
  assert.match(sql, /create table if not exists `customer_addresses`/);
  assert.match(sql, /unique key `uq_customer_addresses_default_user` \(`default_user_id`\)/);
  assert.match(sql, /key `idx_customer_addresses_user_updated` \(`user_id`, `updated_at`\)/);
  assert.match(sql, /insert into `customer_addresses`/);
  assert.match(sql, /not exists \(\s*select 1 from `customer_addresses`/);
  assert.doesNotMatch(sql, /\bdrop\s+|\btruncate\s+|\bdelete\s+from\s+|\bupdate\s+\w+\s+set\s+/);
});
