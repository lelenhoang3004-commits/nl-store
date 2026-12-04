import { BaseRepository } from "./base.repository.js";

const REVENUE_CONDITION = "o.status = 'completed' AND o.payment_status = 'paid'";
const REVENUE_AMOUNT = "COALESCE(NULLIF(o.paid_amount, 0), o.grand_total)";
const INVENTORY_ITEMS = `
  SELECT p.id AS product_id, NULL AS variant_id, p.name AS product_name, p.sku,
    NULL AS size, NULL AS color, p.stock, p.sold, p.category_id,
    c.name AS category_name, p.brand
  FROM products p LEFT JOIN categories c ON c.id = p.category_id
  WHERE p.deleted_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL
  )
  UNION ALL
  SELECT p.id AS product_id, pv.id AS variant_id, p.name AS product_name, pv.sku,
    pv.size, pv.color, pv.stock, pv.sold, p.category_id, c.name AS category_name, p.brand
  FROM product_variants pv JOIN products p ON p.id = pv.product_id
  LEFT JOIN categories c ON c.id = p.category_id
  WHERE p.deleted_at IS NULL AND pv.deleted_at IS NULL`;

export class AdminReportsRepository extends BaseRepository {
  constructor(client) {
    super(client);
    this.capabilityCache = null;
    this.capabilityCacheAt = 0;
    this.capabilityPromise = null;
  }

  async getReport({ dateFrom, dateTo, previousFrom, previousTo, period, section = "all" }) {
    const capabilities = await this.getCapabilities();
    const metadata = { period: { dateFrom, dateTo, previousFrom, previousTo, groupBy: period }, capabilities };
    const sections = section === "all" ? ["overview", "products", "operations"] : [section];
    const results = await Promise.all(sections.map(async (name) => {
      if (name === "overview") {
        const [overview, previous, trend] = await Promise.all([
          this.getOrderMetrics(dateFrom, dateTo), this.getOrderMetrics(previousFrom, previousTo),
          this.getRevenueTrend({ dateFrom, dateTo, period })
        ]);
        const [cost, previousCost, purchases] = capabilities.unitCostSnapshot
          ? await Promise.all([
            this.getCostPerformance(dateFrom, dateTo), this.getCostPerformance(previousFrom, previousTo),
            capabilities.supplierReceipts ? this.getPurchases(dateFrom, dateTo) : null
          ]) : [null, null, null];
        return { overview: normalizeMetrics(overview), previous: normalizeMetrics(previous),
          trend: trend.map((row) => ({ ...row, orders: Number(row.orders || 0), revenue: Number(row.revenue || 0) })),
          cost: cost ? { ...normalizeCost(cost, Number(overview.revenue || 0)), previous: normalizeCost(previousCost, Number(previous.revenue || 0)) } : null,
          purchases: purchases ? { total: Number(purchases.total || 0), receipts: Number(purchases.receipts || 0) } : null };
      }
      if (name === "products") {
        const [products, customers, inventory] = await Promise.all([
          this.getProductPerformance(dateFrom, dateTo), this.getCustomerPerformance(dateFrom, dateTo), this.getInventoryPerformance()
        ]);
        return {
          products: {
            bestSelling: products.bestSelling.map(normalizeSalesRow), slowSelling: products.slowSelling.map(normalizeSalesRow),
            byBrand: products.byBrand.map(normalizeDimensionRow), byCategory: products.byCategory.map(normalizeDimensionRow)
          },
          customers: {
            top: customers.top.map((row) => ({ ...row, orders: Number(row.orders || 0), revenue: Number(row.revenue || 0) })),
            total: Number(customers.summary?.totalCustomers || 0), returning: Number(customers.summary?.returningCustomers || 0),
            repeatRate: Number(customers.summary?.repeatRate || 0)
          },
          inventory: inventory.map((row) => ({ ...row, stock: Number(row.stock || 0), sold: Number(row.sold || 0) }))
        };
      }
      if (name === "operations") {
        const [shipments, cod, returns] = await Promise.all([
          capabilities.shipments ? this.getShipperPerformance(dateFrom, dateTo) : null,
          capabilities.shipments ? this.getCodPerformance(dateFrom, dateTo) : null,
          capabilities.returnRequests ? this.getReturnPerformance(dateFrom, dateTo, capabilities.returnRefunds) : null
        ]);
        return {
          shipments: shipments?.map((row) => ({ ...row, assigned: Number(row.assigned || 0), delivered: Number(row.delivered || 0), failed: Number(row.failed || 0), successRate: Number(row.successRate || 0) })) ?? null,
          cod: cod ? { collected: Number(cod.collected || 0), awaitingReconciliation: Number(cod.awaitingReconciliation || 0), reconciled: Number(cod.reconciled || 0) } : null,
          returns: returns ? { requests: Number(returns.requests || 0), completedRefunds: returns.completedRefunds === null ? null : Number(returns.completedRefunds || 0), refundAmount: returns.refundAmount === null ? null : Number(returns.refundAmount || 0), pending: Number(returns.pending || 0) } : null
        };
      }
      return {};
    }));
    return Object.assign(metadata, ...results);
  }

