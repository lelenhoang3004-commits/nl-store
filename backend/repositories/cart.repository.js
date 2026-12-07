/**
 * Cart repository.
 * It owns MySQL access for carts and cart_items.
 */
import { BaseRepository } from "./base.repository.js";
import { Cart, CartItem } from "../models/cart.model.js";
import { Order } from "../models/order.model.js";
import { PaymentTransaction } from "../models/payment.model.js";
import { Product } from "../models/product.model.js";
import { logger } from "../utils/logger.util.js";
import { AppError } from "../utils/app-error.util.js";
import { hasDatabaseColumn } from "../utils/schema-capability.util.js";

let schemaReadyPromise = null;

export class CartRepository extends BaseRepository {
  async ensureSchema() {
    if (!schemaReadyPromise) {
      schemaReadyPromise = this.createSchema();
    }

    return schemaReadyPromise;
  }

  async createSchema() {
    await this.client.getPool().execute(`
      CREATE TABLE IF NOT EXISTS carts (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        status ENUM('active', 'converted', 'abandoned') DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        deleted_at DATETIME,
        UNIQUE KEY uq_carts_user_status (user_id, status),
        CONSTRAINT fk_carts_user
          FOREIGN KEY (user_id) REFERENCES users(id)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await this.client.getPool().execute(`
      CREATE TABLE IF NOT EXISTS cart_items (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        cart_id BIGINT UNSIGNED NOT NULL,
        product_id BIGINT UNSIGNED NOT NULL,
        variant_id VARCHAR(100),
        variant_key VARCHAR(255) NOT NULL,
        size VARCHAR(50),
        color VARCHAR(80),
        product_name VARCHAR(200) NOT NULL,
        product_sku VARCHAR(100),
        product_image_url VARCHAR(255),
        unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
        quantity INT NOT NULL DEFAULT 1,
        total_price DECIMAL(12,2) NOT NULL DEFAULT 0,
        is_selected TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_cart_items_variant (cart_id, variant_key),
        CONSTRAINT fk_cart_items_cart
          FOREIGN KEY (cart_id) REFERENCES carts(id)
          ON DELETE CASCADE,
        CONSTRAINT fk_cart_items_product
          FOREIGN KEY (product_id) REFERENCES products(id)
          ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await this.ensureCartItemsColumn("is_selected", "TINYINT(1) NOT NULL DEFAULT 1");
    await this.ensureTableColumn("order_details", "variant_id", "VARCHAR(100) NULL AFTER product_image_url");
    await this.ensureTableColumn("order_details", "size", "VARCHAR(50) NULL AFTER variant_id");
    await this.ensureTableColumn("order_details", "color", "VARCHAR(50) NULL AFTER size");
  }

  async ensureCartItemsColumn(columnName, definition) {
    const [rows] = await this.client.getPool().execute(
      `SHOW COLUMNS FROM cart_items LIKE '${columnName}'`
    );

    if (!rows.length) {
      await this.client.getPool().execute(`ALTER TABLE cart_items ADD COLUMN ${columnName} ${definition}`);
    }
  }

  async ensureTableColumn(tableName, columnName, definition) {
    const allowedTables = new Set(["order_details"]);
    if (!allowedTables.has(tableName)) return;
    const [rows] = await this.client.getPool().execute(`SHOW COLUMNS FROM ${tableName} LIKE '${columnName}'`);
    if (!rows.length) await this.client.getPool().execute(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }

  async findActiveCartByUserId(userId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT id, user_id, status, created_at, updated_at
      FROM carts
      WHERE user_id = ? AND status = 'active' AND deleted_at IS NULL
      LIMIT 1`,
      [userId]
    );

    if (!rows[0]) {
      return null;
    }

    const items = await this.findItemsByCartId(rows[0].id);
    return new Cart({ ...rows[0], items });
  }

  async createActiveCart(userId, connection = null) {
    const executor = connection || this.client.getPool();
    const [result] = await executor.execute(
      `INSERT INTO carts (user_id, status)
      VALUES (?, 'active')
      ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), updated_at = CURRENT_TIMESTAMP`,
      [userId]
    );

    return result.insertId || null;
  }

  async findProductById(productId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT
        id,
        name,
        slug,
        sku,
        category_id,
        brand,
        short_description,
        description,
        price,
        sale_price,
        stock,
        sold,
        status,
        thumbnail_url,
        gallery_urls,
        tags,
        created_at,
        updated_at
      FROM products
      WHERE id = ? AND deleted_at IS NULL
      LIMIT 1`,
      [productId]
    );

    return rows[0] ? new Product(rows[0]) : null;
  }

  async findProductsByIds(productIds) {
    const ids = uniquePositiveIds(productIds);
    if (!ids.length) return new Map();

    const placeholders = ids.map(() => "?").join(",");
    const [rows] = await this.client.getPool().execute(
      `SELECT
        id,
        name,
        slug,
        sku,
        category_id,
        brand,
        short_description,
        description,
        price,
        sale_price,
        stock,
        sold,
        status,
        thumbnail_url,
        gallery_urls,
        tags,
        created_at,
        updated_at
      FROM products
      WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
      ids
    );

    return rows.reduce((map, row) => {
      const product = new Product(row);
      map.set(Number(product.id), product);
      return map;
    }, new Map());
  }

  async findItemByVariantKey(cartId, variantKey, connection = null, forUpdate = false) {
    const executor = connection || this.client.getPool();
    const [rows] = await executor.execute(
      `SELECT id, cart_id, product_id, variant_id, variant_key, size, color, product_name,
        product_sku, product_image_url, unit_price, quantity, total_price, is_selected, created_at, updated_at
      FROM cart_items
      WHERE cart_id = ? AND variant_key = ?
      LIMIT 1 ${forUpdate ? "FOR UPDATE" : ""}`,
      [cartId, variantKey]
    );

    return rows[0] ? new CartItem(rows[0]) : null;
  }

  async addItem(cartId, payload, connection = null) {
    const executor = connection || this.client.getPool();
    await executor.execute(
      `INSERT INTO cart_items
        (cart_id, product_id, variant_id, variant_key, size, color, product_name, product_sku, product_image_url, unit_price, quantity, total_price, is_selected)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        cartId,
        payload.productId,
        payload.variantId,
        payload.variantKey,
        payload.size,
        payload.color,
        payload.productName,
        payload.productSku,
        payload.productImageUrl,
        payload.unitPrice,
        payload.quantity,
        payload.totalPrice
      ]
    );
  }

