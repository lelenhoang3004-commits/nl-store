import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Load project and backend .env files before database.config.js is evaluated.
await import("../config/app.config.js");
const mysql = (await import("mysql2/promise")).default;
const { databaseConfig } = await import("../config/database.config.js");

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repairFile = path.resolve(scriptDirectory, "../../database/repair_tidb_schema.sql");

if (databaseConfig.database !== "n_l_shop") {
  throw new Error(`Refusing to run: configured database is '${databaseConfig.database}', expected 'n_l_shop'.`);
}

const backupConfirmed = process.env.TIDB_BACKUP_CONFIRMED === "YES";
const emptyDatabaseConfirmed = process.env.TIDB_EMPTY_DATABASE_CONFIRMED === "YES";
if (!backupConfirmed && !emptyDatabaseConfirmed) {
  throw new Error("Create a TiDB Cloud backup and set TIDB_BACKUP_CONFIRMED=YES, or confirm a verified empty database with TIDB_EMPTY_DATABASE_CONFIRMED=YES.");
}

const sql = await fs.readFile(repairFile, "utf8");
const statements = splitSqlStatements(sql).filter((statement) => statement.trim());
const expectedTables = [...sql.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`([^`]+)`/gi)].map((match) => match[1]);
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
  const [connectionRows] = await connection.query("SELECT DATABASE() AS database_name");
  if (connectionRows[0]?.database_name !== "n_l_shop") {
    throw new Error("Connected database is not n_l_shop; no repair statements were run.");
  }

  if (emptyDatabaseConfirmed && !backupConfirmed) {
    const [tables] = await connection.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()"
    );
    const expected = new Set(expectedTables.map((table) => table.toLowerCase()));
    const actual = tables.map((row) => String(row.table_name));
    const unexpected = actual.filter((table) => !expected.has(table.toLowerCase()));
    if (unexpected.length) {
      throw new Error("Empty-database initialization refused: found tables outside the reviewed project schema. No repair statements were run.");
    }
    for (const table of actual) {
      const [count] = await connection.query(`SELECT COUNT(*) AS row_count FROM \`${table.replace(/`/g, "``")}\``);
      if (Number(count[0]?.row_count) !== 0) {
        throw new Error("Empty-database initialization refused: a project table contains rows. No repair statements were run.");
      }
    }
    console.log(`Verified no existing rows in n_l_shop (${actual.length} expected project tables, including any partial schema); proceeding without claiming a backup exists.`);
  }

  console.log(`Applying ${statements.length} additive statements to n_l_shop.`);
  for (let index = 0; index < statements.length; index += 1) {
    try {
      const [result] = await connection.query(statements[index]);
      if (/^SELECT\s+expected\./i.test(statements[index])) {
        if (result.length) {
          throw new Error(`Schema verification returned ${result.length} missing object(s) at verification query ${index + 1}.`);
        }
        console.log(`Schema verification query ${index + 1}: no missing objects.`);
      }
    } catch (error) {
      throw new Error(`Repair stopped at statement ${index + 1}/${statements.length}: ${error.message}`);
    }
  }

  console.log("Repair statements completed. Review the final verification result sets and run /health.");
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
      if (character === "\n") {
        lineComment = false;
        statement += "\n";
      }
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      statement += character;
      if (character === quote && next === quote) {
        statement += next;
        index += 1;
      } else if (character === quote && sql[index - 1] !== "\\") {
        quote = "";
      }
      continue;
    }

    if (character === "-" && next === "-" && (index + 2 >= sql.length || /\s/.test(sql[index + 2]))) {
      lineComment = true;
      index += 1;
    } else if (character === "#") {
      lineComment = true;
    } else if (character === "/" && next === "*") {
      blockComment = true;
      index += 1;
    } else if (character === "'" || character === "\"" || character === "`") {
      quote = character;
      statement += character;
    } else if (character === ";") {
      if (statement.trim()) statements.push(statement.trim());
      statement = "";
    } else {
      statement += character;
    }
  }

  if (quote || blockComment) throw new Error("Repair SQL contains an unterminated quote or block comment.");
  if (statement.trim()) statements.push(statement.trim());
  return statements;
}