  async getCapabilities() {
    if (this.capabilityCache && Date.now() - this.capabilityCacheAt < 60_000) return this.capabilityCache;
    if (this.capabilityPromise) return this.capabilityPromise;
    this.capabilityPromise = (async () => {
      const [tables] = await this.client.getPool().execute(
        `SELECT LOWER(table_name) AS name FROM information_schema.tables
         WHERE table_schema = DATABASE() AND table_name IN ('shipments','shipment_cod_collections','supplier_receipts','return_requests','return_refunds')`
      );
      const [columns] = await this.client.getPool().execute(
        `SELECT LOWER(table_name) AS table_name, LOWER(column_name) AS column_name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'order_details' AND column_name = 'unit_cost_snapshot'`
      );
      const names = new Set(tables.map((row) => row.name));
      this.capabilityCache = {
        shipments: names.has("shipments") && names.has("shipment_cod_collections"),
        unitCostSnapshot: columns.length > 0,
        supplierReceipts: names.has("supplier_receipts"),
        returnRequests: names.has("return_requests"),
        returnRefunds: names.has("return_refunds")
      };
      this.capabilityCacheAt = Date.now();
      return this.capabilityCache;
    })();
    try { return await this.capabilityPromise; }
    finally { this.capabilityPromise = null; }
  }

