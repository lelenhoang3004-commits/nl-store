import { databaseClient } from "../utils/database.util.js";
import { AppError } from "../utils/app-error.util.js";
import { hasDatabaseColumn } from "../utils/schema-capability.util.js";

const exec = (sql, params = [], connection = null) => (connection || databaseClient.getPool()).execute(sql, params);
const RETURN_EXCHANGE_COLUMN_DEFAULTS = Object.freeze({
  exchange_due_amount: "0",
  exchange_surplus_amount: "0",
  exchange_payment_status: "'not_required'",
  exchange_surplus_method: "NULL",
  exchange_surplus_status: "'not_required'"
});
const REQUEST_DETAIL_SELECT = `SELECT r.*, o.order_code, o.status AS order_status, o.payment_status, o.payment_method,
  o.grand_total, o.paid_amount, o.subtotal, o.discount_total, o.shipping_fee, o.customer_name,
  o.customer_phone, o.customer_email, o.shipping_address, u.full_name AS customer_full_name, u.email AS customer_account_email
  FROM return_requests r JOIN orders o ON o.id = r.order_id JOIN users u ON u.id = r.customer_id`;

export class ReturnRepository {
  async getExchangeColumnSelects(connection = null, fields = Object.keys(RETURN_EXCHANGE_COLUMN_DEFAULTS), alias = "r") {
    const [rows] = await exec(
      `SELECT LOWER(column_name) AS column_name
       FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = ? AND column_name IN (${fields.map(() => "?").join(", ")})`,
      ["return_requests", ...fields],
      connection
    );
    const available = new Set(rows.map((row) => String(row.column_name).toLowerCase()));
    return Object.fromEntries(fields.map((field) => [
      field,
      available.has(field.toLowerCase()) ? `${alias}.${field}` : `${RETURN_EXCHANGE_COLUMN_DEFAULTS[field]} AS ${field}`
    ]));
  }

  async findCustomerOrder(orderId, customerId, connection = null, lock = false) {
    const [rows] = await exec(`SELECT o.id, o.order_code, o.customer_id, o.status, o.payment_status, o.payment_method,
        o.grand_total, o.paid_amount, o.subtotal, o.discount_total, o.shipping_fee, o.created_at, o.updated_at,
        COALESCE((SELECT sh.delivered_at FROM shipments sh WHERE sh.order_id = o.id LIMIT 1),
          (SELECT MIN(oh.created_at) FROM order_histories oh WHERE oh.order_id = o.id AND oh.status = 'completed'), o.updated_at) AS completed_at
      FROM orders o WHERE o.id = ? AND o.customer_id = ? AND o.deleted_at IS NULL LIMIT 1${lock ? " FOR UPDATE" : ""}`,
    [orderId, customerId], connection);
    return rows[0] || null;
  }

  async getCustomerStoreCreditBalance(customerId) {
    const [rows] = await exec("SELECT balance FROM customer_store_credit_wallets WHERE user_id = ? LIMIT 1", [customerId]);
    return Number(rows[0]?.balance || 0);
  }

  async listCustomerOrderItems(orderId, customerId, connection = null) {
    const [rows] = await exec(`SELECT od.id AS order_detail_id, od.product_id, od.product_name, od.product_sku,
        od.product_image_url, od.variant_id, od.size, od.color, od.quantity, od.unit_price, od.total_price,
        COALESCE((SELECT SUM(ri.quantity_requested) FROM return_request_items ri
          JOIN return_requests rr ON rr.id = ri.request_id
          WHERE ri.order_detail_id = od.id AND rr.status NOT IN ('rejected','cancelled')), 0) AS quantity_already_requested
      FROM order_details od JOIN orders o ON o.id = od.order_id
      WHERE od.order_id = ? AND o.customer_id = ? AND o.deleted_at IS NULL ORDER BY od.id`, [orderId, customerId], connection);
    return rows.map((row) => ({
      orderDetailId: Number(row.order_detail_id), productId: row.product_id ? Number(row.product_id) : null,
      productName: row.product_name, productSku: row.product_sku || null, productImageUrl: row.product_image_url || null,
      variantId: row.variant_id || null, size: row.size || null, color: row.color || null,
      quantity: Number(row.quantity || 0), unitPrice: Number(row.unit_price || 0), totalPrice: Number(row.total_price || 0),
      quantityAlreadyRequested: Number(row.quantity_already_requested || 0),
      availableQuantity: Math.max(0, Number(row.quantity || 0) - Number(row.quantity_already_requested || 0))
    }));
  }

  async listExchangeCatalog(search, limit = 30) {
    const term = `%${search}%`;
    const [products] = await exec(`SELECT p.id, p.name, p.sku, p.thumbnail_url, p.stock, p.price, p.sale_price,
        EXISTS(SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL) AS has_variants
      FROM products p WHERE p.deleted_at IS NULL AND p.status = 'active' AND p.name LIKE ?
      ORDER BY p.name ASC LIMIT ${Math.min(Math.max(Number(limit) || 30, 1), 50)}`, [term]);
    const results = [];
    for (const product of products) {
      if (Number(product.has_variants)) {
        const [variants] = await exec(`SELECT id, sku, size, color, stock, price, sale_price FROM product_variants
          WHERE product_id = ? AND deleted_at IS NULL AND status = 'active' AND stock > 0 ORDER BY size, color, id LIMIT 100`, [product.id]);
        for (const variant of variants) results.push({
          productId: Number(product.id), productName: product.name, productSku: variant.sku || product.sku,
          productImageUrl: product.thumbnail_url || null, variantId: Number(variant.id), size: variant.size || null,
          color: variant.color || null, stock: Number(variant.stock || 0), price: effectivePrice(variant, product)
        });
      } else if (Number(product.stock) > 0) results.push({
        productId: Number(product.id), productName: product.name, productSku: product.sku,
        productImageUrl: product.thumbnail_url || null, variantId: null, size: null, color: null, stock: Number(product.stock || 0), price: effectivePrice(product)
      });
    }
    return results.slice(0, 60);
  }