  async updateItemQuantity(itemId, quantity, unitPrice, connection = null) {
    const executor = connection || this.client.getPool();
    await executor.execute(
      `UPDATE cart_items
      SET quantity = ?,
        total_price = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [quantity, quantity * unitPrice, itemId]
    );
  }

  async findItemByIdForUser(userId, itemId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT ci.id, ci.cart_id, ci.product_id, ci.variant_id, ci.variant_key, ci.size, ci.color,
        ci.product_name, ci.product_sku, ci.product_image_url, ci.unit_price, ci.quantity,
        ci.total_price, ci.is_selected, ci.created_at, ci.updated_at
      FROM cart_items ci
      INNER JOIN carts c ON c.id = ci.cart_id
      WHERE ci.id = ? AND c.user_id = ? AND c.status = 'active' AND c.deleted_at IS NULL
      LIMIT 1`,
      [itemId, userId]
    );

    return rows[0] ? new CartItem(rows[0]) : null;
  }

  async updateItemSelection(itemId, isSelected, connection = null) {
    const executor = connection || this.client.getPool();
    await executor.execute(
      `UPDATE cart_items
      SET is_selected = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [isSelected ? 1 : 0, itemId]
    );
  }

  async updateAllSelection(cartId, isSelected, connection = null) {
    const executor = connection || this.client.getPool();
    await executor.execute(
      `UPDATE cart_items
      SET is_selected = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE cart_id = ?`,
      [isSelected ? 1 : 0, cartId]
    );
  }

  async deleteItem(itemId, connection = null) {
    const executor = connection || this.client.getPool();
    await executor.execute(
      `DELETE FROM cart_items WHERE id = ?`,
      [itemId]
    );
  }

  async findItemsByCartId(cartId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT id, cart_id, product_id, variant_id, variant_key, size, color, product_name,
        product_sku, product_image_url, unit_price, quantity, total_price, is_selected, created_at, updated_at
      FROM cart_items
      WHERE cart_id = ?
      ORDER BY updated_at DESC, id DESC`,
      [cartId]
    );

    logger.sql("Cart items query executed.", {
      repository: "CartRepository",
      operation: "findItemsByCartId",
      totalItems: rows.length
    });

    return rows.map((row) => new CartItem(row));
  }

