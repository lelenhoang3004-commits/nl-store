import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dumpPath = path.join(root, "n_l_shop.sql");
const migrationDir = path.join(root, "database", "migrations");
const outputPath = path.join(root, "database", "repair_tidb_schema.sql");

if (!fs.existsSync(dumpPath)) {
  throw new Error("Missing n_l_shop.sql baseline dump.");
}

const sources = [
  { name: "n_l_shop.sql", sql: fs.readFileSync(dumpPath, "utf8") },
  // This migration also resets the old, unverified rating summary cache. Keep it
  // on its own reviewed release path instead of folding part of it into db:repair.
  ...fs.readdirSync(migrationDir).filter((name) => name.endsWith(".sql") && name !== "20261203_product_reviews.sql").sort().map((name) => ({
    name,
    sql: fs.readFileSync(path.join(migrationDir, name), "utf8")
  }))
];

const tables = new Map();
const standaloneColumns = new Map();
const standaloneIndexes = new Map();
const standaloneForeignKeys = new Map();

for (const source of sources) {
  for (const statement of extractCreateTables(source.sql)) {
    const parsed = parseCreateTable(statement.sql);
    const current = tables.get(parsed.name);
    if (!current || parsed.columns.size > current.columns.size || parsed.constraints.size > current.constraints.size) {
      tables.set(parsed.name, parsed);
    } else {
      mergeDefinitions(current, parsed);
    }
  }

  collectAlterAdditions(source.sql, standaloneColumns, standaloneIndexes, standaloneForeignKeys);
}

collectRuntimeTables();
const orderedTables = dependencyOrder(tables);
const lines = [
  "-- N&L Store additive TiDB schema repair",
  "-- Generated from n_l_shop.sql and database/migrations/*.sql.",
  "-- Target must be the existing n_l_shop database. This file contains no DROP, DELETE, TRUNCATE,",
  "-- INSERT, UPDATE, REPLACE, or seed-account statements. It only creates missing tables,",
  "-- adds missing columns/indexes/foreign keys, and preserves existing rows and values.",
  "--",
  "-- Before running against non-empty data, create and verify a TiDB Cloud backup/export.",
  "-- For a confirmed empty database, the project runner verifies zero rows before applying this additive DDL.",
  "-- Run with a SQL client that stops on the first error. Review any duplicate-key/orphan-FK error",
  "-- before continuing; the script deliberately does not delete conflicting data to force a constraint.",
  "-- A missing AUTO_INCREMENT primary-key column on an existing table is reported for manual review",
  "-- rather than synthesized, because adding IDs to an existing populated table needs a deliberate plan.",
  "",
  "USE `n_l_shop`;",
  "SELECT DATABASE() AS repair_target_database;",
  "",
  "-- 1. Create absent baseline and migration tables in foreign-key dependency order.",
  "-- CREATE TABLE IF NOT EXISTS leaves an existing table and all its rows untouched.",
  ""
];

for (const table of orderedTables) {
  const createSql = renderCreateTable(table);
  lines.push(`-- ${table.name}`, `${createSql};`, "");
}

lines.push(
  "-- 2. Add missing non-primary-key columns from the baseline and schema migrations.",
  "-- TiDB supports ADD COLUMN IF NOT EXISTS; no existing column definition or value is changed.",
  ""
);

for (const tableName of [...tables.keys()].sort()) {
  const table = tables.get(tableName);
  const additions = new Map(table.columns);
  for (const [name, definition] of standaloneColumns.get(tableName) || []) {
    if (!additions.has(name)) additions.set(name, definition);
  }

  for (const [columnName, definition] of additions) {
    if (/\bAUTO_INCREMENT\b|\bPRIMARY\s+KEY\b/i.test(definition)) {
      lines.push(`-- IF MISSING: ${tableName}.${columnName} is an AUTO_INCREMENT/primary-key column; review and create it manually for populated tables.`);
      continue;
    }
    const safeDefinition = definition.replace(/\s+CHECK\s*\([\s\S]*\)\s*$/i, "");
    const tidbDefinition = tableName === "orders" && ["discount_amount", "tax_amount", "total_amount"].includes(columnName)
      ? safeDefinition.replace(/\bSTORED\b/i, "VIRTUAL")
      : safeDefinition;
    lines.push(`ALTER TABLE ${quote(tableName)} ADD COLUMN IF NOT EXISTS ${quote(columnName)} ${tidbDefinition};`);
  }
  lines.push("");
}

