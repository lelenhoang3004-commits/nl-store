/**
 * Order repository.
 * It owns MySQL access for orders, order details, status history, and payment transactions.
 */
import { BaseRepository } from "./base.repository.js";
import { Order, OrderDetail, OrderHistory, OrderTransaction } from "../models/order.model.js";
import { logger } from "../utils/logger.util.js";
import { normalizeSqlParams, sanitizePagination } from "../utils/sql-query.util.js";
import { AppError } from "../utils/app-error.util.js";
import { resolveLegacyVariantReferences } from "../utils/order-inventory-reference.util.js";
import { selectOptionalColumn } from "../utils/schema-capability.util.js";

const SORT_COLUMNS = Object.freeze({
  orderCode: "order_code",
  status: "status",
  paymentStatus: "payment_status",
  grandTotal: "grand_total",
  paidAmount: "paid_amount",
  createdAt: "created_at",
  updatedAt: "updated_at"
});

const ORDER_COLUMNS = `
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
  store_credit_applied_amount,
  order_kind,
  parent_order_id,
  parent_order_code,
  exchange_return_request_id,
  note,
  created_at,
  updated_at
`;

const ORDER_STATUS_CANCELLED = "cancelled";

export class OrderRepository extends BaseRepository {
  async getOrderColumns(connection = null) {
    const storeCreditColumn = await selectOptionalColumn(
      (sql, params) => this.execute(sql, params, connection),
      { tableName: "orders", columnName: "store_credit_applied_amount" }
    );
    const [orderKindColumn, parentOrderColumn, parentOrderCodeColumn, exchangeRequestColumn] = await Promise.all([
      selectOptionalColumn((sql, params) => this.execute(sql, params, connection), { tableName: "orders", columnName: "order_kind" }),
      selectOptionalColumn((sql, params) => this.execute(sql, params, connection), { tableName: "orders", columnName: "parent_order_id" }),
      selectOptionalColumn((sql, params) => this.execute(sql, params, connection), { tableName: "orders", columnName: "parent_order_id" }),
      selectOptionalColumn((sql, params) => this.execute(sql, params, connection), { tableName: "orders", columnName: "exchange_return_request_id" })
    ]);
    const parentOrderCodeExpression = parentOrderCodeColumn.startsWith("0 AS")
      ? "NULL AS parent_order_code"
      : "(SELECT parent.order_code FROM orders parent WHERE parent.id = orders.parent_order_id) AS parent_order_code";
    return ORDER_COLUMNS.replace("store_credit_applied_amount", storeCreditColumn)
      .replace("order_kind", orderKindColumn).replace("parent_order_id", parentOrderColumn)
      .replace("parent_order_code", parentOrderCodeExpression)
      .replace("exchange_return_request_id", exchangeRequestColumn);
  }

  async findAll(options) {
    const startedAt = Date.now();
    const { whereSql, params } = this.buildWhereClause(options);
    const sortColumn = SORT_COLUMNS[options.sort.field] || SORT_COLUMNS.createdAt;
    const sortDirection = options.sort.direction === "asc" ? "ASC" : "DESC";
    const pagination = sanitizePagination(options.pagination.limit, options.pagination.offset);
    const orderColumns = await this.getOrderColumns();
    const [rows] = await this.execute(
      `SELECT ${orderColumns}
      FROM orders
      ${whereSql}
      ORDER BY ${sortColumn} ${sortDirection}
      LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      params
    );

    logger.sql("Order list query executed.", {
      repository: "OrderRepository",
      operation: "findAll",
      durationMs: Date.now() - startedAt
    });

    return rows.map((row) => new Order(row));
  }

  async countAll(options) {
    const startedAt = Date.now();
    const { whereSql, params } = this.buildWhereClause(options);
    const [rows] = await this.execute(
      `SELECT COUNT(*) AS total
      FROM orders
      ${whereSql}`,
      params
    );

    logger.sql("Order count query executed.", {
      repository: "OrderRepository",
      operation: "countAll",
      durationMs: Date.now() - startedAt
    });

    return Number(rows[0]?.total || 0);
  }

  async findByIdForUpdate(id, connection) {
    const orderColumns = await this.getOrderColumns(connection);
    const [rows] = await this.execute(
      `SELECT ${orderColumns}
      FROM orders
      WHERE id = ? AND deleted_at IS NULL
      LIMIT 1
      FOR UPDATE`,
      [id],
      connection
    );

    return rows[0] ? new Order(rows[0]) : null;
  }

  async findById(id) {
    const startedAt = Date.now();
    const orderColumns = await this.getOrderColumns();
    const [rows] = await this.execute(
      `SELECT ${orderColumns}
      FROM orders
      WHERE id = ? AND deleted_at IS NULL
      LIMIT 1`,
      [id]
    );

    logger.sql("Order lookup by id executed.", {
      repository: "OrderRepository",
      operation: "findById",
      durationMs: Date.now() - startedAt
    });

    if (!rows[0]) {
      return null;
    }

    const [items, history, transactions] = await Promise.all([
      this.findDetailsByOrderId(id),
      this.findHistoryByOrderId(id),
      this.findTransactionsByOrderId(id)
    ]);

    return new Order({
      ...rows[0],
      items: items.map((item) => item.toJSON()),
      history: history.map((item) => item.toJSON()),
      transactions: transactions.map((item) => item.toJSON())
    });
  }

  async create(payload, connection = null) {
    const startedAt = Date.now();
    const [result] = await this.execute(
      `INSERT INTO orders
        (order_code, customer_id, customer_name, customer_email, customer_phone, shipping_address, status, payment_status, payment_method, subtotal, discount_total, shipping_fee, tax_total, grand_total, paid_amount, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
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
        payload.note
      ],
      connection
    );

    logger.sql("Order create query executed.", {
      repository: "OrderRepository",
      operation: "create",
      durationMs: Date.now() - startedAt
    });

    return result.insertId;
  }

