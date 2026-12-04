import { BaseRepository } from "./base.repository.js";
import { AppError } from "../utils/app-error.util.js";

const LEAF_ITEMS = `
  SELECT p.id AS product_id, NULL AS variant_id, p.name AS product_name, p.sku,
    NULL AS size, NULL AS color, p.stock, p.sold, p.status, p.category_id,
    c.name AS category_name, p.thumbnail_url AS image_url, p.updated_at
  FROM products p LEFT JOIN categories c ON c.id = p.category_id
  WHERE p.deleted_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL
  )
  UNION ALL
  SELECT p.id AS product_id, pv.id AS variant_id, p.name AS product_name, pv.sku,
    pv.size, pv.color, pv.stock, pv.sold, pv.status, p.category_id,
    c.name AS category_name, COALESCE(pv.image_url, p.thumbnail_url) AS image_url, pv.updated_at
  FROM product_variants pv JOIN products p ON p.id = pv.product_id
  LEFT JOIN categories c ON c.id = p.category_id
  WHERE p.deleted_at IS NULL AND pv.deleted_at IS NULL`;

export class InventoryRepository extends BaseRepository {
  async getSummary(lowStockThreshold = 5, connection = null) {
    const executor = connection || this.client.getPool();
    const [products] = await executor.execute(
      `SELECT COUNT(*) AS total_products, COALESCE(SUM(stock), 0) AS total_stock
       FROM products WHERE deleted_at IS NULL`
    );
    const [items] = await executor.execute(
      `SELECT COUNT(*) AS tracked_items,
        COALESCE(SUM(CASE WHEN stock > 0 AND stock <= ? THEN 1 ELSE 0 END), 0) AS low_stock,
        COALESCE(SUM(CASE WHEN stock <= 0 THEN 1 ELSE 0 END), 0) AS out_of_stock
       FROM (${LEAF_ITEMS}) AS inventory_items`, [lowStockThreshold]
    );
    return {
      totalProducts: Number(products[0]?.total_products || 0),
      totalStock: Number(products[0]?.total_stock || 0),
      trackedItems: Number(items[0]?.tracked_items || 0),
      lowStock: Number(items[0]?.low_stock || 0),
      outOfStock: Number(items[0]?.out_of_stock || 0),
      lowStockThreshold
    };
  }

  async listItems({ page = 1, limit = 20, search = "", status = "all", categoryId = null, lowStockThreshold = 5, exportAll = false } = {}) {
    const where = [];
    const params = [];
    if (search) {
      where.push("(product_name LIKE ? OR sku LIKE ? OR color LIKE ? OR size LIKE ?)");
      const term = `%${search}%`;
      params.push(term, term, term, term);
    }
    if (categoryId) { where.push("category_id = ?"); params.push(categoryId); }
    if (status === "low") { where.push("stock > 0 AND stock <= ?"); params.push(lowStockThreshold); }
    if (status === "out") where.push("stock <= 0");
    if (status === "available") where.push("stock > ?");
    if (status === "available") params.push(lowStockThreshold);
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const [countRows] = await this.client.getPool().execute(`SELECT COUNT(*) AS total FROM (${LEAF_ITEMS}) AS inventory_items ${whereSql}`, params);
    const totalItems = Number(countRows[0]?.total || 0);
    const safeLimit = exportAll ? 20000 : Math.min(Math.max(Number(limit) || 20, 1), 100);
    const offset = exportAll ? 0 : (Math.max(Number(page) || 1, 1) - 1) * safeLimit;
    const [rows] = await this.client.getPool().execute(
      `SELECT * FROM (${LEAF_ITEMS}) AS inventory_items ${whereSql}
       ORDER BY CASE WHEN stock <= 0 THEN 0 WHEN stock <= ? THEN 1 ELSE 2 END, product_name ASC, sku ASC
       LIMIT ${safeLimit} OFFSET ${offset}`,
      [...params, lowStockThreshold]
    );
    return { items: rows.map(mapItem), totalItems, page: exportAll ? 1 : Math.max(Number(page) || 1, 1), limit: safeLimit };
  }

