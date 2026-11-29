import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

await import("../config/app.config.js");
const mysql = (await import("mysql2/promise")).default;
const { databaseConfig } = await import("../config/database.config.js");
const directory = path.dirname(fileURLToPath(import.meta.url));
const restoreFile = path.resolve(directory, "../../database/restore_tidb_data.sql");

if (databaseConfig.database !== "n_l_shop") {
  throw new Error(`Refusing to run: configured database is '${databaseConfig.database}', expected 'n_l_shop'.`);
}
const backupConfirmed = process.env.TIDB_BACKUP_CONFIRMED === "YES";
const emptyDatabaseConfirmed = process.env.TIDB_EMPTY_DATABASE_CONFIRMED === "YES";
if (!backupConfirmed && !emptyDatabaseConfirmed) {
  throw new Error("Create a TiDB Cloud backup and set TIDB_BACKUP_CONFIRMED=YES, or confirm the verified empty initialization with TIDB_EMPTY_DATABASE_CONFIRMED=YES.");
}

const sql = await fs.readFile(restoreFile, "utf8");
const statements = splitSqlStatements(sql).filter((statement) => statement.trim());
if (statements.some((statement) => !/^(USE\s|SELECT\s|INSERT\s+IGNORE\s+INTO\s)/i.test(statement.trim()))) {
  throw new Error("Refusing to execute: data restore contains an unexpected non-additive statement.");
}

let connection;
try {
  connection = await mysql.createConnection({
    host: databaseConfig.host,
    port: databaseConfig.port,
    user: databaseConfig.user,
    password: databaseConfig.password,
    database: databaseConfig.database,
    ssl: databaseConfig.ssl,
    connectTimeout: databaseConfig.connectTimeout,
    charset: databaseConfig.charset,
    timezone: databaseConfig.timezone
  });
  const [rows] = await connection.query("SELECT DATABASE() AS database_name");
  if (rows[0]?.database_name !== "n_l_shop") throw new Error("Connected database is not n_l_shop.");
  const [tables] = await connection.query(
    "SELECT COUNT(*) AS table_count FROM information_schema.tables WHERE table_schema = DATABASE()"
  );
  if (Number(tables[0]?.table_count) < 22) {
    throw new Error("Schema appears incomplete; run and verify repair_tidb_schema.sql before restoring data.");
  }
  if (emptyDatabaseConfirmed && !backupConfirmed) {
    const dumpTables = ["users", "carts", "cart_items", "categories", "newsletter_subscribers", "order_details", "order_histories", "orders", "payment_histories", "payment_methods", "payment_transactions", "product_variants", "products", "vouchers", "wishlist_items"];
    let existingRows = 0;
    for (const table of dumpTables) {
      const [count] = await connection.query(`SELECT COUNT(*) AS row_count FROM \`${table}\``);
      existingRows += Number(count[0]?.row_count || 0);
    }
    if (existingRows !== 0) throw new Error(`Empty-database data initialization refused: found ${existingRows} existing rows in dump tables.`);
    console.log("Verified zero existing rows in all dump data tables; proceeding without claiming a backup exists.");
  }

  console.log(`Applying ${statements.length} non-destructive data restore statements to n_l_shop.`);
  for (let index = 0; index < statements.length; index += 1) {
    try {
      await connection.query(statements[index]);
    } catch (error) {
      throw new Error(`Data restore stopped at statement ${index + 1}/${statements.length}: ${error.message}`);
    }
  }
  console.log("Data restore completed. Review the admin/account and row-count audit results.");
} finally {
  await connection?.end();
}

function splitSqlStatements(sql) {
  const statements = [];
  let statement = "";
  let quote = "";
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];
    if (lineComment) {
      if (character === "\n") { lineComment = false; statement += "\n"; }
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") { blockComment = false; index += 1; }
      continue;
    }
    if (quote) {
      statement += character;
      if (character === "\\") { statement += next || ""; index += 1; }
      else if (character === quote && next === quote) { statement += next; index += 1; }
      else if (character === quote) quote = "";
      continue;
    }
    if (character === "-" && next === "-" && (index + 2 >= sql.length || /\s/.test(sql[index + 2]))) { lineComment = true; index += 1; }
    else if (character === "#") lineComment = true;
    else if (character === "/" && next === "*") { blockComment = true; index += 1; }
    else if (character === "'" || character === "\"" || character === "`") { quote = character; statement += character; }
    else if (character === ";") { if (statement.trim()) statements.push(statement.trim()); statement = ""; }
    else statement += character;
  }
  if (quote || blockComment) throw new Error("Restore SQL contains an unterminated quote or comment.");
  if (statement.trim()) statements.push(statement.trim());
  return statements;
}
