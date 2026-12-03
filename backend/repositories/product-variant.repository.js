import { BaseRepository } from "./base.repository.js";
import { ProductVariant } from "../models/product-variant.model.js";
import { logger } from "../utils/logger.util.js";

const SELECT = `SELECT id, product_id, sku, size, color, color_code, image_url, price, sale_price, stock, sold, status, created_at, updated_at FROM product_variants`;
let schemaReadyPromise = null;

export class ProductVariantRepository extends BaseRepository {
  async ensureSchema() {
    if (!schemaReadyPromise) {
      schemaReadyPromise = this.createSchema();
    }

    return schemaReadyPromise;
  }

  async createSchema() {
    await this.client.getPool().execute(`
      CREATE TABLE IF NOT EXISTS product_variants (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        product_id BIGINT UNSIGNED NOT NULL,
        sku VARCHAR(120) NOT NULL UNIQUE,
        size VARCHAR(50),
        color VARCHAR(50),
        color_code VARCHAR(20),
        image_url VARCHAR(255),
        price DECIMAL(12,2),
        sale_price DECIMAL(12,2),
        stock INT NOT NULL DEFAULT 0,
        sold INT NOT NULL DEFAULT 0,
        status ENUM('active', 'inactive', 'out_of_stock') DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        deleted_at DATETIME,
        KEY idx_product_variants_product (product_id),
        CONSTRAINT fk_product_variants_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await this.ensureTableColumn("product_variants", "image_url", "VARCHAR(255) NULL AFTER color_code");
    await this.ensureTableColumn("order_details", "variant_id", "VARCHAR(100) NULL AFTER product_image_url");
    await this.ensureTableColumn("order_details", "size", "VARCHAR(50) NULL AFTER variant_id");
    await this.ensureTableColumn("order_details", "color", "VARCHAR(50) NULL AFTER size");
  }

  async ensureTableColumn(tableName, columnName, definition) {
    const allowedTables = new Set(["order_details", "product_variants"]);
    if (!allowedTables.has(tableName)) return;

    const [rows] = await this.client.getPool().execute(`SHOW COLUMNS FROM ${tableName} LIKE '${columnName}'`);
    if (!rows.length) {
      await this.client.getPool().execute(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
    }
  }

  async findByProductId(productId, { customerOnly = false, connection = null, forUpdate = false } = {}) {
    const executor = connection || this.client.getPool();
    const [rows] = await executor.execute(`${SELECT} WHERE product_id = ? AND deleted_at IS NULL ${customerOnly ? "AND status = 'active'" : ""} ORDER BY color, size, id ${forUpdate ? "FOR UPDATE" : ""}`, [productId]);
    return rows.map((row) => new ProductVariant(row));
  }

  async findByProductIds(productIds, { customerOnly = false } = {}) {
    if (!productIds.length) return new Map();

    try {
      const placeholders = productIds.map(() => "?").join(",");
      const [rows] = await this.client.getPool().execute(`${SELECT} WHERE product_id IN (${placeholders}) AND deleted_at IS NULL ${customerOnly ? "AND status = 'active'" : ""} ORDER BY product_id, color, size, id`, productIds);
      return rows.reduce((map, row) => {
        const item = new ProductVariant(row);
        if (!map.has(item.productId)) map.set(item.productId, []);
        map.get(item.productId).push(item);
        return map;
      }, new Map());
    } catch (error) {
      if (!isOptionalVariantSchemaError(error)) throw error;

      logger.warn("Product variants are unavailable; returning products without variants.", {
        code: error.code,
        sqlMessage: error.sqlMessage,
        message: error.message
      });
      return new Map();
    }
  }

  async countByProductIds(productIds, { customerOnly = false } = {}) {
    if (!productIds.length) return new Map();

    try {
      const placeholders = productIds.map(() => "?").join(",");
      const [rows] = await this.client.getPool().execute(
        `SELECT product_id, COUNT(*) AS variant_count FROM product_variants WHERE product_id IN (${placeholders}) AND deleted_at IS NULL ${customerOnly ? "AND status = 'active'" : ""} GROUP BY product_id`,
        productIds
      );
      return rows.reduce((map, row) => {
        map.set(Number(row.product_id), Number(row.variant_count || 0));
        return map;
      }, new Map());
    } catch (error) {
      if (!isOptionalVariantSchemaError(error)) throw error;

      logger.warn("Product variants are unavailable; returning zero variant counts.", {
        code: error.code,
        sqlMessage: error.sqlMessage,
        message: error.message
      });
      return new Map();
    }
  }
  async findById(id, { connection = null, forUpdate = false } = {}) {
    const executor = connection || this.client.getPool();
    const [rows] = await executor.execute(`${SELECT} WHERE id = ? AND deleted_at IS NULL LIMIT 1 ${forUpdate ? "FOR UPDATE" : ""}`, [id]);
    return rows[0] ? new ProductVariant(rows[0]) : null;
  }

  async findByIds(ids, { connection = null, forUpdate = false } = {}) {
    const variantIds = uniquePositiveIds(ids);
    if (forUpdate) variantIds.sort((left, right) => left - right);
    if (!variantIds.length) return new Map();

    const executor = connection || this.client.getPool();
    const placeholders = variantIds.map(() => "?").join(",");
    const [rows] = await executor.execute(
      `${SELECT} WHERE id IN (${placeholders}) AND deleted_at IS NULL ORDER BY id ASC ${forUpdate ? "FOR UPDATE" : ""}`,
      variantIds
    );

    return rows.reduce((map, row) => {
      const variant = new ProductVariant(row);
      map.set(Number(variant.id), variant);
      return map;
    }, new Map());
  }

  async findBySku(sku, excludedId = null) {
    const params = [sku];
    if (excludedId) params.push(excludedId);
    const [rows] = await this.client.getPool().execute(`${SELECT} WHERE sku = ? AND deleted_at IS NULL ${excludedId ? "AND id <> ?" : ""} LIMIT 1`, params);
    return rows[0] ? new ProductVariant(rows[0]) : null;
  }

  async findByProductColorSize(productId, color, size, excludedId = null) {
    const params = [productId, String(color || "").trim().toLowerCase(), String(size || "").trim().toLowerCase()];
    if (excludedId) params.push(excludedId);
    const [rows] = await this.client.getPool().execute(`${SELECT} WHERE product_id = ? AND deleted_at IS NULL AND LOWER(TRIM(color)) = ? AND LOWER(TRIM(size)) = ? ${excludedId ? "AND id <> ?" : ""} LIMIT 1`, params);
    return rows[0] ? new ProductVariant(rows[0]) : null;
  }


  async findAnyBySku(sku, excludedId = null, connection = null) {
    const executor = connection || this.client.getPool();
    const params = [sku];
    if (excludedId) params.push(excludedId);
    const [rows] = await executor.execute(`SELECT id, product_id, sku, size, color, color_code, image_url, price, sale_price, stock, sold, status, created_at, updated_at, deleted_at FROM product_variants WHERE sku = ? ${excludedId ? "AND id <> ?" : ""} LIMIT 1`, params);
    return rows[0] || null;
  }

  async findAnyByProductColorSize(productId, color, size, excludedId = null, connection = null) {
    const executor = connection || this.client.getPool();
    const params = [productId, String(color || "").trim().toLowerCase(), String(size || "").trim().toLowerCase()];
    if (excludedId) params.push(excludedId);
    const [rows] = await executor.execute(`SELECT id, product_id, sku, size, color, color_code, image_url, price, sale_price, stock, sold, status, created_at, updated_at, deleted_at FROM product_variants WHERE product_id = ? AND LOWER(TRIM(color)) = ? AND LOWER(TRIM(size)) = ? ${excludedId ? "AND id <> ?" : ""} LIMIT 1`, params);
    return rows[0] || null;
  }

  async restore(id, payload, connection = null) {
    const executor = connection || this.client.getPool();
    await executor.execute(`UPDATE product_variants SET product_id=?, sku=?, size=?, color=?, color_code=?, image_url=?, price=?, sale_price=?, stock=?, sold=?, status=?, deleted_at=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?`, [...this.params(payload), id]);
    return this.findById(id, { connection });
  }
  async create(payload, connection = null) {
    const executor = connection || this.client.getPool();
    const [result] = await executor.execute(`INSERT INTO product_variants (product_id, sku, size, color, color_code, image_url, price, sale_price, stock, sold, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, this.params(payload));
    return this.findById(result.insertId, { connection });
  }

  async update(id, payload, connection = null) {
    const executor = connection || this.client.getPool();
    await executor.execute(`UPDATE product_variants SET product_id=?, sku=?, size=?, color=?, color_code=?, image_url=?, price=?, sale_price=?, stock=?, sold=?, status=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL`, [...this.params(payload), id]);
    return this.findById(id, { connection });
  }

  async updateStock(id, payload) {
    const stock = Number(payload.stock ?? 0);
    const nextStatus = stock > 0 ? "active" : "out_of_stock";
    const [result] = await this.client.getPool().execute(`UPDATE product_variants SET stock=?, status=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL`, [stock, nextStatus, id]);
    return result.affectedRows > 0;
  }

  async updateStatus(id, status, connection = null) {
    const executor = connection || this.client.getPool();
    const [result] = await executor.execute(`UPDATE product_variants SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL`, [status, id]);
    return result.affectedRows > 0;
  }

  async softDelete(id, connection = null) {
    const executor = connection || this.client.getPool();
    const [result] = await executor.execute(`UPDATE product_variants SET deleted_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL`, [id]);
    return result.affectedRows > 0;
  }


  async countOrderReferencesByVariantIds(variantIds, connection = null) {
    if (!variantIds.length) return 0;
    const executor = connection || this.client.getPool();
    const placeholders = variantIds.map(() => "?").join(",");
    const [rows] = await executor.execute(`SELECT COUNT(*) AS total FROM order_details WHERE variant_id IN (${placeholders})`, variantIds.map(String));
    return Number(rows[0]?.total || 0);
  }

  async countOpenOrderReferencesByVariantIds(variantIds, connection = null) {
    if (!variantIds.length) return 0;
    const executor = connection || this.client.getPool();
    const placeholders = variantIds.map(() => "?").join(",");
    const [rows] = await executor.execute(
      `SELECT COUNT(DISTINCT od.id) AS total
       FROM product_variants pv
       JOIN order_details od ON od.product_id = pv.product_id AND (
         (od.variant_id REGEXP '^[0-9]+$' AND pv.id = CAST(od.variant_id AS UNSIGNED))
         OR (od.variant_id IS NOT NULL AND od.variant_id <> '' AND od.variant_id NOT REGEXP '^[0-9]+$'
           AND LOWER(pv.size) = LOWER(od.size) AND LOWER(pv.color) = LOWER(od.color))
       )
       JOIN orders o ON o.id = od.order_id
       WHERE pv.id IN (${placeholders}) AND pv.deleted_at IS NULL
         AND LOWER(COALESCE(o.status, '')) NOT IN ('completed', 'cancelled', 'refunded')`,
      variantIds.map(String)
    );
    return Number(rows[0]?.total || 0);
  }

  async deleteCartItemsByVariantIds(variantIds, connection = null) {
    if (!variantIds.length) return 0;
    const executor = connection || this.client.getPool();
    const placeholders = variantIds.map(() => "?").join(",");
    const [result] = await executor.execute(`DELETE FROM cart_items WHERE variant_id IN (${placeholders})`, variantIds.map(String));
    return Number(result.affectedRows || 0);
  }

  async softDeleteByProductId(productId, connection = null) {
    const executor = connection || this.client.getPool();
    const [result] = await executor.execute(`UPDATE product_variants SET deleted_at=CURRENT_TIMESTAMP, status='inactive', stock=0, updated_at=CURRENT_TIMESTAMP WHERE product_id=? AND deleted_at IS NULL`, [productId]);
    return Number(result.affectedRows || 0);
  }
  async updateInventory(id, quantity, connection) {
    const [result] = await connection.execute(`UPDATE product_variants SET stock=stock-?, sold=sold+?, status=CASE WHEN stock-? <= 0 THEN 'out_of_stock' ELSE status END, updated_at=CURRENT_TIMESTAMP WHERE id=? AND stock>=? AND deleted_at IS NULL`, [quantity, quantity, quantity, id, quantity]);
    return result.affectedRows > 0;
  }

  async updateInventories(inventoryUpdates, connection) {
    const updates = normalizeInventoryUpdates(inventoryUpdates);
    if (!updates.length) return true;

    const batchSize = 100;
    for (let offset = 0; offset < updates.length; offset += batchSize) {
      const batch = updates.slice(offset, offset + batchSize);
      const caseSql = `CASE id ${batch.map(() => "WHEN ? THEN ?").join(" ")} ELSE 0 END`;
      const caseParams = batch.flatMap(({ id, quantity }) => [id, quantity]);
      const idParams = batch.map(({ id }) => id);
      const [result] = await connection.execute(
        `UPDATE product_variants
         SET status = CASE WHEN stock - ${caseSql} <= 0 THEN 'out_of_stock' ELSE status END,
             stock = stock - ${caseSql},
             sold = sold + ${caseSql},
             updated_at = CURRENT_TIMESTAMP
         WHERE id IN (${batch.map(() => "?").join(", ")})
           AND stock >= ${caseSql}
           AND deleted_at IS NULL`,
        [...caseParams, ...caseParams, ...caseParams, ...idParams, ...caseParams]
      );
      if (Number(result.affectedRows || 0) !== batch.length) return false;
    }

    return true;
  }

  async syncProductInventory(productId, connection = null) {
    const executor = connection || this.client.getPool();
    await executor.execute(`UPDATE products p SET p.stock=COALESCE((SELECT SUM(pv.stock) FROM product_variants pv WHERE pv.product_id=p.id AND pv.deleted_at IS NULL),0), p.sold=COALESCE((SELECT SUM(pv.sold) FROM product_variants pv WHERE pv.product_id=p.id AND pv.deleted_at IS NULL),0), p.updated_at=CURRENT_TIMESTAMP WHERE p.id=? AND p.deleted_at IS NULL`, [productId]);
  }

  params(payload) { return [payload.productId, payload.sku, payload.size, payload.color, payload.colorCode, payload.imageUrl, payload.price, payload.salePrice, payload.stock, payload.sold, payload.status]; }
}

function isOptionalVariantSchemaError(error) {
  return new Set([
    "ER_NO_SUCH_TABLE",
    "ER_BAD_FIELD_ERROR",
    "ER_TABLEACCESS_DENIED_ERROR",
    "ER_DBACCESS_DENIED_ERROR",
    "ER_SPECIFIC_ACCESS_DENIED_ERROR"
  ]).has(error?.code);
}
function uniquePositiveIds(ids = []) {
  return [...new Set(ids
    .map((id) => Number(id))
    .filter((id) => Number.isInteger(id) && id > 0))];
}

function normalizeInventoryUpdates(updates = []) {
  const totals = new Map();
  for (const update of Array.isArray(updates) ? updates : []) {
    const id = Number(update?.id);
    const quantity = Number(update?.quantity);
    if (!Number.isInteger(id) || id < 1 || !Number.isInteger(quantity) || quantity < 1) continue;
    totals.set(id, Number(totals.get(id) || 0) + quantity);
  }
  return [...totals].map(([id, quantity]) => ({ id, quantity })).sort((left, right) => left.id - right.id);
}
