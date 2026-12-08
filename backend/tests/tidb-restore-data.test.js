import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { generateRestoreDataSql } from "../../tools/generate-tidb-restore-data.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const syntheticDump = `
CREATE TABLE \`users\` (
  \`id\` bigint NOT NULL,
  \`email\` varchar(150),
  \`full_name\` varchar(150),
  \`password_hash\` varchar(255),
  \`refresh_token_hash\` varchar(255),
  \`refresh_token_expires_at\` datetime,
  \`last_login_at\` datetime,
  \`status\` varchar(20)
);
INSERT INTO \`users\` VALUES (1, 'qa@example.invalid', 'Sample Account', 'test-hash', 'fixture-refresh-token', '2030-01-01', '2026-01-01', 'active');
CREATE TABLE \`orders\` (\`id\` bigint NOT NULL, \`order_code\` varchar(40));
INSERT INTO \`orders\` VALUES (5, 'FIXTURE-ORDER-5');
CREATE TABLE \`phone_otps\` (\`id\` bigint NOT NULL, \`otp_hash\` varchar(255));
INSERT INTO \`phone_otps\` VALUES (7, 'fixture-otp-hash');
`;

test("restore SQL generation keeps only synthetic fixture rows and uses non-updating inserts", () => {
  const sql = generateRestoreDataSql(syntheticDump);
  const executableSql = sql.replace(/^\s*--.*$/gm, "").toLowerCase();

  assert.match(executableSql, /insert ignore into `users`/);
  assert.match(executableSql, /insert ignore into `orders`/);
  assert.doesNotMatch(executableSql, /phone_otps|refresh_token_hash|refresh_token_expires_at|last_login_at/);
  assert.doesNotMatch(executableSql, /\bdrop\s+table\b|\bdelete\s+from\b|\btruncate\s+table\b|\breplace\s+into\b|\bon\s+duplicate\s+key\s+update\b|\bupdate\s+\w+\s+set\b/);
  assert.match(executableSql, /qa@example\.invalid/);
  assert.doesNotMatch(executableSql, /fixture-refresh-token|fixture-otp-hash/);
});

test("restore SQL generation refuses malformed source rows", () => {
  assert.throws(() => generateRestoreDataSql(`
    CREATE TABLE \`users\` (\`id\` bigint NOT NULL, \`email\` varchar(150));
    INSERT INTO \`users\` VALUES (1);
  `), /row has 1 values but 2 columns/);
});

test("sensitive restore generator requires an explicit two-part opt-in before reading a dump", () => {
  const script = path.join(root, "tools", "generate-tidb-restore-data.js");
  const result = spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ALLOW_SENSITIVE_DATA_EXPORT: "" }
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Refusing to generate a customer-data restore file/);
  assert.doesNotMatch(result.stderr, /qa@example\.invalid|INSERT IGNORE INTO/i);
});
