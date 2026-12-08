import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function inspectStagedFile(filePath, content = "") {
  const normalizedPath = String(filePath).replaceAll("\\", "/").replace(/^\.\//, "");
  const lowerPath = normalizedPath.toLowerCase();
  const extension = path.posix.extname(lowerPath);
  const compressedSql = lowerPath.endsWith(".sql.gz");
  const errors = [];
  const isEnvExample = /(^|\/)\.env\.(?:example|sample|template)$/.test(lowerPath);
  const isMigration = /^database\/migrations\/\d{8}_[a-z0-9_-]+\.sql$/.test(lowerPath);
  const isSchemaRepair = lowerPath === "database/repair_tidb_schema.sql";

  if ((/(^|\/)\.env(?:\.[^/]*)?$/.test(lowerPath) && !isEnvExample)
    || /(^|\/)(?:id_rsa|id_ed25519)(?:\.pub)?$/.test(lowerPath)
    || /\.(?:pem|p12|pfx|key)$/.test(lowerPath)
    || /(^|\/)(?:credentials|service-account)(?:[-_.][^/]*)?\.json$/.test(lowerPath)) {
    errors.push("secret-file");
  }

  if ([".sql", ".dump", ".bak", ".backup", ".sqlite", ".sqlite3", ".db"].includes(extension) || compressedSql) {
    if (!isMigration && !isSchemaRepair) {
      errors.push("database-dump");
    }
  }

  const sensitiveExportName = /(?:customer|user|account|order|payment|transaction|subscriber).*(?:data|export|backup|dump)|(?:data|export|backup|dump).*(?:customer|user|account|order|payment|transaction|subscriber)/i;
  const structuredData = [".csv", ".tsv", ".json", ".ndjson", ".xlsx", ".xls"].includes(extension);
  if (structuredData && (sensitiveExportName.test(path.posix.basename(lowerPath))
    || /(^|\/)(?:exports?|backups?|dumps?|customer-data|user-data|order-data|payment-data)(\/|$)/i.test(lowerPath))) {
    errors.push("customer-data-export");
  }

  const text = Buffer.isBuffer(content) ? content.toString("utf8") : String(content);
  if (/\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/.test(text)) errors.push("password-hash");
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text)) errors.push("private-key");
  if (/\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bxox[baprs]-[A-Za-z0-9-]{20,}\b/.test(text)) errors.push("provider-token");
  if (/\b(?:mysql|mysql2|postgres(?:ql)?):\/\/[^\s:@/]+:[^\s@/]+@/i.test(text)) errors.push("database-url-credential");

  const assignedSecret = /(?:api[_-]?key|client[_-]?secret|jwt_(?:access|refresh)_secret|cookie_secret|(?:tidb|mysql|database)_url)\s*[:=]\s*["'`]([^"'`\r\n]{20,})["'`]/gi;
  for (const match of text.matchAll(assignedSecret)) {
    if (/^(?:change[-_]?this|your[-_]?|placeholder|example|test[-_]?|dummy|process\.env)/i.test(match[1])) continue;
    errors.push("hardcoded-secret");
    break;
  }

  if (structuredData && !/(^|\/)(?:tests?|fixtures?)(\/|$)/i.test(lowerPath)) {
    const emails = [...text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)]
    .filter(([value]) => {
      const domain = value.split("@").at(-1) || "";
      return !/(?:^|\.)example\.(?:com|org|net|invalid|test)$|(?:^|\.)(?:invalid|test|localhost)$/i.test(domain);
    });
    const hasPersonalColumns = /(?:customer|user|full_name|email|phone|address|password_hash)/i.test(text);
    if (hasPersonalColumns && emails.length > 0) errors.push("personal-data");
  }

  if (isMigration && /\binsert\s+(?:ignore\s+)?into\s+`?(?:users|customers|orders|order_details|order_transactions|payments|payment_transactions|shipments|shipment_cod_collections|rewards_ledger|store_credit_ledger)\b/i.test(text)) {
    errors.push("personal-data-in-migration");
  }

  return [...new Set(errors)];
}

function readStagedPaths() {
  const output = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], {
    cwd: repositoryRoot,
    encoding: "utf8"
  });
  return output.split("\0").filter(Boolean);
}

function readStagedBlob(filePath) {
  return execFileSync("git", ["show", `:0:${filePath}`], {
    cwd: repositoryRoot,
    encoding: "buffer",
    maxBuffer: 32 * 1024 * 1024
  });
}

export function scanCommitRange(base, head, cwd = repositoryRoot) {
  const commits = execFileSync("git", ["rev-list", "--reverse", /^0+$/.test(base) ? head : `${base}..${head}`], {
    cwd,
    encoding: "utf8"
  }).trim().split(/\r?\n/).filter(Boolean);
  const findings = [];

  for (const commit of commits) {
    const output = execFileSync("git", ["diff-tree", "--root", "--no-commit-id", "--name-only", "--diff-filter=ACMR", "--no-renames", "-r", "-m", "-z", commit], {
      cwd,
      encoding: "buffer",
      maxBuffer: 32 * 1024 * 1024
    }).toString("utf8");
    const paths = [...new Set(output.split("\0").filter(Boolean))];

    for (const filePath of paths) {
      let content;
      try {
        content = execFileSync("git", ["show", `${commit}:${filePath}`], {
          cwd,
          encoding: "buffer",
          maxBuffer: 32 * 1024 * 1024
        });
      } catch {
        continue;
      }
      const errors = inspectStagedFile(filePath, content);
      if (errors.length) findings.push({ commit, filePath, errors });
    }
  }

  return findings;
}

function reportFindings(findings, label) {
  if (!findings.length) {
    console.log(`Sensitive-data guard passed (${label}).`);
    return;
  }

  console.error(`Commit blocked: sensitive-data guard found issues in ${label}.`);
  for (const finding of findings) {
    const pathLabel = finding.errors.includes("customer-data-export") || finding.errors.includes("personal-data")
      ? "[sensitive data file]"
      : finding.filePath;
    const commitLabel = finding.commit ? ` ${finding.commit.slice(0, 12)}` : "";
    console.error(`-${commitLabel} ${pathLabel}: ${finding.errors.join(", ")}`);
  }
  console.error("Keep backups, customer exports, password hashes, and credentials out of Git history.");
  process.exitCode = 1;
}

function runCommitRange(base, head) {
  const findings = scanCommitRange(base, head);
  reportFindings(findings, "commit range");
}

function runStaged() {
  const paths = readStagedPaths();
  const findings = [];
  for (const filePath of paths) {
    let content;
    try {
      content = readStagedBlob(filePath);
    } catch {
      findings.push({ filePath, errors: ["unreadable-staged-file"] });
      continue;
    }
    const errors = inspectStagedFile(filePath, content);
    if (errors.length) findings.push({ filePath, errors });
  }

  reportFindings(findings, `${paths.length} staged file${paths.length === 1 ? "" : "s"}`);
}

function run() {
  const args = process.argv.slice(2);
  if (args[0] === "--commit-range" && args.length === 3) {
    runCommitRange(args[1], args[2]);
    return;
  }
  if (args.length) {
    console.error("Usage: node scripts/security/pre-commit-guard.js [--commit-range <base-sha> <head-sha>]");
    process.exitCode = 2;
    return;
  }
  runStaged();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
