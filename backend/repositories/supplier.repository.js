import { databaseClient } from "../utils/database.util.js";

const exec = (sql, params = [], connection = null) => (connection || databaseClient.getPool()).execute(sql, params);

export class SupplierRepository {
  async dashboard() {
    const [[supplierRows], [receiptRows]] = await Promise.all([exec(`SELECT COUNT(*) AS total,
      SUM(status = 'active') AS active, SUM(status = 'inactive') AS inactive FROM suppliers`), exec(`SELECT
      COALESCE(SUM(CASE WHEN status = 'confirmed' THEN total_cost ELSE 0 END),0) AS received_value,
      COALESCE(SUM(CASE WHEN status = 'confirmed' THEN GREATEST(total_cost - amount_paid, 0) ELSE 0 END),0) AS outstanding,
      SUM(status = 'confirmed') AS confirmed_count,
      SUM(status = 'draft') AS draft_count
      FROM supplier_receipts`)]);
    const suppliers = supplierRows?.[0] || {};
    const receipts = receiptRows?.[0] || {};
    return {
      suppliers: Number(suppliers?.total || 0), activeSuppliers: Number(suppliers?.active || 0), inactiveSuppliers: Number(suppliers?.inactive || 0),
      totalReceivedValue: Number(receipts?.received_value || 0), outstandingDebt: Number(receipts?.outstanding || 0),
      confirmedReceipts: Number(receipts?.confirmed_count || 0), draftReceipts: Number(receipts?.draft_count || 0)
    };
  }

