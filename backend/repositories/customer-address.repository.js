import { BaseRepository } from "./base.repository.js";
import { AppError } from "../utils/app-error.util.js";

const ADDRESS_COLUMNS = `id, user_id, recipient_name, phone, email, label,
  detail_address, province_code, province_name, ward_code, ward_name,
  country, is_default, created_at, updated_at`;

export class CustomerAddressRepository extends BaseRepository {
  async listByUserId(userId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT ${ADDRESS_COLUMNS} FROM customer_addresses
       WHERE user_id = ?
       ORDER BY is_default DESC, updated_at DESC, id DESC`,
      [userId]
    );
    return rows.map(mapAddressRow);
  }

  async createForUser(userId, address) {
    return this.client.withTransaction(async (connection) => {
      await lockCustomer(connection, userId);
      const [rows] = await connection.execute(
        `SELECT id FROM customer_addresses WHERE user_id = ? FOR UPDATE`,
        [userId]
      );
      const makeDefault = Boolean(address.isDefault) || rows.length === 0;
      if (makeDefault) await clearDefault(connection, userId);
      const id = await insertAddress(connection, userId, address, makeDefault);
      return findOwnedAddress(connection, userId, id);
    });
  }

  async updateForUser(userId, addressId, address) {
    return this.client.withTransaction(async (connection) => {
      await lockCustomer(connection, userId);
      const [rows] = await connection.execute(
        `SELECT id, is_default FROM customer_addresses WHERE id = ? AND user_id = ? FOR UPDATE`,
        [addressId, userId]
      );
      const existing = rows[0];
      if (!existing) throw addressNotFound();

      const makeDefault = address.isDefault === undefined ? Boolean(existing.is_default) : Boolean(address.isDefault);
      if (makeDefault) await clearDefault(connection, userId);
      const [result] = await connection.execute(
        `UPDATE customer_addresses SET
          recipient_name = ?, phone = ?, email = ?, label = ?, detail_address = ?,
          province_code = ?, province_name = ?, ward_code = ?, ward_name = ?, country = ?,
          is_default = ?, default_user_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`,
        [...addressValues(address), makeDefault ? 1 : 0, makeDefault ? userId : null, addressId, userId]
      );
      if (!result.affectedRows) throw addressNotFound();
      if (!makeDefault && Boolean(existing.is_default)) await promoteNextDefault(connection, userId, addressId);
      return findOwnedAddress(connection, userId, addressId);
    });
  }

  async setDefaultForUser(userId, addressId) {
    return this.client.withTransaction(async (connection) => {
      await lockCustomer(connection, userId);
      const [rows] = await connection.execute(
        `SELECT id FROM customer_addresses WHERE id = ? AND user_id = ? FOR UPDATE`,
        [addressId, userId]
      );
      if (!rows[0]) throw addressNotFound();
      await clearDefault(connection, userId);
      await connection.execute(
        `UPDATE customer_addresses SET is_default = 1, default_user_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ?`,
        [userId, addressId, userId]
      );
      return findOwnedAddress(connection, userId, addressId);
    });
  }

  async deleteForUser(userId, addressId) {
    return this.client.withTransaction(async (connection) => {
      await lockCustomer(connection, userId);
      const [rows] = await connection.execute(
        `SELECT id, is_default FROM customer_addresses WHERE id = ? AND user_id = ? FOR UPDATE`,
        [addressId, userId]
      );
      const existing = rows[0];
      if (!existing) throw addressNotFound();
      await connection.execute(
        `DELETE FROM customer_addresses WHERE id = ? AND user_id = ?`,
        [addressId, userId]
      );
      const promotedId = Boolean(existing.is_default) ? await promoteNextDefault(connection, userId) : null;
      return {
        id: Number(addressId),
        deleted: true,
        defaultAddress: promotedId ? await findOwnedAddress(connection, userId, promotedId) : null
      };
    });
  }

  async ensureDefaultForUser(userId, address) {
    return this.client.withTransaction(async (connection) => {
      await lockCustomer(connection, userId);
      const [rows] = await connection.execute(
        `SELECT id, is_default FROM customer_addresses WHERE user_id = ?
         ORDER BY is_default DESC, id ASC FOR UPDATE`,
        [userId]
      );
      const existingDefault = rows.find((row) => Boolean(row.is_default));
      if (existingDefault) return findOwnedAddress(connection, userId, existingDefault.id);
      if (rows[0]) {
        await clearDefault(connection, userId);
        await connection.execute(
          `UPDATE customer_addresses SET is_default = 1, default_user_id = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND user_id = ?`,
          [userId, rows[0].id, userId]
        );
        return findOwnedAddress(connection, userId, rows[0].id);
      }
      const id = await insertAddress(connection, userId, address, true);
      return findOwnedAddress(connection, userId, id);
    });
  }
}

async function lockCustomer(connection, userId) {
  const [rows] = await connection.execute(
    `SELECT id FROM users WHERE id = ? AND deleted_at IS NULL FOR UPDATE`,
    [userId]
  );
  if (!rows[0]) throw new AppError("Customer account was not found.", 404, "USER_NOT_FOUND");
}

async function clearDefault(connection, userId) {
  await connection.execute(
    `UPDATE customer_addresses SET is_default = 0, default_user_id = NULL
     WHERE user_id = ? AND is_default = 1`,
    [userId]
  );
}

async function promoteNextDefault(connection, userId, excludedId = null) {
  const excludeSql = excludedId === null ? "" : " AND id <> ?";
  const params = excludedId === null ? [userId] : [userId, excludedId];
  const [rows] = await connection.execute(
    `SELECT id FROM customer_addresses WHERE user_id = ?${excludeSql}
     ORDER BY updated_at DESC, id DESC LIMIT 1 FOR UPDATE`,
    params
  );
  if (!rows[0]) return null;
  await connection.execute(
    `UPDATE customer_addresses SET is_default = 1, default_user_id = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND user_id = ?`,
    [userId, rows[0].id, userId]
  );
  return rows[0].id;
}

async function insertAddress(connection, userId, address, makeDefault) {
  const [result] = await connection.execute(
    `INSERT INTO customer_addresses
      (user_id, recipient_name, phone, email, label, detail_address,
       province_code, province_name, ward_code, ward_name, country,
       is_default, default_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, ...addressValues(address), makeDefault ? 1 : 0, makeDefault ? userId : null]
  );
  return result.insertId;
}

function addressValues(address) {
  return [
    address.recipientName,
    address.phone,
    address.email,
    address.label,
    address.detailAddress,
    address.provinceCode,
    address.provinceName,
    address.wardCode,
    address.wardName,
    address.country
  ];
}

async function findOwnedAddress(connection, userId, addressId) {
  const [rows] = await connection.execute(
    `SELECT ${ADDRESS_COLUMNS} FROM customer_addresses WHERE user_id = ? AND id = ? LIMIT 1`,
    [userId, addressId]
  );
  if (!rows[0]) throw addressNotFound();
  return mapAddressRow(rows[0]);
}

function mapAddressRow(row) {
  return {
    id: Number(row.id),
    recipientName: row.recipient_name,
    phone: row.phone,
    email: row.email,
    label: row.label,
    detailAddress: row.detail_address,
    provinceCode: row.province_code,
    provinceName: row.province_name,
    wardCode: row.ward_code,
    wardName: row.ward_name,
    country: row.country,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function addressNotFound() {
  return new AppError("Shipping address was not found.", 404, "CUSTOMER_ADDRESS_NOT_FOUND");
}