  async findRequestByCustomerKey(customerId, key, connection) {
    const [rows] = await exec("SELECT id FROM return_requests WHERE customer_id = ? AND customer_request_key = ? LIMIT 1", [customerId, key], connection);
    return rows[0] ? Number(rows[0].id) : null;
  }

  async insertRequest(payload, connection) {
    const hasExchangeSettlement = await hasDatabaseColumn(
      (sql, params) => exec(sql, params, connection),
      "return_requests",
      "exchange_due_amount"
    );
    if (!hasExchangeSettlement && payload.requestType === "exchange") {
      throw new AppError(
        "Tính năng đổi sản phẩm đang chờ cập nhật cơ sở dữ liệu. Vui lòng thử lại sau hoặc chọn trả hàng/hoàn tiền.",
        503,
        "RETURN_EXCHANGE_SCHEMA_UNAVAILABLE"
      );
    }

    const exchangeValues = hasExchangeSettlement
      ? [payload.exchangeDueAmount || 0, payload.exchangeSurplusAmount || 0, payload.exchangePaymentStatus || "not_required",
        payload.exchangePaymentMethod || null, payload.exchangeSurplusMethod || null,
        payload.exchangeSurplusDetails ? JSON.stringify(payload.exchangeSurplusDetails) : null, payload.exchangeSurplusStatus || "not_required"]
      : [];
    const [result] = await exec(`INSERT INTO return_requests
      (request_code, order_id, customer_id, request_type, status, reason_code, customer_note, customer_request_key${hasExchangeSettlement ? ", exchange_due_amount, exchange_surplus_amount, exchange_payment_status, exchange_payment_method, exchange_surplus_method, exchange_surplus_details, exchange_surplus_status" : ""})
      VALUES (?, ?, ?, ?, 'requested', ?, ?, ?${exchangeValues.length ? `, ${exchangeValues.map(() => "?").join(", ")}` : ""})`,
    [payload.requestCode, payload.orderId, payload.customerId, payload.requestType, payload.reasonCode, payload.customerNote, payload.requestKey, ...exchangeValues], connection);
    return Number(result.insertId);
  }

  async insertRequestItem(requestId, item, connection) {
    const hasReplacementPriceSnapshot = await hasDatabaseColumn(
      (sql, params) => exec(sql, params, connection),
      "return_request_items",
      "replacement_unit_price_snapshot"
    );
    if (!hasReplacementPriceSnapshot && item.replacement?.productId) {
      throw new AppError(
        "Tính năng đổi sản phẩm đang chờ cập nhật cơ sở dữ liệu. Vui lòng thử lại sau.",
        503,
        "RETURN_EXCHANGE_SCHEMA_UNAVAILABLE"
      );
    }
    const priceColumn = hasReplacementPriceSnapshot ? ", replacement_unit_price_snapshot" : "";
    const values = [requestId, item.orderDetailId, item.productId, item.productName, item.productSku, item.size, item.color,
      item.quantity, item.replacement?.productId || null, item.replacement?.variantId || null,
      item.replacement?.productName || null, item.replacement?.productSku || null,
      item.replacement?.size || null, item.replacement?.color || null,
      ...(hasReplacementPriceSnapshot ? [item.replacement?.unitPrice || null] : [])];
    const [result] = await exec(`INSERT INTO return_request_items
      (request_id, order_detail_id, product_id, product_name_snapshot, sku_snapshot, size_snapshot, color_snapshot,
       quantity_requested, replacement_product_id, replacement_variant_id, replacement_name_snapshot,
       replacement_sku_snapshot, replacement_size_snapshot, replacement_color_snapshot${priceColumn})
      VALUES (${values.map(() => "?").join(", ")})`, values, connection);
    return Number(result.insertId);
  }