  async findSelectedItemsByCartId(cartId, connection = null) {
    const executor = connection || this.client.getPool();
    const [rows] = await executor.execute(
      `SELECT id, cart_id, product_id, variant_id, variant_key, size, color, product_name,
        product_sku, product_image_url, unit_price, quantity, total_price, is_selected, created_at, updated_at
      FROM cart_items
      WHERE cart_id = ? AND is_selected = 1
      ORDER BY id ASC`,
      [cartId]
    );

    return rows.map((row) => new CartItem(row));
  }

  async findProductForUpdate(productId, connection) {
    const [rows] = await connection.execute(
      `SELECT
        id,
        name,
        slug,
        sku,
        category_id,
        brand,
        short_description,
        description,
        price,
        sale_price,
        stock,
        sold,
        status,
        thumbnail_url,
        gallery_urls,
        tags,
        created_at,
        updated_at
      FROM products
      WHERE id = ? AND deleted_at IS NULL
      LIMIT 1
      FOR UPDATE`,
      [productId]
    );

    return rows[0] ? new Product(rows[0]) : null;
  }

  async findProductsForUpdate(productIds, connection) {
    const ids = uniquePositiveIds(productIds).sort((left, right) => left - right);
    if (!ids.length) return new Map();

    const placeholders = ids.map(() => "?").join(", ");
    const [rows] = await connection.execute(
      `SELECT
        id,
        name,
        slug,
        sku,
        category_id,
        brand,
        short_description,
        description,
        price,
        sale_price,
        stock,
        sold,
        status,
        thumbnail_url,
        gallery_urls,
        tags,
        created_at,
        updated_at
      FROM products
      WHERE id IN (${placeholders}) AND deleted_at IS NULL
      ORDER BY id ASC
      FOR UPDATE`,
      ids
    );

    return rows.reduce((products, row) => {
      const product = new Product(row);
      products.set(Number(product.id), product);
      return products;
    }, new Map());
  }

  async updateProductInventory(productId, quantity, connection) {
    const [result] = await connection.execute(
      `UPDATE products
      SET stock = stock - ?,
        sold = sold + ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND stock >= ? AND deleted_at IS NULL`,
      [quantity, quantity, productId, quantity]
    );
    return Number(result.affectedRows || 0) === 1;
  }

  async updateProductInventories(inventoryUpdates, connection) {
    const updates = normalizeInventoryUpdates(inventoryUpdates, "productId");
    if (!updates.length) return true;

    const batchSize = 100;
    for (let offset = 0; offset < updates.length; offset += batchSize) {
      const batch = updates.slice(offset, offset + batchSize);
      const caseSql = `CASE id ${batch.map(() => "WHEN ? THEN ?").join(" ")} ELSE 0 END`;
      const caseParams = batch.flatMap(({ id, quantity }) => [id, quantity]);
      const idParams = batch.map(({ id }) => id);
      const [result] = await connection.execute(
        `UPDATE products
         SET stock = stock - ${caseSql},
             sold = sold + ${caseSql},
             updated_at = CURRENT_TIMESTAMP
         WHERE id IN (${batch.map(() => "?").join(", ")})
           AND stock >= ${caseSql}
           AND deleted_at IS NULL`,
        [...caseParams, ...caseParams, ...idParams, ...caseParams]
      );
      if (Number(result.affectedRows || 0) !== batch.length) return false;
    }

    return true;
  }

  async countActiveVariantsForProduct(productId, connection) {
    const [rows] = await connection.execute(
      `SELECT COUNT(*) AS total FROM product_variants
       WHERE product_id = ? AND deleted_at IS NULL AND status IN ('active', 'out_of_stock')`,
      [productId]
    );
    return Number(rows[0]?.total || 0);
  }

