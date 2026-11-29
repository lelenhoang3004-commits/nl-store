import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const sql = fs.readFileSync(path.join(root, "database", "restore_tidb_data.sql"), "utf8");
const executableSql = sql.replace(/^\s*--.*$/gm, "").toLowerCase();

test("TiDB data restore uses INSERT IGNORE and contains no destructive or updating statements", () => {
  assert.ok((executableSql.match(/insert ignore into/g) || []).length >= 10);
  assert.doesNotMatch(executableSql, /\bdrop\s+table\b|\bdelete\s+from\b|\btruncate\s+table\b|\breplace\s+into\b|\bon\s+duplicate\s+key\s+update\b|\bupdate\s+\w+\s+set\b/);
  assert.doesNotMatch(executableSql, /\binsert\s+into\b/);
});

test("TiDB data restore includes baseline accounts and business data, excluding OTPs and old sessions", () => {
  for (const table of ["users", "categories", "products", "orders", "order_details", "payment_transactions"]) {
    assert.match(executableSql, new RegExp(`insert ignore into \`${table}\``));
  }
  assert.doesNotMatch(executableSql, /insert ignore into `phone_otps`/);
  assert.doesNotMatch(executableSql, /`refresh_token_hash`|`refresh_token_expires_at`|`last_login_at`/);
  assert.match(executableSql, /'admin@gmail\.com'/);
});
