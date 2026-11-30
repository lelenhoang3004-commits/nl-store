import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

await import("../config/app.config.js");
const mysql = (await import("mysql2/promise")).default;
const { databaseConfig } = await import("../config/database.config.js");
const { assertQaConnectionScope, assertQaDatabaseEnvironment } = await import("./lib/qa-database-safety.js");
const { prepareQaRepairSql } = await import("./lib/qa-schema-sql.js");

const expectedTarget = assertQaDatabaseEnvironment(databaseConfig, {
  confirmationVariable: "NLSTORE_QA_SCHEMA_CONFIRMED"
});
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repairPath = path.resolve(scriptDirectory, "../../database/repair_tidb_schema.sql");
const sourceSql = await fs.readFile(repairPath, "utf8");
const repair = prepareQaRepairSql(sourceSql, expectedTarget.database);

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

  await assertQaConnectionScope(connection, expectedTarget);
  const [objectRows] = await connection.query(
    "SELECT COUNT(*) AS object_count FROM information_schema.tables WHERE table_schema = DATABASE()"
  );
  const objectCount = Number(objectRows[0]?.object_count || 0);
  if (objectCount === 0 && process.env.NLSTORE_QA_EMPTY_DATABASE_CONFIRMED !== "YES") {
    throw new Error("Confirm the empty QA schema before applying its reviewed baseline; no DDL was run.");
  }
  if (objectCount > 0 && process.env.NLSTORE_QA_SCHEMA_BACKUP_CONFIRMED !== "YES") {
    throw new Error("Verify a backup of the existing QA schema before additive repair; no DDL was run.");
  }

  for (let index = 0; index < repair.statements.length; index += 1) {
    try {
      const [result] = await connection.query(repair.statements[index]);
      if (/^SELECT\s+expected\./i.test(repair.statements[index]) && result.length) {
        throw new Error("schema verification found missing objects");
      }
    } catch (error) {
      const code = String(error?.code || "QA_SCHEMA_SQL_ERROR").replace(/[^A-Za-z0-9_]/g, "").slice(0, 48);
      throw new Error(`QA schema repair stopped at reviewed statement ${index + 1}/${repair.statements.length} (${code}). DDL may be partially applied; inspect QA and rerun only after review.`);
    }
  }

  const [tableRows] = await connection.query(
    "SELECT LOWER(table_name) AS table_name FROM information_schema.tables WHERE table_schema = DATABASE()"
  );
  const availableTables = new Set(tableRows.map((row) => String(row.table_name).toLowerCase()));
  const missingTables = repair.expectedTables.filter((table) => !availableTables.has(table.toLowerCase()));
  if (missingTables.length) {
    throw new Error("QA schema repair finished without all expected project tables; inspect the QA schema before starting the service.");
  }

  console.log(`QA schema baseline applied and verified (${repair.expectedTables.length} expected tables).`);
} finally {
  await connection?.end();
}
