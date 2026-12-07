import { BaseRepository } from "./base.repository.js";
import { Order, OrderDetail, OrderHistory } from "../models/order.model.js";
import { PaymentTransaction } from "../models/payment.model.js";
import { logger } from "../utils/logger.util.js";
import { normalizeSqlParams, sanitizePagination } from "../utils/sql-query.util.js";
import { AppError } from "../utils/app-error.util.js";
import { resolveLegacyVariantReferences } from "../utils/order-inventory-reference.util.js";
import { selectOptionalColumn } from "../utils/schema-capability.util.js";

const SORT_COLUMNS = Object.freeze({
  createdAt: "created_at",
  updatedAt: "updated_at",
  orderCode: "order_code",
  customerName: "customer_name",
  grandTotal: "grand_total",
  status: "status",
  paymentStatus: "payment_status"
});

const ORDER_COLUMNS = `
  id, order_code, customer_id, customer_name, customer_email, customer_phone,
  shipping_address, status, payment_status, payment_method, subtotal,
  discount_total, shipping_fee, tax_total, grand_total, paid_amount, store_credit_applied_amount,
  order_kind, parent_order_id, parent_order_code, exchange_return_request_id, note,
  created_at, updated_at
`;

export class AdminOrderRepository extends BaseRepository {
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
    const sortColumn = SORT_COLUMNS[options.sortBy] || SORT_COLUMNS.createdAt;
    const sortDirection = options.sortDirection === "asc" ? "ASC" : "DESC";
    const pagination = sanitizePagination(options.limit, options.offset);
    const orderColumns = await this.getOrderColumns();
    const [rows] = await this.execute(
      `SELECT ${orderColumns}
      FROM orders
      ${whereSql}
      ORDER BY ${sortColumn} ${sortDirection}
      LIMIT ${pagination.limit} OFFSET ${pagination.offset}`,
      params
    );

