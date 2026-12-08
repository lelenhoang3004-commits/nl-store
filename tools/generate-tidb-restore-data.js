import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "database", "restore_tidb_data.sql");
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes("--confirm-sensitive-export") || process.env.ALLOW_SENSITIVE_DATA_EXPORT !== "YES") {
    throw new Error("Refusing to generate a customer-data restore file. Set ALLOW_SENSITIVE_DATA_EXPORT=YES and pass --confirm-sensitive-export only for an approved local recovery task.");
  }
  const dump = fs.readFileSync(path.join(root, "n_l_shop.sql"), "utf8");
  const restoreSql = generateRestoreDataSql(dump);
  fs.writeFileSync(output, restoreSql, { encoding: "utf8", flag: "wx" });
  console.log(`Generated ${path.relative(root, output)}. Treat it as sensitive data and keep it outside Git.`);
}

export function generateRestoreDataSql(sql) {
  const tables = parseDump(sql);
  const omitColumns = new Map([["users", new Set(["refresh_token_hash", "refresh_token_expires_at", "last_login_at"])]]);
  const ordered = dependencyOrder(tables);
  const lines = [
    "-- N&L Store data restore from a local source snapshot.",
    "-- Contains customer/account data. Keep local and out of Git; review before execution.",
    "-- Safe to re-run: INSERT IGNORE inserts rows only when their primary/unique keys are absent.",
    "-- Existing rows are never updated or deleted.",
    "-- User refresh-token and last-login fields are intentionally omitted so old sessions are not restored.",
    "-- phone_otps are intentionally omitted because one-time verification codes must never be revived.",
    "-- This file contains data only; run repair_tidb_schema.sql first.",
    "USE `n_l_shop`;",
    "SELECT DATABASE() AS restore_target_database;",
    ""
  ];

  for (const table of ordered) {
    if (table.name === "phone_otps" || !table.insertRows.length) continue;
    const omit = omitColumns.get(table.name) || new Set();
    const indexes = table.columns.map((column, index) => omit.has(column.name) ? -1 : index).filter((index) => index >= 0);
    const columns = indexes.map((index) => `\`${table.columns[index].name}\``);
    const rows = table.insertRows.map((row) => {
      if (row.length !== table.columns.length) {
        throw new Error(`${table.name}: dump row has ${row.length} values but ${table.columns.length} columns.`);
      }
      return `(${indexes.map((index) => row[index]).join(",")})`;
    });
    lines.push(`-- ${table.name}: ${rows.length} historical row(s).`);
    lines.push(`INSERT IGNORE INTO \`${table.name}\` (${columns.join(", ")}) VALUES`);
    lines.push(`${rows.join(",\n")};`, "");
  }

  lines.push(
    "-- Review restored data using aggregates only; do not print account identifiers.",
    "SELECT role, status, COUNT(*) AS account_count FROM users GROUP BY role, status ORDER BY role, status;",
    "SELECT COUNT(*) AS category_count FROM categories;",
    "SELECT COUNT(*) AS product_count FROM products;",
    "SELECT COUNT(*) AS order_count FROM orders;",
    ""
  );
  return lines.join("\n");
}

export function parseDump(sql) {
  const tables = new Map();
  const createRegex = /CREATE\s+TABLE\s+`([^`]+)`\s*\(/gi;
  let match;
  while ((match = createRegex.exec(sql))) {
    const open = sql.indexOf("(", match.index);
    const close = matchingParen(sql, open);
    const name = match[1];
    const definitions = splitTopLevel(sql.slice(open + 1, close));
    const columns = [];
    const references = [];
    for (const definition of definitions) {
      const columnMatch = definition.match(/^\s*`([^`]+)`\s+/);
      if (columnMatch) columns.push({ name: columnMatch[1] });
      for (const ref of definition.matchAll(/REFERENCES\s+`([^`]+)`/gi)) references.push(ref[1]);
    }
    tables.set(name, { name, columns, references, insertRows: [] });
    createRegex.lastIndex = close + 1;
  }

  const insertRegex = /INSERT\s+INTO\s+`([^`]+)`\s+VALUES\s*/gi;
  while ((match = insertRegex.exec(sql))) {
    const table = tables.get(match[1]);
    if (!table) throw new Error(`INSERT references unknown table ${match[1]}`);
    let index = insertRegex.lastIndex;
    while (index < sql.length && sql[index] !== ";") {
      while (/\s|,/.test(sql[index] || "")) index += 1;
      if (sql[index] !== "(") throw new Error(`Expected row tuple for ${table.name} at offset ${index}`);
      const end = matchingParen(sql, index);
      table.insertRows.push(splitTopLevel(sql.slice(index + 1, end)));
      index = end + 1;
    }
    insertRegex.lastIndex = index + 1;
  }
  return tables;
}

function dependencyOrder(tableMap) {
  const ordered = [];
  const visited = new Set();
  const visiting = new Set();
  function visit(name) {
    if (visited.has(name) || visiting.has(name)) return;
    visiting.add(name);
    for (const dependency of tableMap.get(name).references) {
      if (dependency !== name && tableMap.has(dependency)) visit(dependency);
    }
    visiting.delete(name);
    visited.add(name);
    ordered.push(tableMap.get(name));
  }
  for (const name of tableMap.keys()) visit(name);
  return ordered;
}

function splitTopLevel(value) {
  const result = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote && value[i + 1] === quote) i += 1;
      else if (ch === quote) quote = "";
    } else if (ch === "'" || ch === "\"" || ch === "`") quote = ch;
    else if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      result.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (value.slice(start).trim()) result.push(value.slice(start).trim());
  return result;
}

function matchingParen(value, start) {
  let depth = 0;
  let quote = "";
  for (let i = start; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote && value[i + 1] === quote) i += 1;
      else if (ch === quote) quote = "";
    } else if (ch === "'" || ch === "\"" || ch === "`") quote = ch;
    else if (ch === "(") depth += 1;
    else if (ch === ")" && --depth === 0) return i;
  }
  throw new Error(`Unclosed parenthesis at offset ${start}`);
}