  async listMovements({ page = 1, limit = 20, search = "", type = "all", dateFrom = null, dateTo = null, exportAll = false } = {}) {
    const where = [];
    const params = [];
    if (search) {
      where.push("(m.product_name_snapshot LIKE ? OR m.sku_snapshot LIKE ? OR m.reason LIKE ? OR o.order_code LIKE ?)");
      const term = `%${search}%`;
      params.push(term, term, term, term);
    }
    if (["inbound", "outbound", "stocktake", "sale", "cancellation", "return", "exchange", "opening"].includes(type)) {
      where.push("m.movement_type = ?"); params.push(type);
    }
    if (dateFrom) { where.push("m.created_at >= ?"); params.push(`${dateFrom} 00:00:00`); }
    if (dateTo) { where.push("m.created_at < DATE_ADD(?, INTERVAL 1 DAY)"); params.push(dateTo); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const joins = `FROM inventory_movements m LEFT JOIN users u ON u.id = m.actor_id LEFT JOIN orders o ON o.id = m.order_id`;
    const [countRows] = await this.client.getPool().execute(`SELECT COUNT(*) AS total ${joins} ${whereSql}`, params);
    const totalItems = Number(countRows[0]?.total || 0);
    const safeLimit = exportAll ? 20000 : Math.min(Math.max(Number(limit) || 20, 1), 100);
    const offset = exportAll ? 0 : (Math.max(Number(page) || 1, 1) - 1) * safeLimit;
    const [rows] = await this.client.getPool().execute(
      `SELECT m.id, m.product_id, m.variant_id, m.product_name_snapshot AS product_name,
        m.sku_snapshot AS sku, m.size_snapshot AS size, m.color_snapshot AS color,
        m.movement_type, m.quantity_delta, m.stock_before, m.stock_after, m.reason,
        m.order_id, o.order_code, m.actor_id, COALESCE(u.full_name, u.email, 'Hệ thống') AS actor_name,
        m.created_at
       ${joins} ${whereSql} ORDER BY m.created_at DESC, m.id DESC LIMIT ${safeLimit} OFFSET ${offset}`,
      params
    );
    return { items: rows.map((row) => ({ ...row, id: Number(row.id), productId: row.product_id ? Number(row.product_id) : null, variantId: row.variant_id ? Number(row.variant_id) : null, quantityDelta: Number(row.quantity_delta), stockBefore: Number(row.stock_before), stockAfter: Number(row.stock_after), orderId: row.order_id ? Number(row.order_id) : null, actorId: row.actor_id ? Number(row.actor_id) : null, createdAt: row.created_at })), totalItems, page: exportAll ? 1 : Math.max(Number(page) || 1, 1), limit: safeLimit };
  }

  async getMovementChart(days = 14) {
    const [rows] = await this.client.getPool().execute(
      `SELECT DATE(created_at) AS movement_date,
        COALESCE(SUM(CASE WHEN quantity_delta > 0 THEN quantity_delta ELSE 0 END), 0) AS inbound,
        COALESCE(SUM(CASE WHEN quantity_delta < 0 THEN ABS(quantity_delta) ELSE 0 END), 0) AS outbound
       FROM inventory_movements
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       GROUP BY DATE(created_at) ORDER BY movement_date ASC`, [days]
    );
    return rows.map((row) => ({ date: row.movement_date, inbound: Number(row.inbound || 0), outbound: Number(row.outbound || 0) }));
  }

  async findExistingReference(referenceKey, connection) {
    const [rows] = await connection.execute("SELECT id, movement_type, stock_before, stock_after FROM inventory_movements WHERE reference_key = ? LIMIT 1 FOR UPDATE", [referenceKey]);
    return rows[0] || null;
  }

  async findExistingReferenceOutsideTransaction(referenceKey) {
    const [rows] = await this.client.getPool().execute("SELECT id, movement_type, stock_before, stock_after FROM inventory_movements WHERE reference_key = ? LIMIT 1", [referenceKey]);
    return rows[0] || null;
  }

  async lockProduct(productId, connection) {
    const [rows] = await connection.execute(
      `SELECT p.id, p.name, p.sku, p.stock, p.sold, p.status, p.thumbnail_url,
        (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL) AS variant_count
       FROM products p WHERE p.id = ? AND p.deleted_at IS NULL FOR UPDATE`, [productId]
    );
    return rows[0] || null;
  }

  async lockVariant(productId, variantId, connection) {
    const [rows] = await connection.execute(
      `SELECT id, product_id, sku, size, color, stock, sold, status, image_url
       FROM product_variants WHERE id = ? AND product_id = ? AND deleted_at IS NULL FOR UPDATE`, [variantId, productId]
    );
    return rows[0] || null;
  }

  async updateStock({ productId, variantId = null, stock }, connection) {
    if (variantId) {
      const [result] = await connection.execute(
        `UPDATE product_variants SET stock = ?,
          status = CASE WHEN ? <= 0 THEN 'out_of_stock' WHEN status = 'out_of_stock' THEN 'active' ELSE status END,
          updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL`, [stock, stock, variantId]
      );
      if (Number(result.affectedRows || 0) !== 1) return false;
      await connection.execute(
        `UPDATE products p SET p.stock = (SELECT COALESCE(SUM(pv.stock), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL),
          p.sold = (SELECT COALESCE(SUM(pv.sold), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL),
          p.status = CASE WHEN (SELECT COALESCE(SUM(pv.stock), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL) <= 0 THEN 'out_of_stock' WHEN p.status = 'out_of_stock' THEN 'active' ELSE p.status END,
          p.updated_at = CURRENT_TIMESTAMP WHERE p.id = ? AND p.deleted_at IS NULL`, [productId]
      );
      return true;
    }
    const [result] = await connection.execute(
      `UPDATE products SET stock = ?,
        status = CASE WHEN ? <= 0 THEN 'out_of_stock' WHEN status = 'out_of_stock' THEN 'active' ELSE status END,
        updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL`, [stock, stock, productId]
    );
    return Number(result.affectedRows || 0) === 1;
  }

  async insertMovement(movement, connection) {
    const [result] = await connection.execute(
      `INSERT INTO inventory_movements
        (product_id, variant_id, sku_snapshot, product_name_snapshot, size_snapshot, color_snapshot,
         movement_type, quantity_delta, stock_before, stock_after, reason, actor_id, order_id,
         order_detail_id, reference_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [movement.productId || null, movement.variantId || null, movement.sku || null, movement.productName || null,
        movement.size || null, movement.color || null, movement.type, movement.delta, movement.stockBefore,
        movement.stockAfter, movement.reason || null, movement.actorId || null, movement.orderId || null,
        movement.orderDetailId || null, movement.referenceKey || null]
    );
    return Number(result.insertId || 0);
  }

  async recordCancellationMovements(items, actorId, connection) {
    const groups = new Map();
    for (const item of items) {
      const productId = Number(item.productId || item.product_id);
      const variantId = item.variantId || item.variant_id ? Number(item.variantId || item.variant_id) : null;
      const quantity = Number(item.quantity || 0);
      const orderId = Number(item.orderId || item.order_id);
      const detailId = Number(item.id || item.orderDetailId || item.order_detail_id);
      if (!Number.isInteger(productId) || !Number.isInteger(quantity) || quantity <= 0 || !Number.isInteger(orderId) || !Number.isInteger(detailId)) continue;
      const key = `${productId}:${variantId || 0}`;
      if (!groups.has(key)) groups.set(key, { productId, variantId, items: [], total: 0 });
      const group = groups.get(key);
      group.items.push({ ...item, productId, variantId, quantity, orderId, detailId });
      group.total += quantity;
    }

    for (const group of groups.values()) {
      const { productId, variantId, items: groupedItems, total } = group;
      const [rows] = variantId
        ? await connection.execute("SELECT stock, sku, size, color FROM product_variants WHERE id = ? AND product_id = ?", [variantId, productId])
        : await connection.execute("SELECT stock, sku, NULL AS size, NULL AS color FROM products WHERE id = ?", [productId]);
      const current = rows[0];
      if (!current) continue;
      let before = Number(current.stock || 0) - total;
      if (before < 0) throw new AppError("Restored inventory does not match cancellation history.", 409, "INVENTORY_CANCEL_SNAPSHOT_INVALID");
      for (const item of groupedItems) {
        const after = before + item.quantity;
        await this.insertMovement({
          productId, variantId, sku: current.sku || item.productSku || item.product_sku,
          productName: item.productName || item.product_name,
          size: current.size || item.size, color: current.color || item.color,
          type: "cancellation", delta: item.quantity, stockBefore: before, stockAfter: after,
          reason: "Hoàn tồn kho do hủy đơn", actorId, orderId: item.orderId, orderDetailId: item.detailId,
          referenceKey: `order:${item.orderId}:detail:${item.detailId}:cancellation`
        }, connection);
        before = after;
      }
    }
  }
}

function mapItem(row) {
  const stock = Number(row.stock || 0);
  return {
    productId: Number(row.product_id), variantId: row.variant_id ? Number(row.variant_id) : null,
    productName: row.product_name, sku: row.sku, size: row.size, color: row.color,
    stock, sold: Number(row.sold || 0), status: row.status, categoryId: row.category_id ? Number(row.category_id) : null,
    categoryName: row.category_name, imageUrl: row.image_url, updatedAt: row.updated_at,
    stockStatus: stock <= 0 ? "out" : stock <= 5 ? "low" : "available"
  };
}
