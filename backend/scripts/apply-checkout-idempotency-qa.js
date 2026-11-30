import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

await import("../config/app.config.js");
const mysql = (await import("mysql2/promise")).default;
const { databaseConfig } = await import("../config/database.config.js");

if (process.env.CHECKOUT_IDEMPOTENCY_QA_CONFIRMED !== "YES") {
  throw new Error("Refusing to connect. Set CHECKOUT_IDEMPOTENCY_QA_CONFIRMED=YES only for the dedicated QA database.");
}
if (!/[_-]qa$/i.test(databaseConfig.database) || databaseConfig.database.toLowerCase() === "n_l_shop") {
  throw new Error("Refusing to connect: the configured database name must end in _qa or -qa.");
}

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
  const [rows] = await connection.query("SELECT DATABASE() AS database_name");
  if (String(rows[0]?.database_name || "").toLowerCase() !== databaseConfig.database.toLowerCase()) {
    throw new Error("Connected database does not match the explicitly configured QA database; migration was not run.");
  }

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
