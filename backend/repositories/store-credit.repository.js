import { databaseClient } from "../utils/database.util.js";
import { AppError } from "../utils/app-error.util.js";
import { hasDatabaseColumn } from "../utils/schema-capability.util.js";

const exec = (sql, params = [], connection = null) => (connection || databaseClient.getPool()).execute(sql, params);

export class StoreCreditRepository {
  async isSchemaAvailable(connection = null) {
    const [rows] = await exec(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = DATABASE() AND table_name IN (?, ?)`,
      ["customer_store_credit_wallets", "customer_store_credit_ledger"],
      connection
    );
    const tableNames = new Set(rows.map((row) => String(row.table_name ?? row.TABLE_NAME).toLowerCase()));
    if (!tableNames.has("customer_store_credit_wallets") || !tableNames.has("customer_store_credit_ledger")) return false;

    return hasDatabaseColumn(
      (sql, params) => exec(sql, params, connection),
      "orders",
      "store_credit_applied_amount"
    );
  }

  async getBalance(userId, connection = null) {
    const [rows] = await exec("SELECT balance FROM customer_store_credit_wallets WHERE user_id = ? LIMIT 1", [userId], connection);
    return Number(rows[0]?.balance || 0);
  }

  async lockBalance(userId, connection) {
    await exec("INSERT IGNORE INTO customer_store_credit_wallets (user_id, balance) VALUES (?, 0)", [userId], connection);
    const [rows] = await exec("SELECT balance FROM customer_store_credit_wallets WHERE user_id = ? LIMIT 1 FOR UPDATE", [userId], connection);
    return Number(rows[0]?.balance || 0);
  }

  async applyDelta({ userId, amountDelta, sourceType, sourceId = null, idempotencyKey, note = null, actorId = null }, connection) {
    const [existing] = await exec("SELECT id FROM customer_store_credit_ledger WHERE idempotency_key = ? LIMIT 1", [idempotencyKey], connection);
    if (existing[0]) return { replayed: true, balance: await this.getBalance(userId, connection) };

    const current = await this.lockBalance(userId, connection);
    const next = current + Number(amountDelta);
    if (next < -0.009) throw new AppError("Số dư N&L không đủ cho giao dịch này.", 409, "STORE_CREDIT_INSUFFICIENT");
    await exec("UPDATE customer_store_credit_wallets SET balance = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?", [Math.max(0, next), userId], connection);
    await exec(`INSERT INTO customer_store_credit_ledger
      (user_id, amount_delta, source_type, source_id, idempotency_key, note, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, amountDelta, sourceType, sourceId, idempotencyKey, note, actorId], connection);
    return { replayed: false, balance: Math.max(0, next) };
  }
}