    this.log("findAll", startedAt);
    return rows.map((row) => new Order(row));
  }

  async countAll(options) {
    const { whereSql, params } = this.buildWhereClause(options);
    const [rows] = await this.execute(`SELECT COUNT(*) AS total FROM orders ${whereSql}`, params);
    return Number(rows[0]?.total || 0);
  }

  async findById(id, connection = null, lockForUpdate = false) {
    const orderColumns = await this.getOrderColumns(connection);
    const [rows] = await this.execute(
      `SELECT ${orderColumns}
      FROM orders
      WHERE id = ? AND deleted_at IS NULL
      LIMIT 1${lockForUpdate ? " FOR UPDATE" : ""}`,
      [id],
      connection
    );
    return rows[0] ? new Order(rows[0]) : null;
  }

  async findItemsByOrderId(orderId, connection = null) {
    const [rows] = await this.execute(
      `SELECT id, order_id, product_id, product_name, product_sku, product_image_url,
        variant_id, size, color, quantity, unit_price, discount_amount, total_price
      FROM order_details
      WHERE order_id = ?
      ORDER BY id ASC`,
      [orderId],
      connection
    );
    return rows.map((row) => new OrderDetail(row));
  }

  async findPaymentByOrderId(orderId, connection = null) {
    const [rows] = await this.execute(
      `SELECT transactions.id, transactions.order_id, o.order_code, transactions.payment_method_id,
        transactions.transaction_code, transactions.provider, transactions.method, transactions.amount,
        transactions.currency, transactions.status, transactions.paid_at, transactions.metadata,
        transactions.created_at, transactions.updated_at
      FROM (
        SELECT id, order_id, payment_method_id, transaction_code, provider, method, amount, currency,
          status, paid_at, metadata, created_at, updated_at
        FROM payment_transactions WHERE order_id = ?
        UNION ALL
        SELECT id, order_id, NULL AS payment_method_id, transaction_code, provider, method, amount,
          'VND' AS currency, status, paid_at, metadata, created_at, NULL AS updated_at
        FROM order_transactions WHERE order_id = ?
      ) transactions
      INNER JOIN orders o ON o.id = transactions.order_id AND o.deleted_at IS NULL
      ORDER BY transactions.created_at DESC, transactions.id DESC`,
      [orderId, orderId],
      connection
    );
    return rows.map((row) => new PaymentTransaction(row));
  }

  async findHistoriesByOrderId(orderId, connection = null) {
    const [rows] = await this.execute(
      `SELECT id, order_id, status, note, changed_by, created_at
      FROM order_histories
      WHERE order_id = ?
      ORDER BY created_at ASC, id ASC`,
      [orderId],
      connection
    );
    return rows.map((row) => new OrderHistory(row));
  }

  async updateStatus(id, status, connection = null) {
    const startedAt = Date.now();
    const [result] = await this.execute(
      `UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND deleted_at IS NULL`,
      [status, id],
      connection
    );
    this.log("updateStatus", startedAt);
    return result.affectedRows > 0;
  }

  async updateCancelled(id, connection = null) {
    const [result] = await this.execute(
      `UPDATE orders SET status = 'cancelled', payment_status = 'failed', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND deleted_at IS NULL`,
      [id],
      connection
    );
    return result.affectedRows > 0;
  }

  async cancelOpenPaymentTransactions(orderId, connection = null) {
    try {
      await this.execute(
        `UPDATE payment_transactions SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
        WHERE order_id = ? AND status IN ('pending', 'processing')`,
        [orderId],
        connection
      );
    } catch (error) {
      if (error?.code !== "ER_BAD_FIELD_ERROR") throw error;
      await this.execute(
        `UPDATE payment_transactions SET status = 'cancelled'
        WHERE order_id = ? AND status IN ('pending', 'processing')`,
        [orderId],
        connection
      );
    }
  }

  async createOrderHistory(payload, connection = null) {
    const startedAt = Date.now();
    await this.execute(
      `INSERT INTO order_histories (order_id, status, note, changed_by)
      VALUES (?, ?, ?, ?)`,
      [payload.orderId, payload.status, payload.note, payload.changedBy],
      connection
    );
    this.log("createOrderHistory", startedAt);
  }

  async restoreInventory(items, connection) {
    const productIds = [...new Set(items.map((item) => Number(item.productId || item.product_id)).filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
    if (productIds.length) await connection.execute(`SELECT id FROM products WHERE id IN (${productIds.map(() => "?").join(",")}) ORDER BY id FOR UPDATE`, productIds);
    await resolveLegacyVariantReferences(items, (sql, params) => connection.execute(sql, params));
    const variantIds = [...new Set(items.map((item) => Number(item.variantId || item.variant_id)).filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
    if (variantIds.length) await connection.execute(`SELECT id FROM product_variants WHERE id IN (${variantIds.map(() => "?").join(",")}) ORDER BY id FOR UPDATE`, variantIds);
    for (const item of items) {
      const quantity = Number(item.quantity || 0);
      if (!item.productId || !Number.isInteger(quantity) || quantity <= 0) {
        throw new AppError("Order item data is incomplete; inventory could not be restored safely.", 409, "ORDER_INVENTORY_DATA_INVALID");
      }
      if (item.variantId) {
        const [variantResult] = await connection.execute(
          `UPDATE product_variants
          SET stock = stock + ?,
            sold = GREATEST(sold - ?, 0),
            status = CASE WHEN status = 'out_of_stock' THEN 'active' ELSE status END,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
          [quantity, quantity, item.variantId]
        );
        if (Number(variantResult.affectedRows) !== 1) {
          throw new AppError("Order variant was not found; inventory could not be restored.", 409, "ORDER_VARIANT_NOT_FOUND");
        }
      }
      const [productResult] = await connection.execute(
        `UPDATE products
        SET stock = stock + ?,
          sold = GREATEST(sold - ?, 0),
          status = CASE WHEN status = 'out_of_stock' THEN 'active' ELSE status END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
        [quantity, quantity, item.productId]
      );
      if (Number(productResult.affectedRows) !== 1) {
        throw new AppError("Order product was not found; inventory could not be restored.", 409, "ORDER_PRODUCT_NOT_FOUND");
      }
    }
    logger.sql("Cancelled order inventory restore queries executed.", {
      repository: "AdminOrderRepository",
      operation: "restoreInventory",
      itemCount: items.length
    });
  }

  buildWhereClause(options) {
    const conditions = ["deleted_at IS NULL"];
    const params = [];
    if (options.search) {
      conditions.push("(order_code LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)");
      const keyword = `%${options.search}%`;
      params.push(keyword, keyword, keyword);
    }
    [["status", "status"], ["paymentStatus", "payment_status"], ["paymentMethod", "payment_method"]].forEach(([key, column]) => {
      if (options[key]) {
        conditions.push(`${column} = ?`);
        params.push(options[key]);
      }
    });
    if (options.dateFrom) {
      conditions.push("created_at >= ?");
      params.push(options.dateFrom);
    }
    if (options.dateTo) {
      conditions.push("created_at <= ?");
      params.push(options.dateTo);
    }
    return { whereSql: `WHERE ${conditions.join(" AND ")}`, params };
  }

  execute(sql, params = [], connection = null) {
    const safeParams = normalizeSqlParams(params);
    return connection ? connection.execute(sql, safeParams) : this.client.getPool().execute(sql, safeParams);
  }

  log(operation, startedAt) {
    logger.sql("Admin order query executed.", {
      repository: "AdminOrderRepository",
      operation,
      durationMs: Date.now() - startedAt
    });
  }
}