  async getOrderMetrics(dateFrom, dateTo) {
    const [rows] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS totalOrders,
        COALESCE(SUM(o.status = 'completed'),0) AS completedOrders,
        COALESCE(SUM(o.status = 'cancelled'),0) AS cancelledOrders,
        COALESCE(SUM(${REVENUE_CONDITION}),0) AS paidCompletedOrders,
        COALESCE(SUM(CASE WHEN ${REVENUE_CONDITION} THEN ${REVENUE_AMOUNT} ELSE 0 END),0) AS revenue
       FROM orders o WHERE o.deleted_at IS NULL AND o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)`,
      [dateFrom, dateTo]
    );
    return rows[0] || {};
  }

  async getRevenueTrend({ dateFrom, dateTo, period }) {
    const grouping = {
      day: "DATE_FORMAT(o.created_at, '%Y-%m-%d')",
      week: "CONCAT(YEAR(o.created_at), '-W', LPAD(WEEK(o.created_at, 3), 2, '0'))",
      month: "DATE_FORMAT(o.created_at, '%Y-%m')",
      quarter: "CONCAT(YEAR(o.created_at), '-Q', QUARTER(o.created_at))",
      year: "CAST(YEAR(o.created_at) AS CHAR)"
    }[period];
    const [rows] = await this.client.getPool().execute(
      `SELECT ${grouping} AS bucket, COUNT(*) AS orders,
        COALESCE(SUM(${REVENUE_AMOUNT}),0) AS revenue
       FROM orders o WHERE o.deleted_at IS NULL AND ${REVENUE_CONDITION}
         AND o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)
       GROUP BY bucket ORDER BY MIN(o.created_at) ASC`,
      [dateFrom, dateTo]
    );
    return rows;
  }

  async getProductPerformance(dateFrom, dateTo) {
    const pool = this.client.getPool();
    const orderFilter = `o.deleted_at IS NULL AND ${REVENUE_CONDITION} AND o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)`;
    const params = [dateFrom, dateTo];
    const [bestSelling, slowSelling, byBrand, byCategory] = await Promise.all([
      pool.execute(`SELECT od.product_id AS productId, od.product_name AS productName,
        COALESCE(p.brand, 'Chưa phân loại') AS brand, COALESCE(c.name, 'Chưa phân loại') AS category,
        SUM(od.quantity) AS quantity, SUM(od.total_price) AS revenue
        FROM order_details od JOIN orders o ON o.id = od.order_id
        LEFT JOIN products p ON p.id = od.product_id LEFT JOIN categories c ON c.id = p.category_id
        WHERE ${orderFilter} GROUP BY od.product_id, od.product_name, p.brand, c.name
        ORDER BY quantity DESC, revenue DESC LIMIT 10`, params),
      pool.execute(`SELECT p.id AS productId, p.name AS productName, p.brand,
        COALESCE(c.name, 'Chưa phân loại') AS category,
        COALESCE(s.quantity,0) AS quantity, COALESCE(s.revenue,0) AS revenue
        FROM products p LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN (
          SELECT od.product_id, SUM(od.quantity) AS quantity, SUM(od.total_price) AS revenue
          FROM order_details od JOIN orders o ON o.id = od.order_id
          WHERE ${orderFilter} AND od.product_id IS NOT NULL GROUP BY od.product_id
        ) AS s ON s.product_id = p.id
        WHERE p.deleted_at IS NULL ORDER BY quantity ASC, p.updated_at DESC LIMIT 10`, params),
      pool.execute(`SELECT COALESCE(p.brand, 'Chưa phân loại') AS name,
        SUM(od.quantity) AS quantity, SUM(od.total_price) AS revenue
        FROM order_details od JOIN orders o ON o.id = od.order_id
        LEFT JOIN products p ON p.id = od.product_id WHERE ${orderFilter}
        GROUP BY COALESCE(p.brand, 'Chưa phân loại') ORDER BY revenue DESC LIMIT 8`, params),
      pool.execute(`SELECT COALESCE(c.name, 'Chưa phân loại') AS name,
        SUM(od.quantity) AS quantity, SUM(od.total_price) AS revenue
        FROM order_details od JOIN orders o ON o.id = od.order_id
        LEFT JOIN products p ON p.id = od.product_id LEFT JOIN categories c ON c.id = p.category_id
        WHERE ${orderFilter} GROUP BY COALESCE(c.name, 'Chưa phân loại') ORDER BY revenue DESC LIMIT 8`, params)
    ]);
    return { bestSelling: bestSelling[0], slowSelling: slowSelling[0], byBrand: byBrand[0], byCategory: byCategory[0] };
  }

  async getCustomerPerformance(dateFrom, dateTo) {
    const [top] = await this.client.getPool().execute(
      `SELECT o.customer_id AS customerId, MAX(o.customer_name) AS customerName,
        COUNT(*) AS orders, SUM(${REVENUE_AMOUNT}) AS revenue
       FROM orders o WHERE o.deleted_at IS NULL AND o.customer_id IS NOT NULL AND ${REVENUE_CONDITION}
         AND o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)
       GROUP BY o.customer_id ORDER BY revenue DESC LIMIT 10`, [dateFrom, dateTo]
    );
    const [summary] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS totalCustomers,
        COALESCE(SUM(order_count > 1),0) AS returningCustomers,
        CASE WHEN COUNT(*) = 0 THEN 0 ELSE ROUND(SUM(order_count > 1) * 100 / COUNT(*), 1) END AS repeatRate
       FROM (SELECT o.customer_id, COUNT(*) AS order_count FROM orders o
         WHERE o.deleted_at IS NULL AND o.customer_id IS NOT NULL AND ${REVENUE_CONDITION}
           AND o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)
         GROUP BY o.customer_id) AS customer_orders`, [dateFrom, dateTo]
    );
    return { top, summary: summary[0] || {} };
  }

  async getInventoryPerformance() {
    const [rows] = await this.client.getPool().execute(
      `SELECT product_name AS productName, sku, size, color, stock, sold, category_name AS category
       FROM (${INVENTORY_ITEMS}) AS inventory_items
       ORDER BY stock DESC, product_name ASC LIMIT 10`
    );
    return rows;
  }

  async getShipperPerformance(dateFrom, dateTo) {
    const [rows] = await this.client.getPool().execute(
      `SELECT COALESCE(u.full_name, u.email, 'Shipper') AS name,
        COUNT(*) AS assigned, SUM(sh.status = 'delivered') AS delivered, SUM(sh.status = 'failed') AS failed,
        CASE WHEN COUNT(*) = 0 THEN 0 ELSE ROUND(SUM(sh.status = 'delivered') * 100 / COUNT(*),1) END AS successRate
       FROM shipments sh LEFT JOIN users u ON u.id = sh.shipper_id
       WHERE sh.shipper_id IS NOT NULL AND sh.assigned_at >= ? AND sh.assigned_at < DATE_ADD(?, INTERVAL 1 DAY)
       GROUP BY sh.shipper_id, u.full_name, u.email ORDER BY delivered DESC, assigned DESC LIMIT 10`, [dateFrom, dateTo]
    );
    return rows;
  }

  async getCodPerformance(dateFrom, dateTo) {
    const [rows] = await this.client.getPool().execute(
      `SELECT COALESCE(SUM(CASE WHEN status IN ('collected','reconciled') THEN collected_amount ELSE 0 END),0) AS collected,
        COALESCE(SUM(CASE WHEN status = 'collected' THEN collected_amount ELSE 0 END),0) AS awaitingReconciliation,
        COALESCE(SUM(CASE WHEN status = 'reconciled' THEN collected_amount ELSE 0 END),0) AS reconciled
       FROM shipment_cod_collections WHERE collected_at >= ? AND collected_at < DATE_ADD(?, INTERVAL 1 DAY)`, [dateFrom, dateTo]
    );
    return rows[0] || {};
  }

  async getCostPerformance(dateFrom, dateTo) {
    const [rows] = await this.client.getPool().execute(
      `SELECT COALESCE(SUM(od.quantity),0) AS totalUnits,
        COALESCE(SUM(CASE WHEN od.unit_cost_snapshot IS NOT NULL THEN od.quantity ELSE 0 END),0) AS costedUnits,
        COALESCE(SUM(CASE WHEN od.unit_cost_snapshot IS NOT NULL THEN od.quantity * od.unit_cost_snapshot ELSE 0 END),0) AS cost
       FROM order_details od JOIN orders o ON o.id = od.order_id
       WHERE o.deleted_at IS NULL AND ${REVENUE_CONDITION} AND o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 DAY)`,
      [dateFrom, dateTo]
    );
    return rows[0] || {};
  }

  async getPurchases(dateFrom, dateTo) {
    const [rows] = await this.client.getPool().execute(
      `SELECT COALESCE(SUM(total_cost),0) AS total, COUNT(*) AS receipts FROM supplier_receipts
       WHERE status = 'confirmed' AND confirmed_at >= ? AND confirmed_at < DATE_ADD(?, INTERVAL 1 DAY)`, [dateFrom, dateTo]
    );
    return rows[0] || {};
  }

  async getReturnPerformance(dateFrom, dateTo, hasRefunds) {
    const [rows] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS requests, SUM(status NOT IN ('resolved','rejected','cancelled')) AS pending
       FROM return_requests WHERE requested_at >= ? AND requested_at < DATE_ADD(?, INTERVAL 1 DAY)`, [dateFrom, dateTo]
    );
    if (!hasRefunds) return { ...rows[0], completedRefunds: null, refundAmount: null };
    const [refunds] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS completedRefunds, COALESCE(SUM(amount),0) AS refundAmount
       FROM return_refunds WHERE status = 'completed' AND completed_at >= ? AND completed_at < DATE_ADD(?, INTERVAL 1 DAY)`, [dateFrom, dateTo]
    );
    return { ...rows[0], ...refunds[0] };
  }
}

function normalizeMetrics(row) {
  return Object.fromEntries(["totalOrders", "completedOrders", "cancelledOrders", "paidCompletedOrders", "revenue"].map((key) => [key, Number(row[key] || 0)]));
}
function normalizeSalesRow(row) { return { ...row, quantity: Number(row.quantity || 0), revenue: Number(row.revenue || 0) }; }
function normalizeDimensionRow(row) { return { ...row, quantity: Number(row.quantity || 0), revenue: Number(row.revenue || 0) }; }
function normalizeCost(row, revenue) {
  const totalUnits = Number(row.totalUnits || 0);
  const costedUnits = Number(row.costedUnits || 0);
  const complete = costedUnits === totalUnits;
  const cost = Number(row.cost || 0);
  return { available: complete, totalUnits, costedUnits, coverage: totalUnits ? Math.round(costedUnits * 1000 / totalUnits) / 10 : 100, cost: complete ? cost : null, grossProfit: complete ? revenue - cost : null };
}
