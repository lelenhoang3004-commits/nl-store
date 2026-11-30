import { databaseClient } from "../utils/database.util.js";

export class IdempotencyRepository {
  constructor(client = databaseClient) {
    this.client = client;
  }

  async claim(actorScope, key, requestHash, connection) {
    await connection.execute(
      `INSERT INTO checkout_idempotency (actor_scope, idempotency_key, request_hash)
       VALUES (?, ?, ?)`,
      [actorScope, key, requestHash]
    );
  }

  async complete(actorScope, key, requestHash, result, connection, { orderId = null, paymentTransactionId = null } = {}) {
    const [update] = await connection.execute(
      `UPDATE checkout_idempotency
       SET order_id = ?, payment_transaction_id = ?, response_json = ?
       WHERE actor_scope = ? AND idempotency_key = ? AND request_hash = ?`,
      [orderId, paymentTransactionId, JSON.stringify(result), actorScope, key, requestHash]
    );
    if (Number(update.affectedRows || 0) !== 1) {
      throw new Error("Could not persist the completed idempotency result.");
    }
  }

  async find(actorScope, key) {
    const [rows] = await this.client.getPool().execute(
      `SELECT actor_scope, idempotency_key, request_hash, order_id,
              payment_transaction_id, response_json
       FROM checkout_idempotency
       WHERE actor_scope = ? AND idempotency_key = ?
       LIMIT 1`,
      [actorScope, key]
    );
    return rows[0] || null;
  }
}