  async createOrder(payload, connection) {
    const hasStoreCreditColumn = await hasDatabaseColumn(
      (sql, params) => connection.execute(sql, params),
      "orders",
      "store_credit_applied_amount"
    );
    const storeCreditAppliedAmount = Number(payload.storeCreditAppliedAmount || 0);
    if (!hasStoreCreditColumn && storeCreditAppliedAmount > 0) {
      throw new AppError(
        "Thanh toán bằng số dư N&L tạm thời chưa khả dụng vì cơ sở dữ liệu cần được cập nhật.",
        503,
        "STORE_CREDIT_SCHEMA_UNAVAILABLE"
      );
    }

    const values = [
      payload.orderCode,
      payload.customerId,
      payload.customerName,
      payload.customerEmail,
      payload.customerPhone,
      JSON.stringify(payload.shippingAddress || null),
      payload.status,
      payload.paymentStatus,
      payload.paymentMethod,
      payload.subtotal,
      payload.discountTotal,
      payload.shippingFee,
      payload.taxTotal,
      payload.grandTotal,
      payload.paidAmount,
      ...(hasStoreCreditColumn ? [storeCreditAppliedAmount] : []),
      payload.loyaltyPointsRedeemed || 0,
      payload.loyaltyPointsEarned || 0,
      payload.loyaltyDiscountAmount || 0,
      payload.loyaltyEligibleAmount || 0,
      payload.loyaltyPolicySnapshot ? JSON.stringify(payload.loyaltyPolicySnapshot) : null,
      payload.note
    ];
    const [result] = await connection.execute(
      `INSERT INTO orders
        (order_code, customer_id, customer_name, customer_email, customer_phone, shipping_address, status, payment_status, payment_method, subtotal, discount_total, shipping_fee, tax_total, grand_total, paid_amount${hasStoreCreditColumn ? ", store_credit_applied_amount" : ""}, loyalty_points_redeemed, loyalty_points_earned, loyalty_discount_amount, loyalty_eligible_amount, loyalty_policy_snapshot, note)
      VALUES (${values.map(() => "?").join(", ")})`,
      values
    );

    return result.insertId;
  }