lines.push(
  "-- 3. Add missing secondary and unique indexes from baseline and schema migrations.",
  "-- A unique-index operation stops safely if existing rows violate the required uniqueness.",
  ""
);

const indexesByTable = collectIndexes(tables, standaloneIndexes);
for (const [tableName, indexes] of [...indexesByTable.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  for (const index of indexes.values()) {
    if (index.primary) {
      const primaryColumns = index.columns.replace(/`/g, "");
      const columnNames = primaryColumns.split(",").map((column) => column.trim());
      const presentCount = `SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ${sqlString(tableName)} AND column_name IN (${columnNames.map(sqlString).join(", ")})`;
      const addPrimary = `ALTER TABLE ${quote(tableName)} ADD PRIMARY KEY (${index.columns})`;
      lines.push(
        `-- This adds the primary key only when all key columns are present; duplicates cause a safe DDL error.`,
        `SET @repair_ddl = IF(`,
        `  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = ${sqlString(tableName)} AND constraint_type = 'PRIMARY KEY'),`,
        `  'SELECT 1',`,
        `  IF((${presentCount}) = ${columnNames.length}, ${sqlString(addPrimary)}, 'SELECT 1')`,
        `);`,
        "PREPARE repair_stmt FROM @repair_ddl;",
        "EXECUTE repair_stmt;",
        "DEALLOCATE PREPARE repair_stmt;"
      );
      continue;
    }
    const keyword = index.unique ? "UNIQUE " : "";
    lines.push(`CREATE ${keyword}INDEX IF NOT EXISTS ${quote(index.name)} ON ${quote(tableName)} (${index.columns});`);
  }
  lines.push("");
}

lines.push(
  "-- 4. Add missing foreign keys from baseline and migration definitions.",
  "-- Existing orphan rows cause TiDB to reject the DDL without deleting or rewriting them.",
  ""
);

const foreignKeysByTable = collectForeignKeys(tables, standaloneForeignKeys);
for (const [tableName, foreignKeys] of [...foreignKeysByTable.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  for (const foreignKey of foreignKeys.values()) {
    lines.push(renderConditionalForeignKey(tableName, foreignKey));
  }
  if (foreignKeys.size) lines.push("");
}

lines.push(
  "-- 5. Verification queries: each result set should be empty after a complete successful run.",
  "SELECT expected.table_name, expected.table_type",
  "FROM ("
);
const expectedTableNames = [...tables.keys()].sort();
lines.push(expectedTableNames.map((name, index) => `  SELECT ${sqlString(name)} AS table_name, 'BASELINE_OR_MIGRATION' AS table_type${index < expectedTableNames.length - 1 ? " UNION ALL" : ""}`).join("\n"));
lines.push(
  ") AS expected",
  "LEFT JOIN information_schema.tables actual",
  "  ON actual.table_schema = DATABASE() AND actual.table_name = expected.table_name",
  "WHERE actual.table_name IS NULL;",
  "",
  "SELECT expected.table_name, expected.column_name",
  "FROM ("
);
const expectedColumns = [...tables.entries()].flatMap(([tableName, table]) => {
  const columns = new Map(table.columns);
  for (const [columnName, definition] of standaloneColumns.get(tableName) || []) {
    if (!columns.has(columnName)) columns.set(columnName, definition);
  }
  return [...columns.keys()].map((columnName) => ({ tableName, columnName }));
});
lines.push(expectedColumns.map(({ tableName, columnName }, index) => `  SELECT ${sqlString(tableName)} AS table_name, ${sqlString(columnName)} AS column_name${index < expectedColumns.length - 1 ? " UNION ALL" : ""}`).join("\n"));
lines.push(
  ") AS expected",
  "LEFT JOIN information_schema.columns actual",
  "  ON actual.table_schema = DATABASE() AND actual.table_name = expected.table_name AND actual.column_name = expected.column_name",
  "WHERE actual.column_name IS NULL;",
  "",
  "SELECT expected.table_name, expected.index_name",
  "FROM ("
);
const expectedIndexes = [...indexesByTable.entries()].flatMap(([tableName, indexes]) =>
  [...indexes.keys()].map((indexName) => ({ tableName, indexName }))
);
lines.push(expectedIndexes.map(({ tableName, indexName }, index) => `  SELECT ${sqlString(tableName)} AS table_name, ${sqlString(indexName)} AS index_name${index < expectedIndexes.length - 1 ? " UNION ALL" : ""}`).join("\n"));
lines.push(
  ") AS expected",
  "LEFT JOIN information_schema.statistics actual",
  "  ON actual.table_schema = DATABASE() AND actual.table_name = expected.table_name AND actual.index_name = expected.index_name",
  "WHERE actual.index_name IS NULL;",
  "",
  "SELECT expected.table_name, expected.constraint_name",
  "FROM ("
);
const expectedForeignKeys = [...foreignKeysByTable.entries()].flatMap(([tableName, foreignKeys]) =>
  [...foreignKeys.keys()].map((constraintName) => ({ tableName, constraintName }))
);
lines.push(expectedForeignKeys.map(({ tableName, constraintName }, index) => `  SELECT ${sqlString(tableName)} AS table_name, ${sqlString(constraintName)} AS constraint_name${index < expectedForeignKeys.length - 1 ? " UNION ALL" : ""}`).join("\n"));
lines.push(
  ") AS expected",
  "LEFT JOIN information_schema.table_constraints actual",
  "  ON actual.constraint_schema = DATABASE() AND actual.table_name = expected.table_name AND actual.constraint_name = expected.constraint_name AND actual.constraint_type = 'FOREIGN KEY'",
  "WHERE actual.constraint_name IS NULL;",
  "",
  "-- Admin account audit: inspect roles/status/password presence without exposing password hashes.",
  "SELECT id, email, role, status, (password_hash IS NOT NULL AND password_hash <> '') AS has_password, permissions",
  "FROM users WHERE role IN ('ADMIN', 'STAFF') AND deleted_at IS NULL ORDER BY id;",
  "",
  "-- Review SHOW CREATE TABLE for type/default drift; the script never changes existing column definitions.",
  "-- This script restores schema only. It does not restore user/admin/product/order/payment rows from the old dump.",
  "-- Run the selected, reviewed data migrations separately only after confirming their intended effects.",
  ""
);

fs.writeFileSync(outputPath, lines.join("\n"), "utf8");
console.log(`Generated ${path.relative(root, outputPath)} for ${tables.size} tables from ${sources.length} SQL sources.`);

function extractCreateTables(sql) {
  const statements = [];
  const startPattern = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:`([^`]+)`|([A-Za-z0-9_]+))\s*\(/gi;
  let match;
  while ((match = startPattern.exec(sql))) {
    const openIndex = sql.indexOf("(", match.index);
    const closeIndex = findMatchingParen(sql, openIndex);
    const name = match[1] || match[2];
    if (closeIndex < 0) throw new Error(`Unclosed CREATE TABLE for ${name}`);
    const endIndex = sql.indexOf(";", closeIndex);
    if (endIndex < 0) throw new Error(`Missing semicolon for CREATE TABLE ${name}`);
    statements.push({ name, sql: sql.slice(match.index, endIndex + 1) });
    startPattern.lastIndex = endIndex + 1;
  }
  return statements;
}

function parseCreateTable(sql) {
  const match = sql.match(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:`([^`]+)`|([A-Za-z0-9_]+))\s*\(/i);
  if (!match) throw new Error("Could not parse CREATE TABLE statement.");
  const openIndex = sql.indexOf("(", match.index);
  const closeIndex = findMatchingParen(sql, openIndex);
  const definitions = splitTopLevel(sql.slice(openIndex + 1, closeIndex));
  const columns = new Map();
  const constraints = new Set();
  for (const definition of definitions) {
    if (/^(?:PRIMARY\s+KEY|UNIQUE(?:\s+KEY|\s+INDEX)?|KEY|INDEX|CONSTRAINT|FOREIGN\s+KEY|CHECK)\b/i.test(definition)) {
      constraints.add(definition.trim());
      continue;
    }
    const column = definition.match(/^\s*(?:`([^`]+)`|([A-Za-z0-9_]+))\s+([\s\S]+)$/);
    if (column) columns.set(column[1] || column[2], column[3].trim());
    else constraints.add(definition.trim());
  }
  const options = sql.slice(closeIndex + 1).replace(/;\s*$/, "").replace(/\bAUTO_INCREMENT\s*=\s*\d+/i, "").trim();
  return { name: match[1] || match[2], columns, constraints, options };
}

function mergeDefinitions(target, source) {
  for (const [name, definition] of source.columns) {
    if (!target.columns.has(name)) target.columns.set(name, definition);
  }
  for (const constraint of source.constraints) target.constraints.add(constraint);
}

function collectAlterAdditions(sql, columnsByTable, indexesByTable, foreignKeysByTable) {
  const alterPattern = /^\s*ALTER\s+TABLE\s+`?([\w]+)`?\s+([\s\S]*?);/gim;
  let match;
  while ((match = alterPattern.exec(sql))) {
    const tableName = match[1];
    for (const part of splitTopLevel(match[2])) {
      const index = part.match(/^\s*ADD\s+(UNIQUE\s+)?(?:INDEX|KEY)\s+`?([\w]+)`?\s*\(([^)]+)\)/i);
      if (index) {
        addToMapSet(indexesByTable, tableName, index[2], { name: index[2], unique: Boolean(index[1]), columns: index[3].trim(), primary: false });
        continue;
      }

      const primary = part.match(/^\s*ADD\s+PRIMARY\s+KEY\s*\(([^)]+)\)/i);
      if (primary) {
        addToMapSet(indexesByTable, tableName, "PRIMARY", { name: "PRIMARY", unique: true, columns: primary[1].trim(), primary: true });
        continue;
      }

      const foreignKey = parseForeignKeyDefinition(part.replace(/^\s*ADD\s+/i, ""));
      if (foreignKey) {
        addToMapSet(foreignKeysByTable, tableName, foreignKey.name, foreignKey);
        continue;
      }

      const column = part.match(/^\s*ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:`([^`]+)`|([\w]+))\s+([\s\S]+)$/i)
        || part.match(/^\s*ADD\s+(?:`([^`]+)`|([\w]+))\s+([\s\S]+)$/i);
      if (column) {
        addToMapSet(columnsByTable, tableName, column[1] || column[2], column[3].replace(/\s+AFTER\s+`?[^`\s]+`?\s*$/i, "").trim());
        continue;
      }

    }
  }

  const dynamicColumnPattern = /'ALTER\s+TABLE\s+`?([\w]+)`?\s+ADD\s+COLUMN\s+`?([\w]+)`?\s+((?:''|[^'])*)'/gi;
  while ((match = dynamicColumnPattern.exec(sql))) {
    const definition = match[3].replace(/''/g, "'").replace(/\s+AFTER\s+`?[^`\s]+`?\s*$/i, "").trim();
    addToMapSet(columnsByTable, match[1], match[2], definition);
  }

  const dynamicForeignKeyPattern = /'ALTER\s+TABLE\s+`?([\w]+)`?\s+ADD\s+CONSTRAINT\s+([\w]+)\s+(FOREIGN\s+KEY[\s\S]+?)'/gi;
  while ((match = dynamicForeignKeyPattern.exec(sql))) {
    const foreignKey = parseForeignKeyDefinition(`CONSTRAINT ${match[2]} ${match[3]}`);
    if (foreignKey) addToMapSet(foreignKeysByTable, match[1], foreignKey.name, foreignKey);
  }

  const createIndexPattern = /CREATE\s+(UNIQUE\s+)?INDEX(?:\s+IF\s+NOT\s+EXISTS)?\s+`?([\w]+)`?\s+ON\s+`?([\w]+)`?\s*\(([^)]+)\)/gi;
  while ((match = createIndexPattern.exec(sql))) {
    addToMapSet(indexesByTable, match[3], match[2], {
      name: match[2], unique: Boolean(match[1]), columns: match[4].trim(), primary: false
    });
  }
}

function collectRuntimeTables() {
  const runtime = [
    `CREATE TABLE IF NOT EXISTS \`password_reset_tokens\` (
      \`id\` BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      \`user_id\` BIGINT UNSIGNED NOT NULL,
      \`code_hash\` VARCHAR(255) NOT NULL,
      \`expires_at\` DATETIME NOT NULL,
      \`used_at\` DATETIME NULL,
      \`attempts\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX \`idx_password_reset_user_created\` (\`user_id\`, \`created_at\`),
      INDEX \`idx_password_reset_expires\` (\`expires_at\`),
      CONSTRAINT \`fk_password_reset_tokens_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
  ];
  for (const sql of runtime) {
    const parsed = parseCreateTable(sql);
    tables.set(parsed.name, parsed);
  }
}

function dependencyOrder(tableMap) {
  const ordered = [];
  const visiting = new Set();
  const visited = new Set();
  function visit(name) {
    if (visited.has(name)) return;
    if (visiting.has(name)) return;
    visiting.add(name);
    const table = tableMap.get(name);
    for (const constraint of table.constraints) {
      const refs = [...constraint.replace(/`/g, "").matchAll(/REFERENCES\s+([\w]+)/gi)].map((item) => item[1]);
      for (const dependency of refs) if (dependency !== name && tableMap.has(dependency)) visit(dependency);
    }
    visiting.delete(name);
    visited.add(name);
    ordered.push(table);
  }
  for (const name of tableMap.keys()) visit(name);
  return ordered;
}

