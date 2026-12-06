import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const sql = fs.readFileSync(path.join(root, "database", "repair_tidb_schema.sql"), "utf8");
const executableSql = sql.replace(/^\s*--.*$/gm, "").toLowerCase();

test("TiDB repair script creates the full baseline and migration table set", () => {
  assert.equal((executableSql.match(/create table if not exists/g) || []).length, 25);
  assert.match(executableSql, /create table if not exists `users`/);
  assert.match(executableSql, /create table if not exists `notification_reads`/);
  assert.match(executableSql, /create table if not exists `password_reset_tokens`/);
  assert.match(executableSql, /create table if not exists `customer_size_profiles`/);
  assert.match(executableSql, /create table if not exists `product_size_charts`/);
  assert.match(executableSql, /create table if not exists `checkout_idempotency`/);
});

test("TiDB repair script is additive and does not modify existing data", () => {
  assert.doesNotMatch(executableSql, /\bdrop\s+table\b|\bdelete\s+from\b|\btruncate\s+table\b|\breplace\s+into\b|\binsert\s+into\b|\bupdate\s+\w+\s+set\b/);
  assert.match(executableSql, /add column if not exists/);
  assert.match(executableSql, /create unique index if not exists/);
  assert.match(executableSql, /add constraint/);
});

test("TiDB total aliases use virtual generated columns that can be added online", () => {
  assert.match(executableSql, /`discount_amount` decimal\(12,2\) generated always as \(discount_total\) virtual/);
  assert.match(executableSql, /`tax_amount` decimal\(12,2\) generated always as \(tax_total\) virtual/);
  assert.match(executableSql, /`total_amount` decimal\(12,2\) generated always as \(grand_total\) virtual/);
});

test("TiDB repair preserves quoted migration defaults and does not duplicate inline keys", () => {
  assert.match(executableSql, /add column if not exists `status` varchar\(30\) not null default 'active'/);
  assert.doesNotMatch(executableSql, /add column if not exists `index`/);
  const phoneOtpCreate = executableSql.match(/create table if not exists `phone_otps` \([\s\S]*?\) engine=[\s\S]*?;/)?.[0] || "";
  const variantsCreate = executableSql.match(/create table if not exists `product_variants` \([\s\S]*?\) engine=[\s\S]*?;/)?.[0] || "";
  assert.equal((phoneOtpCreate.match(/idx_phone_otps_phone_created/g) || []).length, 1);
  assert.equal((variantsCreate.match(/fk_product_variants_product/g) || []).length, 1);
});