  async createOrderDetails(orderId, items, connection) {
    if (!items.length) return;

    const productIds = [...new Set(items.map((item) => Number(item.productId)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    const costsByProduct = new Map();
    if (productIds.length) {
      const [costRows] = await connection.execute(
        `SELECT p.id AS product_id, p.cost_price AS product_cost, pv.id AS variant_id, pv.cost_price AS variant_cost
         FROM products p LEFT JOIN product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL
         WHERE p.id IN (${productIds.map(() => "?").join(",")})`, productIds
      );
      for (const row of costRows) {
        const productId = Number(row.product_id);
        if (!costsByProduct.has(productId)) costsByProduct.set(productId, { product: row.product_cost == null ? null : Number(row.product_cost), variants: new Map() });
        if (row.variant_id) costsByProduct.get(productId).variants.set(Number(row.variant_id), row.variant_cost == null ? null : Number(row.variant_cost));
      }
    }

    const batchSize = 100;
    const columns = "order_id, product_id, product_name, product_sku, product_image_url, variant_id, size, color, quantity, unit_price, unit_cost_snapshot, discount_amount, total_price";
    for (let offset = 0; offset < items.length; offset += batchSize) {
      const batch = items.slice(offset, offset + batchSize);
      const placeholders = batch.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      const values = batch.flatMap((item) => [
        orderId,
        item.productId,
        item.productName,
        item.productSku,
        item.productImageUrl,
        item.variantId,
        item.size,
        item.color,
        item.quantity,
        item.unitPrice,
          snapshotCost(costsByProduct.get(Number(item.productId)), item.variantId),
        0,
        item.totalPrice
      ]);

      await connection.execute(
        `INSERT INTO order_details (${columns}) VALUES ${placeholders}`,
        values
      );
    }
  }

  async findOrderDetailsForInventory(orderId, connection) {
    const [rows] = await connection.execute(
      `SELECT id, order_id, product_id, product_name, product_sku, variant_id, size, color, quantity
       FROM order_details WHERE order_id = ? ORDER BY id ASC`, [orderId]
    );
    return rows;
  }

  async addOrderHistory(orderId, payload, connection) {
    await connection.execute(
      `INSERT INTO order_histories
        (order_id, status, note, changed_by)
      VALUES (?, ?, ?, ?)`,
      [orderId, payload.status, payload.note, payload.changedBy]
    );
  }

  async createPaymentTransaction(payload, connection) {
    const [result] = await connection.execute(
      `INSERT INTO payment_transactions
        (order_id, payment_method_id, transaction_code, provider, method, amount, currency, status, paid_at, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        payload.orderId,
        payload.paymentMethodId,
        payload.transactionCode,
        payload.provider,
        payload.method,
        payload.amount,
        payload.currency,
        payload.status,
        payload.paidAt,
        JSON.stringify(payload.metadata || null)
      ]
    );

    return result.insertId;
  }

  async addPaymentHistory(transactionId, payload, connection) {
    await connection.execute(
      `INSERT INTO payment_histories
        (transaction_id, status, note, changed_by)
      VALUES (?, ?, ?, ?)`,
      [transactionId, payload.status, payload.note, payload.changedBy]
    );
  }

  async deleteItems(itemIds, connection) {
    if (!itemIds.length) {
      return;
    }

    const placeholders = itemIds.map(() => "?").join(", ");
    await connection.execute(
      `DELETE FROM cart_items WHERE id IN (${placeholders})`,
      itemIds
    );
  }

  async findOrderById(orderId, connection = null) {
    const executor = connection || this.client.getPool();
    const [rows] = await executor.execute(
      `SELECT
        id,
        order_code,
        customer_id,
        customer_name,
        customer_email,
        customer_phone,
        shipping_address,
        status,
        payment_status,
        payment_method,
        subtotal,
        discount_total,
        shipping_fee,
        tax_total,
        grand_total,
        paid_amount,
        note,
        created_at,
        updated_at
      FROM orders
      WHERE id = ? AND deleted_at IS NULL
      LIMIT 1`,
      [orderId]
    );

    return rows[0] ? new Order(rows[0]) : null;
  }

  async findCheckoutAttempt(customerId, orderCode) {
    const [rows] = await this.client.getPool().execute(
      `SELECT
        o.id,
        o.order_code,
        o.customer_id,
        o.customer_name,
        o.customer_email,
        o.customer_phone,
        o.shipping_address,
        o.status,
        o.payment_status,
        o.payment_method,
        o.subtotal,
        o.discount_total,
        o.shipping_fee,
        o.tax_total,
        o.grand_total,
        o.paid_amount,
        o.note,
        o.created_at,
        o.updated_at,
        pt.id AS payment_transaction_id,
        pt.order_id AS payment_order_id,
        pt.payment_method_id,
        pt.transaction_code,
        pt.provider,
        pt.method AS transaction_method,
        pt.amount AS transaction_amount,
        pt.currency AS transaction_currency,
        pt.status AS transaction_status,
        pt.paid_at,
        pt.metadata AS transaction_metadata,
        pt.created_at AS transaction_created_at
      FROM orders o
      INNER JOIN payment_transactions pt ON pt.order_id = o.id
      WHERE o.customer_id = ?
        AND o.order_code = ?
        AND o.deleted_at IS NULL
      ORDER BY pt.id DESC
      LIMIT 1`,
      [customerId, orderCode]
    );

    if (!rows[0]) return null;
    const row = rows[0];
    return {
      order: new Order(row),
      paymentTransaction: new PaymentTransaction({
        id: row.payment_transaction_id,
        orderId: row.payment_order_id,
        paymentMethodId: row.payment_method_id,
        transactionCode: row.transaction_code,
        provider: row.provider,
        method: row.transaction_method,
        amount: row.transaction_amount,
        currency: row.transaction_currency,
        status: row.transaction_status,
        paidAt: row.paid_at,
        metadata: row.transaction_metadata,
        createdAt: row.transaction_created_at
      })
    };
  }
}
function uniquePositiveIds(ids = []) {
  return [...new Set(ids
    .map((id) => Number(id))
    .filter((id) => Number.isInteger(id) && id > 0))];
}

function normalizeInventoryUpdates(updates = [], idField = "id") {
  const totals = new Map();
  for (const update of Array.isArray(updates) ? updates : []) {
    const id = Number(update?.[idField]);
    const quantity = Number(update?.quantity);
    if (!Number.isInteger(id) || id < 1 || !Number.isInteger(quantity) || quantity < 1) continue;
    totals.set(id, Number(totals.get(id) || 0) + quantity);
  }
  return [...totals].map(([id, quantity]) => ({ id, quantity })).sort((left, right) => left.id - right.id);
}

function snapshotCost(costEntry, variantId) {
  if (!costEntry) return null;
  const variantCost = Number(variantId) > 0 ? costEntry.variants.get(Number(variantId)) : null;
  return variantCost ?? costEntry.product;
}
