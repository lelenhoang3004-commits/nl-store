import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

await import("../config/app.config.js");
const mysql = (await import("mysql2/promise")).default;
const { databaseConfig } = await import("../config/database.config.js");
const { assertQaConnectionScope, assertQaDatabaseEnvironment } = await import("./lib/qa-database-safety.js");

const expectedTarget = assertQaDatabaseEnvironment(databaseConfig, {
  confirmationVariable: "CHECKOUT_IDEMPOTENCY_QA_CONFIRMED"
});

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const migrationPath = path.resolve(scriptDirectory, "../../database/migrations/20261130_checkout_idempotency.sql");
const migration = await fs.readFile(migrationPath, "utf8");
if (!/^\s*(?:--[^\n]*\n\s*)+CREATE TABLE IF NOT EXISTS `checkout_idempotency`/i.test(migration)) {
  throw new Error("The expected additive checkout idempotency migration was not found.");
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
  await assertQaConnectionScope(connection, expectedTarget);

  await connection.query(migration);
  const [indexes] = await connection.query("SHOW INDEX FROM checkout_idempotency");
  if (!indexes.some((index) => index.Key_name === "uq_checkout_idempotency_actor_key" && Number(index.Non_unique) === 0)) {
    throw new Error("QA migration ran, but the required unique actor/key index was not verified.");
  }
  const [columns] = await connection.query("SHOW COLUMNS FROM checkout_idempotency");
  const columnNames = new Set(columns.map((column) => String(column.Field).toLowerCase()));
  const requiredColumns = ["actor_scope", "idempotency_key", "request_hash", "order_id", "payment_transaction_id", "response_json"];
  const missingColumns = requiredColumns.filter((column) => !columnNames.has(column));
  if (missingColumns.length) throw new Error("QA migration is missing required checkout idempotency columns.");
  console.log("Checkout idempotency additive migration applied and schema verified on QA.");
} finally {
  await connection?.end();
}