function renderCreateTable(table) {
  const definitions = [...table.columns].map(([name, definition]) => `${quote(name)} ${definition}`);
  const seenIndexes = new Set();
  const seenForeignKeys = new Set();
  for (const constraint of table.constraints) {
    const index = constraint.match(/^(?:UNIQUE\s+)?(?:KEY|INDEX)\s+`?([\w]+)`?/i);
    if (index && seenIndexes.has(index[1].toLowerCase())) continue;
    if (index) seenIndexes.add(index[1].toLowerCase());
    const foreignKey = constraint.match(/^CONSTRAINT\s+`?([\w]+)`?/i);
    if (foreignKey && seenForeignKeys.has(foreignKey[1].toLowerCase())) continue;
    if (foreignKey) seenForeignKeys.add(foreignKey[1].toLowerCase());
    definitions.push(constraint);
  }
  const body = definitions.map((definition) => `  ${definition}`).join(",\n");
  const options = table.options || "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
  return `CREATE TABLE IF NOT EXISTS ${quote(table.name)} (\n${body}\n) ${options}`;
}

function collectIndexes(tableMap, migrationIndexes) {
  const result = new Map();
  for (const table of tableMap.values()) {
    for (const definition of table.constraints) {
      const normalized = definition.replace(/`/g, "");
      const primary = normalized.match(/^PRIMARY\s+KEY\s*\(([^)]+)\)/i);
      if (primary) addToMapSet(result, table.name, "PRIMARY", { name: "PRIMARY", primary: true, unique: true, columns: primary[1].trim() });

      const index = normalized.match(/^(UNIQUE\s+)?(?:KEY|INDEX)\s+([\w]+)\s*\(([^)]+)\)/i);
      if (index) addToMapSet(result, table.name, index[2], { name: index[2], unique: Boolean(index[1]), columns: index[3].trim(), primary: false });
    }
  }
  for (const [tableName, indexes] of migrationIndexes) {
    for (const [name, index] of indexes) addToMapSet(result, tableName, name, index);
  }
  return result;
}

function collectForeignKeys(tableMap, migrationForeignKeys) {
  const result = new Map();
  for (const table of tableMap.values()) {
    for (const definition of table.constraints) {
      const foreignKey = parseForeignKeyDefinition(definition);
      if (foreignKey) addToMapSet(result, table.name, foreignKey.name, foreignKey);
    }
  }
  for (const [tableName, foreignKeys] of migrationForeignKeys) {
    for (const [name, foreignKey] of foreignKeys) addToMapSet(result, tableName, name, foreignKey);
  }
  return result;
}

function parseForeignKeyDefinition(definition) {
  const normalized = definition.replace(/`/g, "");
  const match = normalized.match(/^(?:CONSTRAINT\s+([\w]+)\s+)?FOREIGN\s+KEY\s*(?:([\w]+)\s*)?\(([^)]+)\)\s+REFERENCES\s+([\w]+)\s*\(([^)]+)\)([\s\S]*)$/i);
  if (!match) return null;
  const name = match[1] || match[2] || `fk_${match[4]}_${match[3].replace(/[`,\s]/g, "")}`;
  return {
    name,
    columns: match[3].trim(),
    referencedTable: match[4],
    referencedColumns: match[5].trim(),
    options: match[6].trim()
  };
}

function renderConditionalForeignKey(tableName, foreignKey) {
  const name = sqlString(foreignKey.name);
  const alter = `ALTER TABLE ${quote(tableName)} ADD CONSTRAINT ${quote(foreignKey.name)} FOREIGN KEY (${foreignKey.columns}) REFERENCES ${quote(foreignKey.referencedTable)} (${foreignKey.referencedColumns}) ${foreignKey.options}`.trim();
  return [
    `SET @repair_ddl = IF(`,
    `  EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = ${sqlString(tableName)} AND constraint_name = ${name} AND constraint_type = 'FOREIGN KEY'),`,
    `  'SELECT 1',`,
    `  ${sqlString(alter)}`,
    `);`,
    "PREPARE repair_stmt FROM @repair_ddl;",
    "EXECUTE repair_stmt;",
    "DEALLOCATE PREPARE repair_stmt;"
  ].join("\n");
}

function splitTopLevel(value) {
  const parts = [];
  let depth = 0;
  let quoteChar = "";
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quoteChar) {
      if (character === quoteChar && value[index + 1] === quoteChar) index += 1;
      else if (character === quoteChar && value[index - 1] !== "\\") quoteChar = "";
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") {
      quoteChar = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
    } else if (character === "," && depth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (value.slice(start).trim()) parts.push(value.slice(start).trim());
  return parts;
}

function findMatchingParen(value, openIndex) {
  let depth = 0;
  let quoteChar = "";
  for (let index = openIndex; index < value.length; index += 1) {
    const character = value[index];
    if (quoteChar) {
      if (character === quoteChar && value[index + 1] === quoteChar) index += 1;
      else if (character === quoteChar && value[index - 1] !== "\\") quoteChar = "";
      continue;
    }
    if (character === "'" || character === "\"" || character === "`") quoteChar = character;
    else if (character === "(") depth += 1;
    else if (character === ")" && --depth === 0) return index;
  }
  return -1;
}

function addToMapSet(map, tableName, key, value) {
  if (!map.has(tableName)) map.set(tableName, new Map());
  const values = map.get(tableName);
  if (!values.has(key)) values.set(key, value);
}

function quote(value) {
  return `\`${String(value).replace(/`/g, "``")}\``;
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}