  async insertMedia(requestId, media, connection) {
    for (const [index, item] of media.entries()) {
      await exec(`INSERT INTO return_request_media
        (request_id, media_type, url, object_key, mime_type, size_bytes, sort_order)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [requestId, item.mediaType, item.url, item.objectKey, item.mimeType, item.sizeBytes, index], connection);
    }
  }

  async recordEvent({ requestId, actorId = null, actorRole, type, from = null, to = null, note = null, metadata = null }, connection) {
    await exec(`INSERT INTO return_request_events
      (request_id, actor_id, actor_role, event_type, previous_status, next_status, note, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [requestId, actorId, actorRole, type, from, to, note, metadata ? JSON.stringify(metadata) : null], connection);
  }

  async lockRequest(requestId, connection) {
    const [rows] = await exec(`${await this.getRequestDetailSelect(connection)} WHERE r.id = ? LIMIT 1 FOR UPDATE`, [requestId], connection);
    return rows[0] || null;
  }

  async lockOrder(orderId, connection) {
    const [rows] = await exec("SELECT id FROM orders WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE", [orderId], connection);
    return rows[0] || null;
  }

  async getRequest(requestId, connection = null) {
    const [rows] = await exec(`${await this.getRequestDetailSelect(connection)} WHERE r.id = ? LIMIT 1`, [requestId], connection);
    return rows[0] || null;
  }

  async getRequestDetailSelect(connection = null) {
    const hasExchangeOrderLink = await hasDatabaseColumn(
      (sql, params) => exec(sql, params, connection), "return_requests", "exchange_order_id"
    );
    if (!hasExchangeOrderLink) return REQUEST_DETAIL_SELECT;
    return REQUEST_DETAIL_SELECT.replace(
      "o.shipping_address, u.full_name",
      "o.shipping_address, r.exchange_order_id, eo.order_code AS exchange_order_code, eo.status AS exchange_order_status, u.full_name"
    ).replace(
      "JOIN users u ON u.id = r.customer_id",
      "LEFT JOIN orders eo ON eo.id = r.exchange_order_id JOIN users u ON u.id = r.customer_id"
    );
  }

  async listRequestItems(requestId, connection = null) {
    const [rows] = await exec(`SELECT ri.*, od.unit_price, od.total_price, od.quantity AS order_quantity,
        od.variant_id AS original_variant_id, p.thumbnail_url AS original_image
      FROM return_request_items ri LEFT JOIN order_details od ON od.id = ri.order_detail_id
      LEFT JOIN products p ON p.id = ri.product_id WHERE ri.request_id = ? ORDER BY ri.id`, [requestId], connection);
    return rows.map(mapRequestItem);
  }

  async listMedia(requestId, connection = null) {
    const [rows] = await exec("SELECT id, media_type, url, object_key, mime_type, size_bytes, sort_order, created_at FROM return_request_media WHERE request_id = ? ORDER BY sort_order, id", [requestId], connection);
    return rows.map((row) => ({ id: Number(row.id), mediaType: row.media_type, url: row.url, objectKey: row.object_key || null, mimeType: row.mime_type, sizeBytes: Number(row.size_bytes), sortOrder: Number(row.sort_order), createdAt: row.created_at }));
  }

  async listEvents(requestId, connection = null) {
    const [rows] = await exec(`SELECT e.*, COALESCE(u.full_name, u.email, 'Hệ thống') AS actor_name
      FROM return_request_events e LEFT JOIN users u ON u.id = e.actor_id
      WHERE e.request_id = ? ORDER BY e.created_at, e.id`, [requestId], connection);
    return rows.map((row) => ({ id: Number(row.id), actorId: row.actor_id ? Number(row.actor_id) : null, actorName: row.actor_name, actorRole: row.actor_role, type: row.event_type, from: row.previous_status, to: row.next_status, note: row.note, metadata: parseJson(row.metadata), createdAt: row.created_at }));
  }

  async listTasks(requestId, connection = null) {
    const [rows] = await exec(`SELECT t.*, COALESCE(u.full_name, u.email) AS shipper_name,
        CASE WHEN u.email LIKE 'shipper-ward-%@accounts.nlstore.invalid' THEN NULL ELSE u.phone END AS shipper_phone
      FROM return_logistics_tasks t LEFT JOIN users u ON u.id = t.shipper_id WHERE t.request_id = ? ORDER BY t.id`, [requestId], connection);
    return rows.map(mapTask);
  }

  async listRefunds(requestId, connection = null) {
    const [rows] = await exec(`SELECT rf.*, p.full_name AS prepared_by_name, c.full_name AS completed_by_name
      FROM return_refunds rf LEFT JOIN users p ON p.id = rf.prepared_by LEFT JOIN users c ON c.id = rf.completed_by
      WHERE rf.request_id = ? ORDER BY rf.created_at, rf.id`, [requestId], connection);
    return rows.map(mapRefund);
  }

  async getCustomerRequestList(orderId, customerId, connection = null) {
    const exchangeColumns = await this.getExchangeColumnSelects(connection);
    const exchangeOrderColumns = await this.getCustomerExchangeOrderColumns(connection);
    const [rows] = await exec(`SELECT r.id, r.request_code, r.request_type, r.status, r.reason_code, r.requested_at,
        r.received_at, r.inspected_at, r.resolved_at, ${exchangeColumns.exchange_due_amount}, ${exchangeColumns.exchange_surplus_amount},
        ${exchangeColumns.exchange_payment_status}, ${exchangeColumns.exchange_surplus_method}, ${exchangeColumns.exchange_surplus_status}, ${exchangeOrderColumns.columns},
        (SELECT COALESCE(SUM(amount),0) FROM return_refunds rf WHERE rf.request_id = r.id AND rf.status = 'completed') AS refunded_amount
      FROM return_requests r JOIN orders o ON o.id = r.order_id
      ${exchangeOrderColumns.join}
      WHERE r.order_id = ? AND r.customer_id = ? AND o.customer_id = ? ORDER BY r.created_at DESC, r.id DESC`, [orderId, customerId, customerId], connection);
    return rows.map((row) => ({ id: Number(row.id), requestCode: row.request_code, requestType: row.request_type, status: row.status, reasonCode: row.reason_code, requestedAt: row.requested_at, receivedAt: row.received_at, inspectedAt: row.inspected_at, resolvedAt: row.resolved_at, refundedAmount: Number(row.refunded_amount || 0), exchangeDueAmount: Number(row.exchange_due_amount || 0), exchangeSurplusAmount: Number(row.exchange_surplus_amount || 0), exchangePaymentStatus: row.exchange_payment_status, exchangeSurplusMethod: row.exchange_surplus_method, exchangeSurplusStatus: row.exchange_surplus_status, exchangeOrderId: row.exchange_order_id ? Number(row.exchange_order_id) : null, exchangeOrderCode: row.exchange_order_code || null, exchangeOrderStatus: row.exchange_order_status || null }));
  }

  async getCustomerRequests(customerId, connection = null) {
    const exchangeColumns = await this.getExchangeColumnSelects(connection);
    const exchangeOrderColumns = await this.getCustomerExchangeOrderColumns(connection);
    const [rows] = await exec(`SELECT r.id, r.order_id, r.request_code, r.request_type, r.status, r.reason_code, r.requested_at,
        r.received_at, r.inspected_at, r.resolved_at, ${exchangeColumns.exchange_due_amount}, ${exchangeColumns.exchange_surplus_amount},
        ${exchangeColumns.exchange_payment_status}, ${exchangeColumns.exchange_surplus_method}, ${exchangeColumns.exchange_surplus_status}, ${exchangeOrderColumns.columns},
        (SELECT COALESCE(SUM(amount),0) FROM return_refunds rf WHERE rf.request_id = r.id AND rf.status = 'completed') AS refunded_amount
      FROM return_requests r JOIN orders o ON o.id = r.order_id
      ${exchangeOrderColumns.join}
      WHERE r.customer_id = ? AND o.customer_id = ? AND o.deleted_at IS NULL
      ORDER BY r.created_at DESC, r.id DESC`, [customerId, customerId], connection);
    return rows.map((row) => ({ orderId: Number(row.order_id), id: Number(row.id), requestCode: row.request_code, requestType: row.request_type, status: row.status, reasonCode: row.reason_code, requestedAt: row.requested_at, receivedAt: row.received_at, inspectedAt: row.inspected_at, resolvedAt: row.resolved_at, refundedAmount: Number(row.refunded_amount || 0), exchangeDueAmount: Number(row.exchange_due_amount || 0), exchangeSurplusAmount: Number(row.exchange_surplus_amount || 0), exchangePaymentStatus: row.exchange_payment_status, exchangeSurplusMethod: row.exchange_surplus_method, exchangeSurplusStatus: row.exchange_surplus_status, exchangeOrderId: row.exchange_order_id ? Number(row.exchange_order_id) : null, exchangeOrderCode: row.exchange_order_code || null, exchangeOrderStatus: row.exchange_order_status || null }));
  }

  async getCustomerExchangeOrderColumns(connection = null) {
    const hasExchangeOrderLink = await hasDatabaseColumn(
      (sql, params) => exec(sql, params, connection), "return_requests", "exchange_order_id"
    );
    return hasExchangeOrderLink
      ? { columns: "r.exchange_order_id, eo.order_code AS exchange_order_code, eo.status AS exchange_order_status", join: "LEFT JOIN orders eo ON eo.id = r.exchange_order_id" }
      : { columns: "NULL AS exchange_order_id, NULL AS exchange_order_code, NULL AS exchange_order_status", join: "" };
  }

  async listAdmin({ page, limit, search, status, requestType }) {
    const where = [];
    const params = [];
    if (status && status !== "all") { where.push("r.status = ?"); params.push(status); }
    if (requestType && requestType !== "all") { where.push("r.request_type = ?"); params.push(requestType); }
    if (search) { const like = `%${search}%`; where.push("(r.request_code LIKE ? OR o.order_code LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)"); params.push(like, like, like, like); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const joins = "FROM return_requests r JOIN orders o ON o.id = r.order_id";
    const [[counts], [rows]] = await Promise.all([
      exec(`SELECT COUNT(*) AS total ${joins} ${whereSql}`, params),
      exec(`SELECT r.id, r.request_code, r.order_id, r.request_type, r.status, r.reason_code, r.requested_at,
        o.order_code, o.customer_name, o.customer_phone, o.payment_status,
        (SELECT COUNT(*) FROM return_request_items ri WHERE ri.request_id = r.id) AS item_count,
        (SELECT shipper_id FROM return_logistics_tasks t WHERE t.request_id = r.id AND t.task_type = 'pickup' LIMIT 1) AS shipper_id,
        (SELECT COALESCE(SUM(amount),0) FROM return_refunds rf WHERE rf.request_id = r.id AND rf.status = 'completed') AS refunded_amount
        ${joins} ${whereSql} ORDER BY r.requested_at DESC, r.id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params)
    ]);
    return { items: rows.map((row) => ({ id: Number(row.id), requestCode: row.request_code, orderId: Number(row.order_id), orderCode: row.order_code, customerName: row.customer_name, customerPhone: row.customer_phone, requestType: row.request_type, status: row.status, reasonCode: row.reason_code, requestedAt: row.requested_at, itemCount: Number(row.item_count || 0), shipperId: row.shipper_id ? Number(row.shipper_id) : null, paymentStatus: row.payment_status, refundedAmount: Number(row.refunded_amount || 0) })), totalItems: Number(counts[0]?.total || 0) };
  }

  async dashboard() {
    const [rows] = await exec(`SELECT COUNT(*) AS total,
      SUM(status = 'requested') AS requested,
      SUM(status IN ('approved','pickup_assigned','pickup_accepted','pickup_in_progress','awaiting_warehouse','exchange_delivery_assigned','exchange_delivery_in_progress','exchange_delivery_failed')) AS in_progress,
      SUM(status IN ('inspected','refund_prepared')) AS awaiting_resolution,
      SUM(status = 'resolved') AS resolved,
      SUM(status = 'rejected') AS rejected
      FROM return_requests`);
    const [refunds] = await exec(`SELECT COALESCE(SUM(CASE WHEN status = 'completed' THEN amount ELSE 0 END),0) AS completed_amount,
      COALESCE(SUM(CASE WHEN status = 'prepared' THEN amount ELSE 0 END),0) AS prepared_amount FROM return_refunds`);
    return { ...(rows[0] || {}), total: Number(rows[0]?.total || 0), requested: Number(rows[0]?.requested || 0), inProgress: Number(rows[0]?.in_progress || 0), awaitingResolution: Number(rows[0]?.awaiting_resolution || 0), resolved: Number(rows[0]?.resolved || 0), rejected: Number(rows[0]?.rejected || 0), completedRefundAmount: Number(refunds[0]?.completed_amount || 0), preparedRefundAmount: Number(refunds[0]?.prepared_amount || 0) };
  }

  async updateRequestStatus(requestId, from, to, actorId, note, connection) {
    await exec(`UPDATE return_requests SET status = ?, reviewed_by = COALESCE(?, reviewed_by),
      reviewed_at = CASE WHEN ? IN ('approved','rejected') THEN CURRENT_TIMESTAMP ELSE reviewed_at END,
      received_at = CASE WHEN ? = 'inspected' THEN CURRENT_TIMESTAMP ELSE received_at END,
      inspected_at = CASE WHEN ? = 'inspected' THEN CURRENT_TIMESTAMP ELSE inspected_at END,
      resolved_at = CASE WHEN ? = 'resolved' THEN CURRENT_TIMESTAMP ELSE resolved_at END,
      admin_note = COALESCE(?, admin_note), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [to, actorId || null, to, to, to, to, note || null, requestId], connection);
    await this.recordEvent({ requestId, actorId, actorRole: "ADMIN", type: to, from, to, note }, connection);
  }

  async updateApprovedQuantity(itemId, quantity, connection) {
    await exec("UPDATE return_request_items SET quantity_approved = ? WHERE id = ?", [quantity, itemId], connection);
  }

  async updateInspection(itemId, received, restockable, connection) {
    await exec("UPDATE return_request_items SET quantity_received = ?, quantity_restockable = ? WHERE id = ?", [received, restockable, itemId], connection);
  }

  async updateExchangeSettlement(requestId, { dueAmount, surplusAmount, paymentStatus, surplusStatus }, connection) {
    await exec(`UPDATE return_requests SET exchange_due_amount = ?, exchange_surplus_amount = ?,
      exchange_payment_status = ?, exchange_surplus_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [dueAmount, surplusAmount, paymentStatus, surplusStatus, requestId], connection);
  }

  async confirmExchangePayment(requestId, { reference, actorId }, connection) {
    await exec(`UPDATE return_requests SET exchange_payment_status = 'paid', exchange_payment_reference = ?,
      exchange_payment_confirmed_by = ?, exchange_payment_confirmed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`, [reference, actorId, requestId], connection);
  }

  async updateExchangeSurplusStatus(requestId, status, connection) {
    await exec("UPDATE return_requests SET exchange_surplus_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, requestId], connection);
  }

  async getActiveShipper(shipperId, connection) {
    const [rows] = await exec(`SELECT u.id, u.full_name, u.email, u.phone, sp.service_area FROM users u
      JOIN shipper_profiles sp ON sp.user_id = u.id WHERE u.id = ? AND u.role = 'SHIPPER' AND u.status = 'active' AND sp.is_available = 1 LIMIT 1`, [shipperId], connection);
    return rows[0] || null;
  }

  async listActiveShippers({ limit = 100, wardCode = "", provinceCode = "" } = {}) {
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 250);
    const safeWardCode = /^\d{1,16}$/.test(String(wardCode)) ? String(wardCode) : "";
    const safeProvinceCode = /^\d{1,16}$/.test(String(provinceCode)) ? String(provinceCode) : "";
    const matchOrder = [];
    const matchParams = [];
    if (safeWardCode) {
      matchOrder.push(`WHEN EXISTS (SELECT 1 FROM shipper_service_areas matched
        WHERE matched.shipper_id = u.id AND matched.region_level = 'ward' AND matched.region_code = ?${safeProvinceCode ? " AND matched.province_code = ?" : ""}) THEN 0`);
      matchParams.push(safeWardCode);
      if (safeProvinceCode) matchParams.push(safeProvinceCode);
    }
    if (safeProvinceCode) {
      matchOrder.push(`WHEN EXISTS (SELECT 1 FROM shipper_service_areas matched
        WHERE matched.shipper_id = u.id AND matched.region_level = 'province' AND matched.region_code = ?) THEN 1`);
      matchParams.push(safeProvinceCode);
    }
    const areaOrder = matchOrder.length ? `CASE ${matchOrder.join(" ")} ELSE 2 END, ` : "";
    const [rows] = await exec(`SELECT u.id, u.full_name, u.email, u.phone, sp.service_area,
        (SELECT COUNT(*) FROM return_logistics_tasks t WHERE t.shipper_id = u.id AND t.status IN ('assigned','accepted','picked_up','returning')) AS active_shipments
      FROM users u JOIN shipper_profiles sp ON sp.user_id = u.id
      WHERE u.role = 'SHIPPER' AND u.status = 'active' AND u.deleted_at IS NULL AND sp.is_available = 1
      ORDER BY ${areaOrder}u.full_name, u.id LIMIT ${safeLimit}`, matchParams);
    if (!rows.length) return [];
    const ids = rows.map((row) => Number(row.id));
    const [areas] = await exec(`SELECT shipper_id, region_level, region_code, province_code, region_name, province_name
      FROM shipper_service_areas WHERE shipper_id IN (${ids.map(() => "?").join(",")})
      ORDER BY province_name, region_level, region_name`, ids);
    const areasByShipper = new Map(ids.map((id) => [id, []]));
    for (const area of areas) areasByShipper.get(Number(area.shipper_id))?.push({
      regionLevel: area.region_level, regionCode: String(area.region_code), provinceCode: String(area.province_code),
      regionName: area.region_name, provinceName: area.province_name
    });
    return rows.map((row) => ({
      id: Number(row.id), name: row.full_name || row.email, fullName: row.full_name || row.email,
      email: row.email, phone: row.phone || null, serviceArea: row.service_area || "",
      activeShipments: Number(row.active_shipments || 0),
      serviceAreas: areasByShipper.get(Number(row.id)) || []
    }));
  }

  async createOrReassignTask(requestId, type, shipperId, assignedBy, connection) {
    const [existing] = await exec("SELECT * FROM return_logistics_tasks WHERE request_id = ? AND task_type = ? LIMIT 1 FOR UPDATE", [requestId, type], connection);
    if (existing[0]) {
      const task = existing[0];
      await exec(`UPDATE return_logistics_tasks SET shipper_id = ?, status = 'assigned', attempt_count = attempt_count + 1,
        failure_reason = NULL,
        proof_image_url = NULL, assigned_by = ?, assigned_at = CURRENT_TIMESTAMP, accepted_at = NULL,
        picked_up_at = NULL, delivered_at = NULL, returned_at = NULL, inventory_issued_at = NULL,
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [shipperId, assignedBy, task.id], connection);
      return Number(task.id);
    }
    const [result] = await exec(`INSERT INTO return_logistics_tasks (request_id, task_type, shipper_id, status, assigned_by)
      VALUES (?, ?, ?, 'assigned', ?)`, [requestId, type, shipperId, assignedBy], connection);
    return Number(result.insertId);
  }

  async ensureUnassignedExchangeDeliveryTask(requestId, createdBy, connection) {
    const [existing] = await exec(
      "SELECT id FROM return_logistics_tasks WHERE request_id = ? AND task_type = 'exchange_delivery' LIMIT 1 FOR UPDATE",
      [requestId], connection
    );
    if (existing[0]) return { taskId: Number(existing[0].id), created: false };
    const [result] = await exec(`INSERT INTO return_logistics_tasks
      (request_id, task_type, shipper_id, status, attempt_count, assigned_by)
      VALUES (?, 'exchange_delivery', NULL, 'unassigned', 0, ?)`, [requestId, createdBy || null], connection);
    return { taskId: Number(result.insertId), created: true };
  }

  async ensureExchangeChildOrder(request, item, actorId, connection) {
    const hasOrderKind = await hasDatabaseColumn((sql, params) => exec(sql, params, connection), "orders", "order_kind");
    const hasParentOrder = await hasDatabaseColumn((sql, params) => exec(sql, params, connection), "orders", "parent_order_id");
    const hasReturnLink = await hasDatabaseColumn((sql, params) => exec(sql, params, connection), "orders", "exchange_return_request_id");
    const hasRequestLink = await hasDatabaseColumn((sql, params) => exec(sql, params, connection), "return_requests", "exchange_order_id");
    if (!hasOrderKind || !hasParentOrder || !hasReturnLink || !hasRequestLink) {
      throw new AppError("Cơ sở dữ liệu chưa có cấu trúc đơn đổi hàng. Vui lòng áp dụng migration exchange child orders rồi thử lại.", 503, "EXCHANGE_ORDER_SCHEMA_UNAVAILABLE");
    }

    const [existingRows] = await exec(
      "SELECT id, order_code, status FROM orders WHERE exchange_return_request_id = ? LIMIT 1 FOR UPDATE",
      [request.id], connection
    );
    if (existingRows[0]) {
      await exec("UPDATE return_requests SET exchange_order_id = ? WHERE id = ? AND exchange_order_id IS NULL", [existingRows[0].id, request.id], connection);
      return { id: Number(existingRows[0].id), orderCode: existingRows[0].order_code, status: existingRows[0].status, created: false };
    }

    const quantity = Number(item.quantity_received || 0);
    const productId = Number(item.replacement_product_id || 0);
    const variantId = item.replacement_variant_id ? Number(item.replacement_variant_id) : null;
    const unitPrice = Number(item.replacement_unit_price_snapshot || 0);
    const dueAmount = Math.max(0, Math.round(Number(request.exchange_due_amount || 0)));
    if (!quantity || !productId || !(unitPrice > 0)) throw new AppError("Sản phẩm đổi hoặc số lượng nhận chưa hợp lệ để tạo đơn đổi.", 409, "EXCHANGE_ORDER_ITEM_INVALID");
    if (dueAmount > 0 && request.exchange_payment_status !== "paid") throw new AppError("Cần xác nhận thanh toán phần chênh lệch trước khi tạo đơn đổi.", 409, "EXCHANGE_PAYMENT_REQUIRED", { amountDue: dueAmount });

    const [productRows] = await exec(`SELECT p.thumbnail_url, p.cost_price, pv.cost_price AS variant_cost
      FROM products p LEFT JOIN product_variants pv ON pv.id = ? AND pv.product_id = p.id AND pv.deleted_at IS NULL
      WHERE p.id = ? LIMIT 1`, [variantId, productId], connection);
    const product = productRows[0];
    if (!product) throw new AppError("Không tìm thấy sản phẩm thay thế trong cơ sở dữ liệu.", 409, "EXCHANGE_PRODUCT_UNAVAILABLE");

    const replacementValue = Math.round(unitPrice * quantity);
    const appliedCredit = Math.max(0, Math.min(replacementValue, replacementValue - dueAmount));
    const orderCode = `EX-${request.request_code}`;
    const paymentMethod = dueAmount > 0
      ? (request.exchange_payment_method || request.payment_method || "bank_transfer")
      : (request.payment_method || "bank_transfer");
    const note = `Đơn đổi từ ${request.order_code} · yêu cầu ${request.request_code}. Giá trị hàng đổi ${replacementValue}đ, đã bù trừ ${appliedCredit}đ từ đơn gốc; khách thanh toán thêm ${dueAmount}đ${request.exchange_payment_reference ? ` · giao dịch ${request.exchange_payment_reference}` : ""}.`;
    const [orderResult] = await exec(`INSERT INTO orders
      (order_code, order_kind, parent_order_id, exchange_return_request_id, customer_id, customer_name,
       customer_email, customer_phone, shipping_address, status, payment_status, payment_method,
       subtotal, discount_total, shipping_fee, tax_total, grand_total, paid_amount, note)
      VALUES (?, 'exchange', ?, ?, ?, ?, ?, ?, ?, 'confirmed', 'paid', ?, ?, ?, 0, 0, ?, ?, ?)`,
    [orderCode, request.order_id, request.id, request.customer_id, request.customer_name, request.customer_email,
      request.customer_phone, serializeJson(request.shipping_address), paymentMethod, replacementValue, appliedCredit,
      dueAmount, dueAmount, note], connection);
    const exchangeOrderId = Number(orderResult.insertId);

    await exec(`INSERT INTO order_details
      (order_id, product_id, product_name, product_sku, product_image_url, variant_id, size, color,
       quantity, unit_price, unit_cost_snapshot, discount_amount, total_price)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [exchangeOrderId, productId, item.replacement_name_snapshot, item.replacement_sku_snapshot,
      product.thumbnail_url || null, variantId, item.replacement_size_snapshot || null,
      item.replacement_color_snapshot || null, quantity, unitPrice,
      product.variant_cost == null ? product.cost_price : product.variant_cost, appliedCredit, dueAmount], connection);
    if (dueAmount > 0) {
      await exec(`INSERT INTO order_transactions
        (order_id, transaction_code, provider, method, amount, status, paid_at, metadata)
        VALUES (?, ?, 'manual', ?, ?, 'paid', CURRENT_TIMESTAMP, ?)`,
      [exchangeOrderId, `EX-${request.request_code}`, paymentMethod, dueAmount, JSON.stringify({
        source: "exchange_return", returnRequestId: Number(request.id), reference: request.exchange_payment_reference || null
      })], connection);
    }
    await exec(`INSERT INTO order_histories (order_id, status, note, changed_by)
      VALUES (?, 'confirmed', ?, ?)`, [exchangeOrderId, "Đơn đổi đã được tạo; chờ cửa hàng phân công giao sản phẩm thay thế.", actorId || null], connection);
    await exec("UPDATE return_requests SET exchange_order_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [exchangeOrderId, request.id], connection);
    return { id: exchangeOrderId, orderCode, status: "confirmed", created: true };
  }

  async updateExchangeChildOrderStatus(orderId, status, note, actorId, connection) {
    if (!orderId) return false;
    const [rows] = await exec("SELECT status FROM orders WHERE id = ? AND order_kind = 'exchange' LIMIT 1 FOR UPDATE", [orderId], connection);
    if (!rows[0] || String(rows[0].status) === String(status)) return false;
    await exec("UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, orderId], connection);
    await exec("INSERT INTO order_histories (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)", [orderId, status, note, actorId || null], connection);
    return true;
  }

  async lockTask(taskId, connection) {
    const [rows] = await exec(`SELECT t.*, r.order_id, r.request_code, r.request_type, r.status AS request_status,
        o.order_code, o.customer_name, o.customer_phone, o.shipping_address, o.payment_method
      FROM return_logistics_tasks t JOIN return_requests r ON r.id = t.request_id JOIN orders o ON o.id = r.order_id
      WHERE t.id = ? LIMIT 1 FOR UPDATE`, [taskId], connection);
    return rows[0] || null;
  }

  async insertTaskEvent({ taskId, requestId, actorId, actorRole, type, from, to, note, metadata }, connection) {
    await exec(`INSERT INTO return_logistics_events
      (task_id, request_id, actor_id, actor_role, event_type, previous_status, next_status, note, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [taskId, requestId, actorId || null, actorRole, type, from || null, to || null, note || null, metadata ? JSON.stringify(metadata) : null], connection);
  }

  async recordTaskAssignment(requestId, taskId, actorId, actorRole, note, connection) {
    await this.insertTaskEvent({ taskId, requestId, actorId, actorRole, type: "assigned", to: "assigned", note }, connection);
  }

  async listShipperTasks(shipperId) {
    const [rows] = await exec(`SELECT t.*, r.request_code, r.request_type, r.status AS request_status, r.reason_code,
        r.customer_note, r.admin_note, o.order_code, o.customer_name, o.customer_phone, o.shipping_address,
        o.payment_method, o.payment_status
      FROM return_logistics_tasks t JOIN return_requests r ON r.id = t.request_id JOIN orders o ON o.id = r.order_id
      WHERE t.shipper_id = ? ORDER BY FIELD(t.status,'assigned','accepted','picked_up','failed','returning','returned_to_store','delivered','returned'), t.updated_at DESC, t.id DESC`, [shipperId]);
    const tasks = rows.map(mapTaskWithOrder);
    for (const task of tasks) task.items = await this.listRequestItems(task.requestId);
    return tasks;
  }

  async updateTask(taskId, status, reason, proofUrl, connection) {
    const timestamps = { accepted: "accepted_at", picked_up: "picked_up_at", delivered: "delivered_at", returned_to_store: "returned_at" };
    const field = timestamps[status];
    const fieldSql = field ? `, ${field} = CURRENT_TIMESTAMP` : "";
    await exec(`UPDATE return_logistics_tasks SET status = ?, failure_reason = ?, proof_image_url = COALESCE(?, proof_image_url)${fieldSql}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [status, status === "failed" ? reason : null, proofUrl || null, taskId], connection);
  }

  async updateRequestStatusForShipper(requestId, status, connection) {
    await exec("UPDATE return_requests SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, requestId], connection);
  }

  async getRequestItemsForUpdate(requestId, connection) {
    const [rows] = await exec(`SELECT ri.*, od.order_id, od.unit_price, od.total_price, od.quantity AS order_quantity,
        od.variant_id AS original_variant_id, od.size, od.color
      FROM return_request_items ri JOIN order_details od ON od.id = ri.order_detail_id
      WHERE ri.request_id = ? ORDER BY ri.id FOR UPDATE`, [requestId], connection);
    return rows;
  }

  async sumCompletedRefunds(orderId, connection) {
    // Use a current locking read so a transaction waiting on the order lock
    // sees refunds committed while it waited, even under REPEATABLE READ.
    const [rows] = await exec(`SELECT rf.amount FROM return_refunds rf
      JOIN return_requests r ON r.id = rf.request_id WHERE r.order_id = ? AND rf.status = 'completed' FOR UPDATE`, [orderId], connection);
    return rows.reduce((total, row) => total + Number(row.amount || 0), 0);
  }

  async sumPreparedRefunds(orderId, connection) {
    const [rows] = await exec(`SELECT COALESCE(SUM(rf.amount),0) AS total FROM return_refunds rf
      JOIN return_requests r ON r.id = rf.request_id WHERE r.order_id = ? AND rf.status = 'prepared'`, [orderId], connection);
    return Number(rows[0]?.total || 0);
  }

  async createRefund({ requestId, amount, method, note, idempotencyKey, actorId }, connection) {
    const [result] = await exec(`INSERT INTO return_refunds (request_id, amount, method, status, note, idempotency_key, prepared_by)
      VALUES (?, ?, ?, 'prepared', ?, ?, ?)`, [requestId, amount, method, note || null, idempotencyKey, actorId], connection);
    return Number(result.insertId);
  }

  async findRefundForUpdate(refundId, connection) {
    const exchangeColumns = await this.getExchangeColumnSelects(connection, ["exchange_surplus_status"]);
    const [rows] = await exec(`SELECT rf.*, r.order_id, r.status AS request_status, r.request_type, ${exchangeColumns.exchange_surplus_status},
        o.payment_status, o.paid_amount
      FROM return_refunds rf JOIN return_requests r ON r.id = rf.request_id JOIN orders o ON o.id = r.order_id
      WHERE rf.id = ? LIMIT 1 FOR UPDATE`, [refundId], connection);
    return rows[0] || null;
  }

  async getRefund(refundId, connection = null) {
    const [rows] = await exec(`SELECT rf.id, rf.request_id, r.order_id, rf.status, rf.transaction_reference
      FROM return_refunds rf JOIN return_requests r ON r.id = rf.request_id WHERE rf.id = ? LIMIT 1`, [refundId], connection);
    return rows[0] || null;
  }

  async updateRefundCompleted(refundId, { reference, proofUrl, proofObjectKey, actorId }, connection) {
    await exec(`UPDATE return_refunds SET status = 'completed', transaction_reference = ?, proof_url = ?,
      proof_object_key = ?, completed_by = ?, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'prepared'`, [reference, proofUrl, proofObjectKey, actorId, refundId], connection);
  }

  async updateRefundOrderPayment(orderId, paymentStatus, actorId, note, connection) {
    await exec("UPDATE orders SET payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [paymentStatus, orderId], connection);
    const [transactions] = await exec(`SELECT id, status FROM payment_transactions WHERE order_id = ?
      AND LOWER(status) IN ('paid','success','succeeded','completed','refunded','partially_refunded') ORDER BY id DESC`, [orderId], connection);
    for (const transaction of transactions) {
      if (paymentStatus === "refunded") await exec("UPDATE payment_transactions SET status = 'refunded', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [transaction.id], connection);
      await exec("INSERT INTO payment_histories (transaction_id, status, note, changed_by) VALUES (?, ?, ?, ?)",
        [transaction.id, paymentStatus === "refunded" ? "refunded" : "partially_refunded", note, actorId || null], connection);
    }
  }

  async markInventoryIssued(taskId, connection) {
    await exec("UPDATE return_logistics_tasks SET inventory_issued_at = CURRENT_TIMESTAMP WHERE id = ? AND inventory_issued_at IS NULL", [taskId], connection);
  }

  async clearInventoryIssued(taskId, connection) {
    await exec("UPDATE return_logistics_tasks SET inventory_issued_at = NULL WHERE id = ?", [taskId], connection);
  }

  async updateTaskStockReturn(taskId, status, connection) {
    await exec("UPDATE return_logistics_tasks SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, taskId], connection);
  }
}

function mapRequestItem(row) {
  return {
    id: Number(row.id), orderDetailId: Number(row.order_detail_id), productId: row.product_id ? Number(row.product_id) : null,
    productName: row.product_name_snapshot, productSku: row.sku_snapshot || null, size: row.size_snapshot || null,
    color: row.color_snapshot || null, quantityRequested: Number(row.quantity_requested || 0),
    quantityApproved: Number(row.quantity_approved || 0), quantityReceived: Number(row.quantity_received || 0),
    quantityRestockable: Number(row.quantity_restockable || 0), unitPrice: Number(row.unit_price || 0),
    totalPrice: Number(row.total_price || 0), orderQuantity: Number(row.order_quantity || 0),
    replacementProductId: row.replacement_product_id ? Number(row.replacement_product_id) : null,
    replacementVariantId: row.replacement_variant_id ? Number(row.replacement_variant_id) : null,
    replacementName: row.replacement_name_snapshot || null, replacementSku: row.replacement_sku_snapshot || null,
    replacementSize: row.replacement_size_snapshot || null, replacementColor: row.replacement_color_snapshot || null,
    replacementUnitPrice: Number(row.replacement_unit_price_snapshot || 0),
    originalVariantId: row.original_variant_id || null, imageUrl: row.original_image || null
  };
}

function mapTask(row) {
  return { id: Number(row.id), requestId: Number(row.request_id), taskType: row.task_type, shipperId: row.shipper_id ? Number(row.shipper_id) : null, shipperName: row.shipper_name || null, shipperPhone: row.shipper_phone || null, status: row.status, failureReason: row.failure_reason || null, proofImageUrl: row.proof_image_url || null, inventoryIssuedAt: row.inventory_issued_at || null, assignedAt: row.assigned_at, acceptedAt: row.accepted_at, pickedUpAt: row.picked_up_at, deliveredAt: row.delivered_at, returnedAt: row.returned_at, updatedAt: row.updated_at };
}

function mapTaskWithOrder(row) {
  return { ...mapTask(row), requestCode: row.request_code, requestType: row.request_type, requestStatus: row.request_status, reasonCode: row.reason_code, customerNote: row.customer_note, adminNote: row.admin_note, orderCode: row.order_code, customerName: row.customer_name, customerPhone: row.customer_phone, shippingAddress: parseJson(row.shipping_address), paymentMethod: row.payment_method, paymentStatus: row.payment_status };
}

function mapRefund(row) {
  return { id: Number(row.id), requestId: Number(row.request_id), amount: Number(row.amount || 0), method: row.method, status: row.status, transactionReference: row.transaction_reference || null, proofUrl: row.proof_url || null, proofObjectKey: row.proof_object_key || null, note: row.note || null, preparedBy: row.prepared_by ? Number(row.prepared_by) : null, preparedByName: row.prepared_by_name || null, completedBy: row.completed_by ? Number(row.completed_by) : null, completedByName: row.completed_by_name || null, preparedAt: row.prepared_at, completedAt: row.completed_at };
}

function parseJson(value) { if (!value) return null; if (typeof value === "object") return value; try { return JSON.parse(value); } catch { return null; } }
function serializeJson(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try { JSON.parse(value); return value; } catch { return JSON.stringify(value); }
  }
  return JSON.stringify(value);
}

function effectivePrice(row, product = null) {
  const sale = Number(row?.sale_price || 0);
  const price = Number(row?.price || 0);
  const productSale = Number(product?.sale_price || 0);
  const productPrice = Number(product?.price || 0);
  return sale > 0 ? sale : price > 0 ? price : productSale > 0 ? productSale : productPrice;
}