  async listSuppliers({ page, limit, search, status, exportAll = false }) {
    const where = [];
    const params = [];
    if (status && status !== "all") { where.push("s.status = ?"); params.push(status); }
    if (search) {
      const like = `%${search}%`;
      where.push("(s.supplier_code LIKE ? OR s.name LIKE ? OR s.contact_name LIKE ? OR s.phone LIKE ? OR s.email LIKE ?)");
      params.push(like, like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const [[countRows], [rows]] = await Promise.all([
      exec(`SELECT COUNT(*) AS total FROM suppliers s ${whereSql}`, params),
      exec(`SELECT s.id, s.supplier_code, s.name, s.contact_name, s.phone, s.email, s.address, s.notes, s.status, s.created_at, s.updated_at,
        (SELECT COUNT(*) FROM supplier_catalog c WHERE c.supplier_id = s.id) AS catalog_count,
        (SELECT COUNT(*) FROM supplier_receipts r WHERE r.supplier_id = s.id AND r.status = 'confirmed') AS receipt_count,
        (SELECT COALESCE(SUM(r.total_cost),0) FROM supplier_receipts r WHERE r.supplier_id = s.id AND r.status = 'confirmed') AS received_value,
        (SELECT COALESCE(SUM(GREATEST(r.total_cost-r.amount_paid,0)),0) FROM supplier_receipts r WHERE r.supplier_id = s.id AND r.status = 'confirmed') AS outstanding_debt
        FROM suppliers s ${whereSql} ORDER BY CASE WHEN s.status = 'active' THEN 0 ELSE 1 END, s.name, s.id
        LIMIT ${exportAll ? 20000 : limit} OFFSET ${exportAll ? 0 : (page - 1) * limit}`, params)
    ]);
    return { items: rows.map(mapSupplier), totalItems: Number(countRows?.[0]?.total || 0) };
  }

  async getSupplier(id, connection = null, lock = false) {
    const [rows] = await exec(`SELECT s.id, s.supplier_code, s.name, s.contact_name, s.phone, s.email, s.address, s.notes,
      s.status, s.created_by, s.created_at, s.updated_at FROM suppliers s WHERE s.id = ? LIMIT 1${lock ? " FOR UPDATE" : ""}`, [id], connection);
    return rows[0] ? mapSupplier(rows[0]) : null;
  }

  async createSupplier(data, actorId, connection) {
    const [result] = await exec(`INSERT INTO suppliers (supplier_code, name, contact_name, phone, email, address, notes, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`, [data.code, data.name, data.contactName, data.phone, data.email, data.address, data.notes, actorId || null], connection);
    return Number(result.insertId);
  }

  async updateSupplier(id, data, connection = null) {
    await exec(`UPDATE suppliers SET supplier_code = ?, name = ?, contact_name = ?, phone = ?, email = ?, address = ?, notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [data.code, data.name, data.contactName, data.phone, data.email, data.address, data.notes, id], connection);
  }

  async setSupplierStatus(id, status, connection = null) {
    await exec("UPDATE suppliers SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, id], connection);
  }

  async listProductOptions(search) {
    const like = `%${search}%`;
    const [rows] = await exec(`SELECT p.id AS product_id, p.name AS product_name, p.sku AS product_sku, p.thumbnail_url,
      p.stock AS product_stock, p.cost_price AS product_cost, pv.id AS variant_id, pv.sku AS variant_sku,
      pv.size, pv.color, pv.stock AS variant_stock, pv.cost_price AS variant_cost
      FROM products p LEFT JOIN product_variants pv ON pv.product_id = p.id AND pv.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND p.status IN ('active','out_of_stock')
        AND (p.name LIKE ? OR p.sku LIKE ? OR pv.sku LIKE ? OR pv.size LIKE ? OR pv.color LIKE ?)
        AND (pv.id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM product_variants pva WHERE pva.product_id = p.id AND pva.deleted_at IS NULL))
      ORDER BY p.name, pv.size, pv.color, pv.id LIMIT 100`, [like, like, like, like, like]);
    return rows.map((row) => ({ productId: Number(row.product_id), productName: row.product_name, productSku: row.variant_sku || row.product_sku,
      productImageUrl: row.thumbnail_url || null, productStock: Number(row.product_stock || 0), variantId: row.variant_id ? Number(row.variant_id) : null,
      size: row.size || null, color: row.color || null, stock: Number(row.variant_id ? row.variant_stock : row.product_stock || 0),
      currentCost: Number(row.variant_id ? (row.variant_cost ?? row.product_cost ?? 0) : (row.product_cost || 0)) }));
  }

  async getCatalog(supplierId, connection = null) {
    const [rows] = await exec(`SELECT c.id, c.supplier_id, c.product_id, c.variant_id, c.supplier_sku, c.unit_cost,
      c.minimum_order_quantity, c.is_preferred, c.created_at, c.updated_at,
      p.name AS product_name, p.sku AS product_sku, p.thumbnail_url,
      pv.sku AS variant_sku, pv.size, pv.color, pv.stock AS variant_stock, p.stock AS product_stock
      FROM supplier_catalog c JOIN products p ON p.id = c.product_id
      LEFT JOIN product_variants pv ON pv.id = c.variant_id WHERE c.supplier_id = ?
      ORDER BY c.is_preferred DESC, p.name, pv.size, pv.color, c.id`, [supplierId], connection);
    return rows.map(mapCatalogItem);
  }

  async getCatalogItem(id, connection = null) {
    const [rows] = await exec(`SELECT c.id, c.supplier_id, c.product_id, c.variant_id, c.supplier_sku, c.unit_cost,
      c.minimum_order_quantity, c.is_preferred, c.created_at, c.updated_at,
      p.name AS product_name, p.sku AS product_sku, p.thumbnail_url,
      pv.sku AS variant_sku, pv.size, pv.color, pv.stock AS variant_stock, p.stock AS product_stock
      FROM supplier_catalog c JOIN products p ON p.id = c.product_id
      LEFT JOIN product_variants pv ON pv.id = c.variant_id WHERE c.id = ? LIMIT 1`, [id], connection);
    return rows[0] ? mapCatalogItem(rows[0]) : null;
  }

  async getSupplierCatalogForUpdate(supplierId, ids, connection) {
    if (!ids.length) return [];
    const [rows] = await exec(`SELECT c.id, c.supplier_id, c.product_id, c.variant_id, c.supplier_sku, c.unit_cost,
      c.minimum_order_quantity, p.name AS product_name, p.sku AS product_sku, pv.sku AS variant_sku,
      pv.size, pv.color FROM supplier_catalog c JOIN products p ON p.id = c.product_id
      LEFT JOIN product_variants pv ON pv.id = c.variant_id WHERE c.supplier_id = ? AND c.id IN (${ids.map(() => "?").join(",")})
      ORDER BY c.product_id, c.variant_id, c.id FOR UPDATE`, [supplierId, ...ids], connection);
    return rows.map(mapCatalogItem);
  }

  async lockProductTarget(productId, variantId, connection) {
    const [products] = await exec(`SELECT id, name, sku, status, deleted_at,
      (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = products.id AND pv.deleted_at IS NULL) AS variant_count
      FROM products WHERE id = ? LIMIT 1 FOR UPDATE`, [productId], connection);
    if (!products[0]) return null;
    if (variantId == null) return { ...products[0], variant: null };
    const [variants] = await exec(`SELECT id, product_id, sku, size, color, status, deleted_at FROM product_variants
      WHERE id = ? AND product_id = ? LIMIT 1 FOR UPDATE`, [variantId, productId], connection);
    return variants[0] ? { ...products[0], variant: variants[0] } : null;
  }

  async upsertCatalog({ supplierId, productId, variantId, targetKey, supplierSku, unitCost, minimumOrderQuantity, preferred }, connection) {
    await exec(`INSERT INTO supplier_catalog (supplier_id, product_id, variant_id, target_key, supplier_sku, unit_cost, minimum_order_quantity, is_preferred)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE supplier_sku = VALUES(supplier_sku), unit_cost = VALUES(unit_cost),
        minimum_order_quantity = VALUES(minimum_order_quantity), is_preferred = VALUES(is_preferred), updated_at = CURRENT_TIMESTAMP`,
    [supplierId, productId, variantId, targetKey, supplierSku, unitCost, minimumOrderQuantity, preferred ? 1 : 0], connection);
    const [rows] = await exec("SELECT id FROM supplier_catalog WHERE supplier_id = ? AND target_key = ? LIMIT 1", [supplierId, targetKey], connection);
    return Number(rows[0]?.id || 0);
  }

  async deleteCatalogItem(supplierId, catalogId, connection = null) {
    const [result] = await exec("DELETE FROM supplier_catalog WHERE supplier_id = ? AND id = ?", [supplierId, catalogId], connection);
    return Number(result.affectedRows || 0) > 0;
  }

  async findReceiptByIdempotencyKey(key, connection = null) {
    const [rows] = await exec("SELECT id, supplier_id, request_hash FROM supplier_receipts WHERE idempotency_key = ? LIMIT 1", [key], connection);
    return rows[0] ? { id: Number(rows[0].id), supplierId: Number(rows[0].supplier_id), requestHash: rows[0].request_hash } : null;
  }

  async createReceipt({ receiptCode, supplierId, totalCost, idempotencyKey, requestHash, note, actorId }, connection) {
    const [result] = await exec(`INSERT INTO supplier_receipts (receipt_code, supplier_id, status, total_cost, amount_paid, idempotency_key, request_hash, note, created_by)
      VALUES (?, ?, 'draft', ?, 0, ?, ?, ?, ?)`, [receiptCode, supplierId, totalCost, idempotencyKey, requestHash, note, actorId || null], connection);
    return Number(result.insertId);
  }

  async insertReceiptItem(receiptId, item, connection) {
    await exec(`INSERT INTO supplier_receipt_items
      (receipt_id, catalog_id, product_id, variant_id, product_name_snapshot, sku_snapshot, size_snapshot, color_snapshot, quantity, unit_cost, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [receiptId, item.catalogId, item.productId, item.variantId, item.productName, item.sku, item.size, item.color, item.quantity, item.unitCost, item.lineTotal], connection);
  }

  async listReceipts({ page, limit, search, status, supplierId, exportAll = false }) {
    const where = [];
    const params = [];
    if (status && status !== "all") { where.push("r.status = ?"); params.push(status); }
    if (supplierId) { where.push("r.supplier_id = ?"); params.push(supplierId); }
    if (search) { const like = `%${search}%`; where.push("(r.receipt_code LIKE ? OR s.supplier_code LIKE ? OR s.name LIKE ?)"); params.push(like, like, like); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const [[countRows], [rows]] = await Promise.all([
      exec(`SELECT COUNT(*) AS total FROM supplier_receipts r JOIN suppliers s ON s.id = r.supplier_id ${whereSql}`, params),
      exec(`SELECT r.id, r.receipt_code, r.supplier_id, r.status, r.total_cost, r.amount_paid, r.note, r.created_at, r.confirmed_at,
        s.supplier_code, s.name AS supplier_name,
        CASE WHEN r.amount_paid <= 0 THEN 'unpaid' WHEN r.amount_paid >= r.total_cost THEN 'paid' ELSE 'partial' END AS payment_status,
        (SELECT COUNT(*) FROM supplier_receipt_items i WHERE i.receipt_id = r.id) AS item_count
        FROM supplier_receipts r JOIN suppliers s ON s.id = r.supplier_id ${whereSql}
        ORDER BY r.created_at DESC, r.id DESC LIMIT ${exportAll ? 20000 : limit} OFFSET ${exportAll ? 0 : (page - 1) * limit}`, params)
    ]);
    return { items: rows.map(mapReceipt), totalItems: Number(countRows?.[0]?.total || 0) };
  }

  async getReceiptForUpdate(receiptId, connection) {
    const [rows] = await exec(`SELECT r.*, s.supplier_code, s.name AS supplier_name, s.contact_name, s.phone AS supplier_phone, s.email AS supplier_email,
      CASE WHEN r.amount_paid <= 0 THEN 'unpaid' WHEN r.amount_paid >= r.total_cost THEN 'paid' ELSE 'partial' END AS payment_status
      FROM supplier_receipts r JOIN suppliers s ON s.id = r.supplier_id WHERE r.id = ? LIMIT 1 FOR UPDATE`, [receiptId], connection);
    return rows[0] ? mapReceipt(rows[0]) : null;
  }

  async listReceiptItems(receiptId, connection = null, lock = false) {
    const [rows] = await exec(`SELECT i.*, p.cost_price AS product_cost_price, pv.cost_price AS variant_cost_price
      FROM supplier_receipt_items i LEFT JOIN products p ON p.id = i.product_id
      LEFT JOIN product_variants pv ON pv.id = i.variant_id WHERE i.receipt_id = ? ORDER BY i.id${lock ? " FOR UPDATE" : ""}`, [receiptId], connection);
    return rows.map(mapReceiptItem);
  }

  async listReceiptPayments(receiptId, connection = null) {
    const [rows] = await exec(`SELECT p.*, u.full_name AS recorder_name FROM supplier_receipt_payments p
      LEFT JOIN users u ON u.id = p.recorded_by WHERE p.receipt_id = ? ORDER BY p.recorded_at, p.id`, [receiptId], connection);
    return rows.map(mapSupplierPayment);
  }

  async getReceipt(receiptId, connection = null) {
    const [rows] = await exec(`SELECT r.*, s.supplier_code, s.name AS supplier_name, s.contact_name, s.phone AS supplier_phone, s.email AS supplier_email,
      CASE WHEN r.amount_paid <= 0 THEN 'unpaid' WHEN r.amount_paid >= r.total_cost THEN 'paid' ELSE 'partial' END AS payment_status
      FROM supplier_receipts r JOIN suppliers s ON s.id = r.supplier_id WHERE r.id = ? LIMIT 1`, [receiptId], connection);
    if (!rows[0]) return null;
    const [items, payments] = await Promise.all([this.listReceiptItems(receiptId, connection), this.listReceiptPayments(receiptId, connection)]);
    return { ...mapReceipt(rows[0]), items, payments };
  }

  async updateReceiptConfirmed(receiptId, actorId, connection) {
    await exec("UPDATE supplier_receipts SET status = 'confirmed', confirmed_by = ?, confirmed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'draft'", [actorId || null, receiptId], connection);
  }

  async cancelReceipt(receiptId, connection) {
    await exec("UPDATE supplier_receipts SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'draft'", [receiptId], connection);
  }

  async updateCurrentCost(productId, variantId, unitCost, connection) {
    if (variantId) await exec("UPDATE product_variants SET cost_price = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND product_id = ?", [unitCost, variantId, productId], connection);
    else await exec("UPDATE products SET cost_price = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [unitCost, productId], connection);
  }

  async findPaymentByIdempotencyKey(key, connection = null) {
    const [rows] = await exec("SELECT id, receipt_id, amount, method, external_reference FROM supplier_receipt_payments WHERE idempotency_key = ? LIMIT 1", [key], connection);
    return rows[0] ? { id: Number(rows[0].id), receiptId: Number(rows[0].receipt_id), amount: Number(rows[0].amount), method: rows[0].method, reference: rows[0].external_reference } : null;
  }

  async insertPayment({ receiptId, supplierId, amount, method, reference, idempotencyKey, note, actorId }, connection) {
    const [result] = await exec(`INSERT INTO supplier_receipt_payments
      (receipt_id, supplier_id, amount, method, external_reference, idempotency_key, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [receiptId, supplierId, amount, method, reference, idempotencyKey, note, actorId || null], connection);
    return Number(result.insertId);
  }

  async updateAmountPaid(receiptId, amount, connection) {
    await exec("UPDATE supplier_receipts SET amount_paid = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [amount, receiptId], connection);
  }
}

function mapSupplier(row) {
  return { id: Number(row.id), code: row.supplier_code, name: row.name, contactName: row.contact_name || null, phone: row.phone || null,
    email: row.email || null, address: row.address || null, notes: row.notes || null, status: row.status,
    catalogCount: Number(row.catalog_count || 0), receiptCount: Number(row.receipt_count || 0), receivedValue: Number(row.received_value || 0),
    outstandingDebt: Number(row.outstanding_debt || 0), createdAt: row.created_at, updatedAt: row.updated_at };
}

function mapCatalogItem(row) {
  return { id: Number(row.id), supplierId: Number(row.supplier_id), productId: Number(row.product_id), variantId: row.variant_id ? Number(row.variant_id) : null,
    supplierSku: row.supplier_sku || null, unitCost: Number(row.unit_cost || 0), minimumOrderQuantity: Number(row.minimum_order_quantity || 1),
    isPreferred: Boolean(Number(row.is_preferred)), productName: row.product_name, productSku: row.variant_sku || row.product_sku,
    imageUrl: row.thumbnail_url || null, size: row.size || null, color: row.color || null,
    stock: Number(row.variant_id ? row.variant_stock || 0 : row.product_stock || 0), createdAt: row.created_at, updatedAt: row.updated_at };
}

function mapReceipt(row) {
  return { id: Number(row.id), code: row.receipt_code, supplierId: Number(row.supplier_id), supplierCode: row.supplier_code,
    supplierName: row.supplier_name, supplierContactName: row.contact_name || null, supplierPhone: row.supplier_phone || null,
    supplierEmail: row.supplier_email || null, status: row.status, totalCost: Number(row.total_cost || 0), amountPaid: Number(row.amount_paid || 0),
    paymentStatus: row.payment_status || "unpaid", itemCount: Number(row.item_count || 0), note: row.note || null,
    createdAt: row.created_at, confirmedAt: row.confirmed_at };
}

function mapReceiptItem(row) {
  return { id: Number(row.id), catalogId: row.catalog_id ? Number(row.catalog_id) : null, productId: row.product_id ? Number(row.product_id) : null,
    variantId: row.variant_id ? Number(row.variant_id) : null, productName: row.product_name_snapshot, sku: row.sku_snapshot || null,
    size: row.size_snapshot || null, color: row.color_snapshot || null, quantity: Number(row.quantity || 0),
    unitCost: Number(row.unit_cost || 0), lineTotal: Number(row.line_total || 0), currentCost: (row.variant_id ? row.variant_cost_price : row.product_cost_price) == null ? null : Number(row.variant_id ? row.variant_cost_price : row.product_cost_price) };
}

function mapSupplierPayment(row) {
  return { id: Number(row.id), amount: Number(row.amount || 0), method: row.method, reference: row.external_reference || null,
    note: row.note || null, recordedBy: row.recorded_by ? Number(row.recorded_by) : null, recorderName: row.recorder_name || null, recordedAt: row.recorded_at };
}