  async createDetails(orderId, items, connection = null) {
    const startedAt = Date.now();

    const productIds = [...new Set(items.map((item) => Number(item.productId)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    const costsByProduct = new Map();
    if (productIds.length) {
      const [costRows] = await this.execute(
        `SELECT p.id AS product_id, p.cost_price AS product_cost, pv.id AS variant_id, pv.cost_price AS variant_cost
         FROM products p LEFT JOIN product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL
         WHERE p.id IN (${productIds.map(() => "?").join(",")})`, productIds, connection
      );
      for (const row of costRows) {
        const id = Number(row.product_id);
        if (!costsByProduct.has(id)) costsByProduct.set(id, { product: row.product_cost == null ? null : Number(row.product_cost), variants: new Map() });
        if (row.variant_id) costsByProduct.get(id).variants.set(Number(row.variant_id), row.variant_cost == null ? null : Number(row.variant_cost));
      }
    }

    for (const item of items) {
      await this.execute(
        `INSERT INTO order_details
            (order_id, product_id, product_name, product_sku, product_image_url, variant_id, size, color, quantity, unit_price, unit_cost_snapshot, discount_amount, total_price)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          item.productId,
          item.productName,
          item.productSku,
          item.productImageUrl,
          item.variantId || null,
          item.size || null,
          item.color || null,
          item.quantity,
          item.unitPrice,
          snapshotOrderCost(costsByProduct.get(Number(item.productId)), item.variantId),
          item.discountAmount,
          item.totalPrice
        ],
        connection
      );
    }

    logger.sql("Order details create queries executed.", {
      repository: "OrderRepository",
      operation: "createDetails",
      totalItems: items.length,
      durationMs: Date.now() - startedAt
    });
  }

  async addHistory(orderId, payload, connection = null) {
    const startedAt = Date.now();
    await this.execute(
      `INSERT INTO order_histories
        (order_id, status, note, changed_by)
      VALUES (?, ?, ?, ?)`,
      [orderId, payload.status, payload.note, payload.changedBy],
      connection
    );

    logger.sql("Order history create query executed.", {
      repository: "OrderRepository",
      operation: "addHistory",
      durationMs: Date.now() - startedAt
    });
  }

  async updateStatus(orderId, payload, connection = null) {
    const startedAt = Date.now();
    await this.execute(
      `UPDATE orders
      SET status = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND deleted_at IS NULL`,
      [payload.status, orderId],
      connection
    );

    logger.sql("Order status update query executed.", {
      repository: "OrderRepository",
      operation: "updateStatus",
      durationMs: Date.now() - startedAt
    });
  }


  async cancelOrder(orderId, { paymentStatus = "failed", forcePaymentStatus = false } = {}, connection = null) {
    const startedAt = Date.now();
    const [result] = await this.execute(
      `UPDATE orders
      SET status = ?,
        payment_status = CASE WHEN ? = 1 THEN ? WHEN payment_status IN ('paid', 'refunded') THEN payment_status ELSE ? END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND deleted_at IS NULL AND status <> 'cancelled'`,
      [ORDER_STATUS_CANCELLED, forcePaymentStatus ? 1 : 0, paymentStatus, paymentStatus, orderId],
      connection
    );

    logger.sql("Order cancellation update query executed.", {
      repository: "OrderRepository",
      operation: "cancelOrder",
      durationMs: Date.now() - startedAt
    });

    return result.affectedRows > 0;
  }

  async cancelOpenPaymentTransactions(orderId, connection = null) {
    try {
      await this.execute(
        `UPDATE payment_transactions
        SET status = 'cancelled',
          updated_at = CURRENT_TIMESTAMP
        WHERE order_id = ? AND status IN ('pending', 'processing')`,
        [orderId],
        connection
      );
    } catch (error) {
      if (error?.code !== "ER_BAD_FIELD_ERROR") throw error;
      logger.warn("Payment transaction updated_at column is unavailable; cancelling without timestamp update.", {
        repository: "OrderRepository",
        operation: "cancelOpenPaymentTransactions",
        orderId,
        sqlMessage: error.sqlMessage || error.message
      });
      await this.execute(
        `UPDATE payment_transactions
        SET status = 'cancelled'
        WHERE order_id = ? AND status IN ('pending', 'processing')`,
        [orderId],
        connection
      );
    }
  }

  async restoreInventory(items, connection = null) {
    const productIds = [...new Set(items.map((item) => Number(item.productId || item.product_id)).filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
    if (connection && productIds.length) await this.execute(`SELECT id FROM products WHERE id IN (${productIds.map(() => "?").join(",")}) ORDER BY id FOR UPDATE`, productIds, connection);
    await resolveLegacyVariantReferences(items, (sql, params) => this.execute(sql, params, connection));
    const variantIds = [...new Set(items.map((item) => Number(item.variantId || item.variant_id)).filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
    if (connection && variantIds.length) await this.execute(`SELECT id FROM product_variants WHERE id IN (${variantIds.map(() => "?").join(",")}) ORDER BY id FOR UPDATE`, variantIds, connection);
    for (const item of items) {
      const quantity = Number(item.quantity || 0);
      if (!Number.isInteger(quantity) || quantity <= 0 || !item.productId) {
        throw new AppError("Order item data is incomplete; inventory could not be restored safely.", 409, "ORDER_INVENTORY_DATA_INVALID");
      }

      if (item.variantId) {
        const [result] = await this.execute(
          `UPDATE product_variants
          SET stock = stock + ?,
            sold = GREATEST(sold - ?, 0),
            status = CASE WHEN status = 'out_of_stock' THEN 'active' ELSE status END,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
          [quantity, quantity, item.variantId],
          connection
        );
        if (Number(result.affectedRows) !== 1) {
          throw new AppError("Order variant was not found; inventory could not be restored.", 409, "ORDER_VARIANT_NOT_FOUND");
        }
      }

      const [result] = await this.execute(
        `UPDATE products
        SET stock = stock + ?,
          sold = GREATEST(sold - ?, 0),
          status = CASE WHEN status = 'out_of_stock' THEN 'active' ELSE status END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
        [quantity, quantity, item.productId],
        connection
      );
      if (Number(result.affectedRows) !== 1) {
        throw new AppError("Order product was not found; inventory could not be restored.", 409, "ORDER_PRODUCT_NOT_FOUND");
      }
    }
  }
  async createTransaction(orderId, payload, connection = null) {
    const startedAt = Date.now();
    const [result] = await this.execute(
      `INSERT INTO order_transactions
        (order_id, transaction_code, provider, method, amount, status, paid_at, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        payload.transactionCode,
        payload.provider,
        payload.method,
        payload.amount,
        payload.status,
        payload.paidAt,
        JSON.stringify(payload.metadata || null)
      ],
      connection
    );

    logger.sql("Order transaction create query executed.", {
      repository: "OrderRepository",
      operation: "createTransaction",
      durationMs: Date.now() - startedAt
    });

    return result.insertId;
  }

  async updatePaymentSummary(orderId, payload, connection = null) {
    const startedAt = Date.now();
    await this.execute(
      `UPDATE orders
      SET payment_status = ?,
        payment_method = ?,
        paid_amount = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND deleted_at IS NULL`,
      [payload.paymentStatus, payload.paymentMethod, payload.paidAmount, orderId],
      connection
    );

    logger.sql("Order payment summary update query executed.", {
      repository: "OrderRepository",
      operation: "updatePaymentSummary",
      durationMs: Date.now() - startedAt
    });
  }

  async softDelete(orderId) {
    const startedAt = Date.now();
    const [result] = await this.execute(
      `UPDATE orders
      SET deleted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND deleted_at IS NULL`,
      [orderId]
    );

    logger.sql("Order soft delete query executed.", {
      repository: "OrderRepository",
      operation: "softDelete",
      durationMs: Date.now() - startedAt
    });

    return result.affectedRows > 0;
  }

  async findDetailsByOrderId(orderId, connection = null, { requireVariantColumns = false } = {}) {
    const baseSelect = `
        id,
        order_id,
        product_id,
        product_name,
        product_sku,
        product_image_url,
        quantity,
        unit_price,
        discount_amount,
        total_price`;
    const variantSelect = `,
        variant_id,
        size,
        color`;

    try {
      const [rows] = await this.execute(
        `SELECT${baseSelect}${variantSelect}
        FROM order_details
        WHERE order_id = ?
        ORDER BY id ASC`,
        [orderId],
        connection
      );

      return rows.map((row) => new OrderDetail(row));
    } catch (error) {
      if (error?.code !== "ER_BAD_FIELD_ERROR") throw error;
      if (requireVariantColumns) {
        throw new AppError("Order variant data is unavailable; cancellation was stopped to protect inventory.", 409, "ORDER_VARIANT_DATA_UNAVAILABLE");
      }
      logger.warn("Order detail variant columns are unavailable; falling back to base order detail columns.", {
        repository: "OrderRepository",
        operation: "findDetailsByOrderId",
        orderId,
        sqlMessage: error.sqlMessage || error.message
      });
      const [rows] = await this.execute(
        `SELECT${baseSelect}
        FROM order_details
        WHERE order_id = ?
        ORDER BY id ASC`,
        [orderId],
        connection
      );

      return rows.map((row) => new OrderDetail(row));
    }
  }

  async findHistoryByOrderId(orderId, connection = null) {
    const [rows] = await this.execute(
      `SELECT id, order_id, status, note, changed_by, created_at
      FROM order_histories
      WHERE order_id = ?
      ORDER BY created_at ASC`,
      [orderId],
      connection
    );

    return rows.map((row) => new OrderHistory(row));
  }

  async findTransactionsByOrderId(orderId, connection = null) {
    const [rows] = await this.execute(
      `SELECT id, order_id, transaction_code, provider, method, amount, status, paid_at, metadata, created_at
      FROM (
        SELECT id, order_id, transaction_code, provider, method, amount, status, paid_at, metadata, created_at
        FROM payment_transactions
        WHERE order_id = ?
        UNION ALL
        SELECT id, order_id, transaction_code, provider, method, amount, status, paid_at, metadata, created_at
        FROM order_transactions
        WHERE order_id = ?
      ) AS transactions
      ORDER BY created_at DESC`,
      [orderId, orderId],
      connection
    );

    return rows.map((row) => new OrderTransaction(row));
  }

  buildWhereClause(options) {
    const conditions = ["deleted_at IS NULL"];
    const params = [];

    if (options.search.enabled) {
      conditions.push("(order_code LIKE ? OR customer_name LIKE ? OR customer_email LIKE ? OR customer_phone LIKE ?)");
      params.push(
        `%${options.search.keyword}%`,
        `%${options.search.keyword}%`,
        `%${options.search.keyword}%`,
        `%${options.search.keyword}%`
      );
    }

    ["status", "paymentStatus", "paymentMethod", "customerId"].forEach((field) => {
      if (options.filter[field]) {
        const column = field === "paymentStatus"
          ? "payment_status"
          : field === "paymentMethod"
            ? "payment_method"
            : field === "customerId"
              ? "customer_id"
              : field;
        conditions.push(`${column} = ?`);
        params.push(options.filter[field]);
      }
    });

    if (options.filter.dateFrom) {
      conditions.push("created_at >= ?");
      params.push(options.filter.dateFrom);
    }

    if (options.filter.dateTo) {
      conditions.push("created_at <= ?");
      params.push(options.filter.dateTo);
    }

    return {
      whereSql: `WHERE ${conditions.join(" AND ")}`,
      params
    };
  }

  execute(sql, params = [], connection = null) {
    const safeParams = normalizeSqlParams(params);
    return connection
      ? connection.execute(sql, safeParams)
      : this.client.getPool().execute(sql, safeParams);
  }
}

function snapshotOrderCost(costEntry, variantId) {
  if (!costEntry) return null;
  const variantCost = Number(variantId) > 0 ? costEntry.variants.get(Number(variantId)) : null;
  return variantCost ?? costEntry.product;
}
