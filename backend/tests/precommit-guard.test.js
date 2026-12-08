import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { inspectStagedFile, scanCommitRange } from "../../scripts/security/pre-commit-guard.js";

test("commit guard blocks SQL backups and local credential files even when force-staged", () => {
  assert.ok(inspectStagedFile("database/restore_tidb_data.sql", "INSERT IGNORE INTO users VALUES (...);").includes("database-dump"));
  assert.ok(inspectStagedFile("backend/.env.production", "TIDB_DATABASE_URL=redacted").includes("secret-file"));
  assert.ok(inspectStagedFile("exports/orders.csv", "order_id,total").includes("customer-data-export"));
});

test("commit guard allows schema migrations but blocks embedded customer records and hashes", () => {
  assert.deepEqual(
    inspectStagedFile("database/migrations/20261209_example_table.sql", "CREATE TABLE example_table (id BIGINT PRIMARY KEY);"),
    []
  );
  assert.ok(inspectStagedFile("database/migrations/20261209_seed_users.sql", "INSERT INTO users (email) VALUES ('buyer@example.invalid');").includes("personal-data-in-migration"));
  const syntheticHash = "$2b$12$" + "a".repeat(53);
  assert.ok(inspectStagedFile("backend/src/auth.js", `const hash = '${syntheticHash}';`).includes("password-hash"));
});

test("commit guard accepts public datasets and synthetic test addresses", () => {
  assert.deepEqual(
    inspectStagedFile("tools/data/vietnam-administrative-2025-source.csv", "code,name,level\n001,Sample,ward"),
    []
  );
  assert.deepEqual(
    inspectStagedFile("frontend/tests/sample-customer.json", JSON.stringify({ email: "qa@example.invalid", name: "Sample" })),
    []
  );
});

test("commit guard catches high-confidence leaked tokens without returning their value", () => {
  const syntheticToken = "ghp_" + "A".repeat(36);
  const findings = inspectStagedFile("backend/config/keys.js", `export const key = '${syntheticToken}';`);
  assert.deepEqual(findings, ["provider-token"]);
  assert.equal(JSON.stringify(findings).includes("ABCDEFGHIJKLMNOPQRSTUVWXYZ"), false);
});

test("CI commit-range scan catches a sensitive blob even if a later commit deletes it", () => {
  const repository = mkdtempSync(path.join(os.tmpdir(), "nl-sensitive-guard-"));
  const git = (...args) => execFileSync("git", args, { cwd: repository, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

  try {
    git("init", "--quiet");
    git("config", "user.name", "Sensitive Guard Test");
    git("config", "user.email", "guard@example.invalid");
    writeFileSync(path.join(repository, "README.md"), "safe\n");
    git("add", "README.md");
    git("commit", "--quiet", "-m", "base");
    const base = git("rev-parse", "HEAD");

    const fixturePath = path.join(repository, "transient-fixture.js");
    const syntheticHash = `$2b$10$${"A".repeat(53)}`;
    writeFileSync(fixturePath, `const fixtureHash = "${syntheticHash}";\n`);
    git("add", "transient-fixture.js");
    git("commit", "--quiet", "-m", "temporary sensitive fixture");
    const sensitiveCommit = git("rev-parse", "HEAD");

    rmSync(fixturePath);
    git("add", "-A");
    git("commit", "--quiet", "-m", "remove temporary fixture");
    const head = git("rev-parse", "HEAD");

    const findings = scanCommitRange(base, head, repository);
    assert.ok(findings.some((finding) => finding.commit === sensitiveCommit && finding.errors.includes("password-hash")));
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});
