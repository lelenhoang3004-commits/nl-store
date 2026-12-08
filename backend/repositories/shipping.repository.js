import { BaseRepository } from "./base.repository.js";
import { AppError } from "../utils/app-error.util.js";
import { hasDatabaseColumn, selectOptionalColumn } from "../utils/schema-capability.util.js";

export class ShippingRepository extends BaseRepository {
  async createShipperAccount({ email, fullName, phone, passwordHash, vehicleType, vehiclePlate, serviceArea, serviceAreas }, connection) {
    const [userResult] = await connection.execute(
      `INSERT INTO users (email, full_name, phone, password_hash, role, permissions, status)
       VALUES (?, ?, ?, ?, 'SHIPPER', JSON_ARRAY(), 'active')`, [email, fullName, phone, passwordHash]
    );
    const id = Number(userResult.insertId);
    await connection.execute(
      `INSERT INTO shipper_profiles (user_id, vehicle_type, vehicle_plate, service_area, is_available) VALUES (?, ?, ?, ?, 1)`, [id, vehicleType, vehiclePlate, serviceArea]
    );
    if (serviceAreas?.length) await this.replaceShipperServiceAreas(id, serviceAreas, connection);
    return id;
  }

  async listShippers({ page = 1, limit = 20, search = "", status = "all", wardCode = "", provinceCode = "" } = {}) {
    const conditions = ["u.role = 'SHIPPER'", "u.deleted_at IS NULL"];
    const params = [];
    if (search) {
      conditions.push("(u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR sp.vehicle_plate LIKE ? OR sp.service_area LIKE ? OR EXISTS (SELECT 1 FROM shipper_service_areas area WHERE area.shipper_id = u.id AND (area.region_name LIKE ? OR area.province_name LIKE ?)))");
      const term = `%${search}%`; params.push(term, term, term, term, term, term, term);
    }
    if (wardCode && provinceCode) {
      conditions.push(`EXISTS (
        SELECT 1 FROM shipper_service_areas matched_area
        WHERE matched_area.shipper_id = u.id AND (
          (matched_area.region_level = 'ward' AND matched_area.region_code = ? AND matched_area.province_code = ?)
          OR (matched_area.region_level = 'province' AND matched_area.region_code = ?)
        )
      )`);
      params.push(wardCode, provinceCode, provinceCode);
    } else if (wardCode) {
      conditions.push("EXISTS (SELECT 1 FROM shipper_service_areas matched_area WHERE matched_area.shipper_id = u.id AND matched_area.region_level = 'ward' AND matched_area.region_code = ?)");
      params.push(wardCode);
    } else if (provinceCode) {
      conditions.push(`EXISTS (
        SELECT 1 FROM shipper_service_areas matched_area
        WHERE matched_area.shipper_id = u.id AND (
          (matched_area.region_level = 'ward' AND matched_area.province_code = ?)
          OR (matched_area.region_level = 'province' AND matched_area.region_code = ?)
        )
      )`);
      params.push(provinceCode, provinceCode);
    }
    if (status === "active") conditions.push("u.status = 'active'");
    if (status === "inactive") conditions.push("u.status <> 'active'");
    const whereSql = `WHERE ${conditions.join(" AND ")}`;
    const [countRows] = await this.client.getPool().execute(`SELECT COUNT(*) AS total FROM users u LEFT JOIN shipper_profiles sp ON sp.user_id = u.id ${whereSql}`, params);
    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const [rows] = await this.client.getPool().execute(
      `SELECT u.id, u.full_name, u.email, u.phone, u.status, sp.vehicle_type, sp.vehicle_plate, sp.service_area, sp.is_available,
         (SELECT COUNT(*) FROM shipments s WHERE s.shipper_id = u.id AND s.status IN ('assigned','accepted','picked_up','in_transit','failed','returning')) AS active_shipments,
         (SELECT COUNT(*) FROM shipment_events e WHERE e.actor_id = u.id AND e.next_status = 'delivered') AS delivered_count,
         (SELECT COUNT(*) FROM shipment_events e WHERE e.actor_id = u.id AND e.next_status = 'failed') AS failed_count
       FROM users u LEFT JOIN shipper_profiles sp ON sp.user_id = u.id ${whereSql}
       ORDER BY u.status ASC, u.full_name ASC LIMIT ${safeLimit} OFFSET ${(safePage - 1) * safeLimit}`,
      params
    );
    const items = rows.map(mapShipper);
    await this.attachShipperServiceAreas(items, this.client.getPool());
    return { items, totalItems: Number(countRows[0]?.total || 0), page: safePage, limit: safeLimit };
  }

  async findShipperById(id, connection = null, forUpdate = false) {
    const executor = connection || this.client.getPool();
    const [rows] = await executor.execute(
      `SELECT u.id, u.full_name, u.email, u.phone, u.status, sp.vehicle_type, sp.vehicle_plate, sp.service_area, sp.is_available,
        (SELECT COUNT(*) FROM shipments s WHERE s.shipper_id = u.id AND s.status IN ('assigned','accepted','picked_up','in_transit','failed','returning')) AS active_shipments
       FROM users u LEFT JOIN shipper_profiles sp ON sp.user_id = u.id
       WHERE u.id = ? AND u.role = 'SHIPPER' AND u.deleted_at IS NULL LIMIT 1 ${forUpdate ? "FOR UPDATE" : ""}`, [id]
    );
    if (!rows[0]) return null;
    const shipper = mapShipper(rows[0]);
    await this.attachShipperServiceAreas([shipper], executor);
    return shipper;
  }

  async findShipmentForUpdateRead(shipmentId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT sh.id AS shipment_id, sh.order_id, sh.shipper_id, sh.status, sh.failure_reason, sh.attempt_count,
        (SELECT COUNT(*) FROM shipment_events fe WHERE fe.shipment_id = sh.id AND fe.event_type = 'failed') AS failed_attempts,
        sh.assigned_at, sh.updated_at, sh.estimated_delivery_days, sh.estimated_delivery_date, o.order_code, o.status AS order_status, o.payment_status, o.payment_method,
        o.grand_total, o.customer_name, o.customer_phone, o.shipping_address, u.full_name AS shipper_name
       FROM shipments sh JOIN orders o ON o.id = sh.order_id LEFT JOIN users u ON u.id = sh.shipper_id
       WHERE sh.id = ? AND o.deleted_at IS NULL LIMIT 1`, [shipmentId]
    );
    return rows[0] ? { ...rows[0], id: Number(rows[0].shipment_id), orderId: Number(rows[0].order_id), shipperId: rows[0].shipper_id ? Number(rows[0].shipper_id) : null, status: rows[0].status, events: await this.listShipmentEvents(shipmentId) } : null;
  }

  async updateShipper(id, payload, connection) {
    const [result] = await connection.execute(
      `UPDATE users SET full_name = ?, phone = ?, status = ?, password_hash = COALESCE(?, password_hash),
       auth_version = auth_version + IF(?, 1, 0),
       refresh_token_hash = IF(?, NULL, refresh_token_hash), refresh_token_expires_at = IF(?, NULL, refresh_token_expires_at),
       updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND role = 'SHIPPER' AND deleted_at IS NULL`,
      [payload.fullName, payload.phone, payload.status, payload.passwordHash || null, payload.passwordHash ? 1 : 0, payload.passwordHash ? 1 : 0, payload.passwordHash ? 1 : 0, id]
    );
    if (Number(result.affectedRows || 0) !== 1) return false;
    await connection.execute(
      `UPDATE shipper_profiles SET vehicle_type = ?, vehicle_plate = ?, service_area = IF(?, ?, service_area), is_available = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
      [payload.vehicleType, payload.vehiclePlate, payload.serviceAreaProvided ? 1 : 0, payload.serviceArea, payload.isAvailable ? 1 : 0, id]
    );
    if (payload.serviceAreasProvided) await this.replaceShipperServiceAreas(id, payload.serviceAreas, connection);
    return true;
  }

  async replaceShipperServiceAreas(shipperId, serviceAreas, connection) {
    await connection.execute("DELETE FROM shipper_service_areas WHERE shipper_id = ?", [shipperId]);
    const items = Array.isArray(serviceAreas) ? serviceAreas : [];
    for (let offset = 0; offset < items.length; offset += 500) {
      const batch = items.slice(offset, offset + 500);
      const values = batch.map(() => "(?, ?, ?, ?, ?, ?)").join(", ");
      const params = batch.flatMap((area) => [shipperId, area.regionLevel, area.regionCode, area.provinceCode, area.regionName, area.provinceName]);
      await connection.execute(
        `INSERT INTO shipper_service_areas (shipper_id, region_level, region_code, province_code, region_name, province_name) VALUES ${values}`,
        params
      );
    }
  }

  async attachShipperServiceAreas(shippers, executor) {
    if (!shippers.length) return;
    const ids = shippers.map((shipper) => shipper.id);
    const placeholders = ids.map(() => "?").join(", ");
    const [rows] = await executor.execute(
      `SELECT shipper_id, region_level, region_code, province_code, region_name, province_name
       FROM shipper_service_areas WHERE shipper_id IN (${placeholders})
       ORDER BY province_name, region_level, region_name`, ids
    );
    const byShipper = new Map(shippers.map((shipper) => [shipper.id, []]));
    for (const row of rows) byShipper.get(Number(row.shipper_id))?.push(mapShipperServiceArea(row));
    for (const shipper of shippers) shipper.serviceAreas = byShipper.get(shipper.id) || [];
  }

  async listAdminShipments({ page = 1, limit = 20, search = "", status = "all", shipperId = null } = {}) {
    const conditions = ["o.deleted_at IS NULL", "(sh.id IS NOT NULL OR o.status IN ('confirmed','processing','shipping'))"];
    const params = [];
    if (await hasDatabaseColumn((sql, values) => this.client.getPool().execute(sql, values), "orders", "order_kind")) {
      conditions.push("o.order_kind <> 'exchange'");
    }
    if (search) {
      conditions.push("(o.order_code LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ? OR s.full_name LIKE ?)");
      const term = `%${search}%`; params.push(term, term, term, term);
    }
    if (status !== "all") { conditions.push("COALESCE(sh.status, 'unassigned') = ?"); params.push(status); }
    if (shipperId) { conditions.push("sh.shipper_id = ?"); params.push(shipperId); }
    const joins = `FROM orders o LEFT JOIN shipments sh ON sh.order_id = o.id
      LEFT JOIN users s ON s.id = sh.shipper_id AND s.role = 'SHIPPER'
      LEFT JOIN shipment_cod_collections cod ON cod.order_id = o.id`;
    const whereSql = `WHERE ${conditions.join(" AND ")}`;
    const [countRows] = await this.client.getPool().execute(`SELECT COUNT(*) AS total ${joins} ${whereSql}`, params);
    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const [rows] = await this.client.getPool().execute(
      `SELECT o.id AS order_id, o.order_code, o.status AS order_status, o.payment_status, o.payment_method,
         o.grand_total, o.customer_name, o.customer_phone, o.shipping_address, o.created_at,
         sh.id AS shipment_id, COALESCE(sh.status, 'unassigned') AS shipment_status, sh.failure_reason,
         sh.assigned_at, sh.updated_at AS shipment_updated_at, sh.attempt_count,
         sh.estimated_delivery_days, sh.estimated_delivery_date,
         (SELECT COUNT(*) FROM shipment_events fe WHERE fe.shipment_id = sh.id AND fe.event_type = 'failed') AS failed_attempts,
         s.id AS shipper_id, s.full_name AS shipper_name, s.phone AS shipper_phone,
         cod.expected_amount AS cod_expected, cod.collected_amount AS cod_collected, cod.status AS cod_status
       ${joins} ${whereSql} ORDER BY o.created_at DESC, o.id DESC LIMIT ${safeLimit} OFFSET ${(safePage - 1) * safeLimit}`,
      params
    );
    return { items: rows.map(mapAdminShipment), totalItems: Number(countRows[0]?.total || 0), page: safePage, limit: safeLimit };
  }

  async listAdminReturnTasks({ page = 1, limit = 20, search = "", status = "all" } = {}) {
    const conditions = ["o.deleted_at IS NULL"];
    const params = [];
    if (search) {
      conditions.push("(r.request_code LIKE ? OR o.order_code LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ? OR s.full_name LIKE ?)");
      const term = `%${search}%`;
      params.push(term, term, term, term, term);
    }
    if (status !== "all") { conditions.push("t.status = ?"); params.push(status); }
    const hasExchangeOrderLink = await hasDatabaseColumn((sql, values) => this.client.getPool().execute(sql, values), "return_requests", "exchange_order_id");
    const exchangeOrderJoin = hasExchangeOrderLink ? "LEFT JOIN orders eo ON eo.id = r.exchange_order_id" : "";
    const exchangeOrderColumns = hasExchangeOrderLink
      ? "CASE WHEN t.task_type = 'exchange_delivery' THEN COALESCE(eo.id, o.id) ELSE o.id END AS order_id, CASE WHEN t.task_type = 'exchange_delivery' THEN COALESCE(eo.order_code, o.order_code) ELSE o.order_code END AS order_code, o.id AS parent_order_id, o.order_code AS parent_order_code,"
      : "o.id AS order_id, o.order_code, o.id AS parent_order_id, o.order_code AS parent_order_code,";
    const joins = `FROM return_logistics_tasks t
      JOIN return_requests r ON r.id = t.request_id
      JOIN orders o ON o.id = r.order_id
      ${exchangeOrderJoin}
      LEFT JOIN users s ON s.id = t.shipper_id AND s.role = 'SHIPPER'`;
    const whereSql = `WHERE ${conditions.join(" AND ")}`;
    const [countRows] = await this.client.getPool().execute(`SELECT COUNT(*) AS total ${joins} ${whereSql}`, params);
    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const [rows] = await this.client.getPool().execute(
      `SELECT t.id AS task_id, t.request_id, t.task_type, t.shipper_id, t.status AS task_status,
         t.failure_reason, t.proof_image_url, t.attempt_count, t.assigned_at, t.accepted_at,
         t.picked_up_at, t.delivered_at, t.returned_at, t.updated_at,
         r.request_code, r.request_type, r.status AS request_status, r.reason_code,
         ${exchangeOrderColumns} o.customer_name, o.customer_phone, o.shipping_address,
         (SELECT replacement_name_snapshot FROM return_request_items WHERE request_id = r.id ORDER BY id LIMIT 1) AS replacement_name,
         (SELECT replacement_size_snapshot FROM return_request_items WHERE request_id = r.id ORDER BY id LIMIT 1) AS replacement_size,
         (SELECT replacement_color_snapshot FROM return_request_items WHERE request_id = r.id ORDER BY id LIMIT 1) AS replacement_color,
         (SELECT quantity_received FROM return_request_items WHERE request_id = r.id ORDER BY id LIMIT 1) AS replacement_quantity,
         s.full_name AS shipper_name, s.phone AS shipper_phone
       ${joins} ${whereSql}
       ORDER BY COALESCE(t.updated_at, t.assigned_at) DESC, t.id DESC LIMIT ${safeLimit} OFFSET ${(safePage - 1) * safeLimit}`,
      params
    );
    return { items: rows.map(mapAdminReturnTask), totalItems: Number(countRows[0]?.total || 0), page: safePage, limit: safeLimit };
  }

  async getAdminReturnTaskDetail(taskId) {
    const hasExchangeOrderLink = await hasDatabaseColumn((sql, values) => this.client.getPool().execute(sql, values), "return_requests", "exchange_order_id");
    const exchangeOrderJoin = hasExchangeOrderLink ? "LEFT JOIN orders eo ON eo.id = r.exchange_order_id" : "";
    const exchangeOrderColumns = hasExchangeOrderLink
      ? "CASE WHEN t.task_type = 'exchange_delivery' THEN COALESCE(eo.id, o.id) ELSE o.id END AS order_id, CASE WHEN t.task_type = 'exchange_delivery' THEN COALESCE(eo.order_code, o.order_code) ELSE o.order_code END AS order_code, o.id AS parent_order_id, o.order_code AS parent_order_code,"
      : "o.id AS order_id, o.order_code, o.id AS parent_order_id, o.order_code AS parent_order_code,";
    const [rows] = await this.client.getPool().execute(
      `SELECT t.id AS task_id, t.request_id, t.task_type, t.shipper_id, t.status AS task_status,
         t.failure_reason, t.proof_image_url, t.attempt_count, t.assigned_at, t.accepted_at,
         t.picked_up_at, t.delivered_at, t.returned_at, t.updated_at,
         r.request_code, r.request_type, r.status AS request_status, r.reason_code,
         r.customer_note, ${exchangeOrderColumns} o.customer_name, o.customer_phone,
         (SELECT replacement_name_snapshot FROM return_request_items WHERE request_id = r.id ORDER BY id LIMIT 1) AS replacement_name,
         (SELECT replacement_size_snapshot FROM return_request_items WHERE request_id = r.id ORDER BY id LIMIT 1) AS replacement_size,
         (SELECT replacement_color_snapshot FROM return_request_items WHERE request_id = r.id ORDER BY id LIMIT 1) AS replacement_color,
         (SELECT quantity_received FROM return_request_items WHERE request_id = r.id ORDER BY id LIMIT 1) AS replacement_quantity,
         o.shipping_address, s.full_name AS shipper_name, s.phone AS shipper_phone
       FROM return_logistics_tasks t JOIN return_requests r ON r.id = t.request_id
       JOIN orders o ON o.id = r.order_id ${exchangeOrderJoin} LEFT JOIN users s ON s.id = t.shipper_id AND s.role = 'SHIPPER'
       WHERE t.id = ? AND o.deleted_at IS NULL LIMIT 1`, [taskId]
    );
    if (!rows[0]) return null;
    const [events] = await this.client.getPool().execute(
      `SELECT e.id, e.event_type, e.previous_status, e.next_status, e.note, e.created_at,
         e.actor_role, COALESCE(u.full_name, u.email, 'Hệ thống') AS actor_name
       FROM return_logistics_events e LEFT JOIN users u ON u.id = e.actor_id
       WHERE e.task_id = ? ORDER BY e.created_at, e.id`, [taskId]
    );
    return {
      ...mapAdminReturnTask(rows[0]), customerNote: rows[0].customer_note || null,
      events: events.map((event) => ({
        id: Number(event.id), type: event.event_type, previousStatus: event.previous_status,
        status: event.next_status, note: event.note || null, actorRole: event.actor_role,
        actorName: event.actor_name, createdAt: event.created_at
      }))
    };
  }

  async findOrderForUpdate(orderId, connection) {
    const storeCreditColumn = await selectOptionalColumn(
      (sql, params) => connection.execute(sql, params),
      { tableName: "orders", columnName: "store_credit_applied_amount" }
    );
    const [rows] = await connection.execute(
      `SELECT id, order_code, customer_id, customer_name, customer_phone, shipping_address, status,
        payment_status, payment_method, grand_total, paid_amount, ${storeCreditColumn} FROM orders WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`, [orderId]
    );
    return rows[0] || null;
  }

  async findShipmentByOrderForUpdate(orderId, connection) {
    const [rows] = await connection.execute("SELECT * FROM shipments WHERE order_id = ? LIMIT 1 FOR UPDATE", [orderId]);
    return rows[0] || null;
  }

  async findAvailableShipperForOrder(shippingAddress, connection) {
    const address = parseJson(shippingAddress) || {};
    const wardCode = regionCode(address.wardCode || address.ward_code);
    const provinceCode = regionCode(address.provinceCode || address.province_code);
    const wardName = String(address.wardName || address.ward_name || "").trim();
    const provinceName = String(address.provinceName || address.province_name || address.city || "").trim();
    let coverageCondition;
    let coverageParams;

    if (wardCode && provinceCode) {
      coverageCondition = `((area.region_level = 'ward' AND area.region_code = ? AND area.province_code = ?)
        OR (area.region_level = 'province' AND area.region_code = ?))`;
      coverageParams = [wardCode, provinceCode, provinceCode];
    } else if (wardCode) {
      coverageCondition = "area.region_level = 'ward' AND area.region_code = ?";
      coverageParams = [wardCode];
    } else if (wardName && provinceName) {
      coverageCondition = `((area.region_level = 'ward' AND area.region_name = ? AND area.province_name = ?)
        OR (area.region_level = 'province' AND area.region_name = ?))`;
      coverageParams = [wardName, provinceName, provinceName];
    } else {
      return null;
    }

    const [rows] = await connection.execute(
      `SELECT u.id, u.full_name, area.region_level, area.region_code, area.region_name
       FROM users u
       JOIN shipper_profiles sp ON sp.user_id = u.id
       JOIN shipper_service_areas area ON area.shipper_id = u.id
       WHERE u.role = 'SHIPPER' AND u.status = 'active' AND u.deleted_at IS NULL AND sp.is_available = 1
         AND ${coverageCondition}
       ORDER BY CASE WHEN area.region_level = 'ward' THEN 0 ELSE 1 END,
         (SELECT COUNT(*) FROM shipments active_shipment
          WHERE active_shipment.shipper_id = u.id
            AND active_shipment.status IN ('assigned','accepted','picked_up','in_transit','failed','returning')) ASC,
         u.id ASC
       LIMIT 1 FOR UPDATE`,
      coverageParams
    );
    return rows[0] ? { id: Number(rows[0].id), fullName: rows[0].full_name, regionLevel: rows[0].region_level, regionCode: String(rows[0].region_code), regionName: rows[0].region_name } : null;
  }

  async findShipmentOrderId(shipmentId) {
    const [rows] = await this.client.getPool().execute("SELECT order_id FROM shipments WHERE id = ? LIMIT 1", [shipmentId]);
    return rows[0] ? Number(rows[0].order_id) : null;
  }

  async getCodCollectionByOrder(orderId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT expected_amount, collected_amount, status, collected_at, reconciled_at
       FROM shipment_cod_collections WHERE order_id = ? ORDER BY id DESC LIMIT 1`, [orderId]
    );
    const row = rows[0];
    return row ? {
      expectedAmount: Number(row.expected_amount || 0),
      collectedAmount: Number(row.collected_amount || 0),
      status: row.status,
      collectedAt: row.collected_at,
      reconciledAt: row.reconciled_at
    } : null;
  }

  async createShipment(orderId, shipperId, estimate, connection) {
    const [result] = await connection.execute(
      `INSERT INTO shipments (order_id, shipper_id, status, assigned_at, estimated_delivery_days, estimated_delivery_date)
       VALUES (?, ?, 'assigned', CURRENT_TIMESTAMP, ?, ?)`, [orderId, shipperId, estimate.days, estimate.date]
    );
    return Number(result.insertId);
  }

  async setShipmentEstimate(shipmentId, estimate, connection) {
    await connection.execute(
      `UPDATE shipments SET estimated_delivery_days = ?, estimated_delivery_date = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND estimated_delivery_date IS NULL`, [estimate.days, estimate.date, shipmentId]
    );
  }

  async reassignShipment(id, shipperId, connection) {
    await connection.execute(
      `UPDATE shipments SET shipper_id = ?, status = 'assigned', failure_reason = NULL, proof_image_url = NULL,
         accepted_at = NULL, picked_up_at = NULL, in_transit_at = NULL, delivered_at = NULL, failed_at = NULL, returned_at = NULL,
         assigned_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [shipperId, id]
    );
  }

  async findShipmentForUpdate(shipmentId, connection) {
    const storeCreditColumn = await selectOptionalColumn(
      (sql, params) => connection.execute(sql, params),
      { tableName: "orders", columnName: "store_credit_applied_amount", tableAlias: "o" }
    );
    const [rows] = await connection.execute(
      `SELECT sh.*, o.order_code, o.customer_id, o.customer_name, o.customer_phone, o.customer_email,
        o.shipping_address, o.status AS order_status, o.payment_status, o.payment_method,
        o.grand_total, o.paid_amount, ${storeCreditColumn}
       FROM shipments sh JOIN orders o ON o.id = sh.order_id
       WHERE sh.id = ? AND o.deleted_at IS NULL LIMIT 1 FOR UPDATE`, [shipmentId]
    );
    return rows[0] || null;
  }

  async listShipperShipments(shipperId, { page = 1, limit = 20, status = "all" } = {}) {
    const conditions = ["sh.shipper_id = ?"];
    const params = [shipperId];
    if (status !== "all") { conditions.push("sh.status = ?"); params.push(status); }
    const joins = `FROM shipments sh JOIN orders o ON o.id = sh.order_id LEFT JOIN shipment_cod_collections cod ON cod.shipment_id = sh.id`;
    const whereSql = `WHERE ${conditions.join(" AND ")}`;
    const [countRows] = await this.client.getPool().execute(`SELECT COUNT(*) AS total ${joins} ${whereSql}`, params);
    const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const [rows] = await this.client.getPool().execute(
      `SELECT sh.id AS shipment_id, sh.order_id, sh.status AS shipment_status, sh.failure_reason,
        sh.proof_image_url, sh.attempt_count, sh.estimated_delivery_days, sh.estimated_delivery_date, sh.updated_at, o.order_code, o.customer_name,
        (SELECT COUNT(*) FROM shipment_events fe WHERE fe.shipment_id = sh.id AND fe.event_type = 'failed') AS failed_attempts,
        o.customer_phone, o.shipping_address, o.payment_method, o.payment_status, o.grand_total,
        cod.expected_amount AS cod_expected, cod.collected_amount AS cod_collected, cod.status AS cod_status
       ${joins} ${whereSql} ORDER BY FIELD(sh.status,'assigned','accepted','picked_up','in_transit','failed','returning','delivered','returned'), sh.updated_at DESC
       LIMIT ${safeLimit} OFFSET ${(safePage - 1) * safeLimit}`,
      params
    );
    return { items: rows.map(mapShipperShipment), totalItems: Number(countRows[0]?.total || 0), page: safePage, limit: safeLimit };
  }

  async getShipperShipment(shipmentId, shipperId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT sh.id AS shipment_id, sh.order_id, sh.status AS shipment_status, sh.failure_reason,
        sh.proof_image_url, sh.attempt_count, sh.estimated_delivery_days, sh.estimated_delivery_date, sh.updated_at, o.order_code, o.customer_name,
        (SELECT COUNT(*) FROM shipment_events fe WHERE fe.shipment_id = sh.id AND fe.event_type = 'failed') AS failed_attempts,
        o.customer_phone, o.shipping_address, o.payment_method, o.payment_status, o.grand_total,
        cod.expected_amount AS cod_expected, cod.collected_amount AS cod_collected, cod.status AS cod_status
       FROM shipments sh JOIN orders o ON o.id = sh.order_id
       LEFT JOIN shipment_cod_collections cod ON cod.shipment_id = sh.id
       WHERE sh.id = ? AND sh.shipper_id = ? LIMIT 1`, [shipmentId, shipperId]
    );
    return rows[0] ? mapShipperShipment(rows[0]) : null;
  }

  async getCustomerTracking(orderId, customerId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT sh.id AS shipment_id, sh.order_id, sh.status AS shipment_status, sh.failure_reason,
        sh.updated_at, sh.delivered_at, sh.estimated_delivery_days, sh.estimated_delivery_date,
        (SELECT COUNT(*) FROM shipment_events fe WHERE fe.shipment_id = sh.id AND fe.event_type = 'failed') AS failed_attempts,
        s.full_name AS shipper_name,
        CASE WHEN s.email LIKE 'shipper-ward-%@accounts.nlstore.invalid' THEN NULL ELSE s.phone END AS shipper_phone,
        sp.vehicle_type, sp.vehicle_plate, cod.expected_amount AS cod_expected,
        cod.collected_amount AS cod_collected, cod.status AS cod_status,
        cod.collected_at AS cod_collected_at, cod.reconciled_at AS cod_reconciled_at
       FROM shipments sh JOIN orders o ON o.id = sh.order_id
       LEFT JOIN users s ON s.id = sh.shipper_id AND s.role = 'SHIPPER'
       LEFT JOIN shipper_profiles sp ON sp.user_id = s.id
       LEFT JOIN shipment_cod_collections cod ON cod.shipment_id = sh.id
       WHERE sh.order_id = ? AND o.customer_id = ? LIMIT 1`, [orderId, customerId]
    );
    if (!rows[0]) return null;
    const [events] = await this.client.getPool().execute(
      `SELECT event_type, previous_status, next_status, created_at
       FROM shipment_events WHERE order_id = ? AND event_type IN ('assigned', 'reassigned', 'accepted', 'picked_up', 'in_transit', 'delivered', 'failed', 'customer_cancelled', 'return_started', 'delivery_failed', 'returned', 'return_received')
       ORDER BY created_at ASC, id ASC`, [orderId]
    );
    const row = rows[0];
    return {
      id: Number(row.shipment_id), orderId: Number(row.order_id), status: row.shipment_status,
      failureReason: row.shipment_status === "failed" ? row.failure_reason : null,
      updatedAt: row.updated_at, deliveredAt: row.delivered_at,
      estimatedDeliveryDays: row.estimated_delivery_days === null ? null : Number(row.estimated_delivery_days),
      estimatedDeliveryDate: row.estimated_delivery_date,
      failedAttempts: Number(row.failed_attempts || 0),
      codCollection: row.cod_status ? {
        expectedAmount: Number(row.cod_expected || 0), collectedAmount: Number(row.cod_collected || 0),
        status: row.cod_status, collectedAt: row.cod_collected_at, reconciledAt: row.cod_reconciled_at
      } : null,
      shipper: row.shipper_name ? { name: row.shipper_name, phone: row.shipper_phone, vehicleType: row.vehicle_type || null, vehiclePlate: row.vehicle_plate || null } : null,
      events: events.map((event) => ({ type: event.event_type, from: event.previous_status, to: event.next_status, createdAt: event.created_at }))
    };
  }

  async listShipmentEvents(shipmentId, connection = null) {
    const executor = connection || this.client.getPool();
    const [rows] = await executor.execute(
      `SELECT e.id, e.shipment_id, e.order_id, e.actor_id, e.actor_role, e.event_type,
        e.previous_status, e.next_status, e.note, e.metadata, e.created_at,
        COALESCE(u.full_name, u.email, 'Hệ thống') AS actor_name
       FROM shipment_events e LEFT JOIN users u ON u.id = e.actor_id
       WHERE e.shipment_id = ? ORDER BY e.created_at ASC, e.id ASC`, [shipmentId]
    );
    return rows.map((row) => ({ ...row, id: Number(row.id), actorId: row.actor_id ? Number(row.actor_id) : null, metadata: parseJson(row.metadata), createdAt: row.created_at }));
  }

  async recordEvent({ shipmentId, orderId, actorId, actorRole, type, from, to, note = null, metadata = null }, connection) {
    await connection.execute(
      `INSERT INTO shipment_events (shipment_id, order_id, actor_id, actor_role, event_type, previous_status, next_status, note, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [shipmentId, orderId, actorId || null, actorRole, type, from || null, to || null, note, metadata ? JSON.stringify(metadata) : null]
    );
  }

  async updateShipmentStatus(shipment, status, { reason = null, proofImageUrl = null } = {}, connection) {
    const timestampField = ({ accepted: "accepted_at", picked_up: "picked_up_at", in_transit: "in_transit_at", delivered: "delivered_at", failed: "failed_at", returned: "returned_at" })[status];
    const timestampSql = timestampField ? `, ${timestampField} = CURRENT_TIMESTAMP` : "";
    const attemptSql = status === "in_transit" && shipment.status === "failed" ? ", attempt_count = attempt_count + 1" : "";
    await connection.execute(
      `UPDATE shipments SET status = ?, failure_reason = ?, proof_image_url = COALESCE(?, proof_image_url)${timestampSql}${attemptSql}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, status === "failed" ? reason : null, proofImageUrl, shipment.id]
    );
  }

  async countShipmentFailures(shipmentId, connection) {
    const [rows] = await connection.execute(
      "SELECT COUNT(*) AS failed_attempts FROM shipment_events WHERE shipment_id = ? AND event_type = 'failed'", [shipmentId]
    );
    return Number(rows[0]?.failed_attempts || 0);
  }

  async listExpiredReturningShipmentIds(limit = 100) {
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
    const [rows] = await this.client.getPool().execute(
      `SELECT sh.id
       FROM shipments sh JOIN orders o ON o.id = sh.order_id
       WHERE sh.status = 'returning'
         AND sh.estimated_delivery_date <= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR)
         AND o.status NOT IN ('completed', 'cancelled', 'refunded')
         AND (SELECT COUNT(*) FROM shipment_events fe WHERE fe.shipment_id = sh.id AND fe.event_type = 'failed') >= 3
       ORDER BY sh.estimated_delivery_date ASC, sh.id ASC LIMIT ${safeLimit}`
    );
    return rows.map((row) => Number(row.id));
  }

  async isShipmentEstimateExpired(shipmentId, connection) {
    const [rows] = await connection.execute(
      "SELECT estimated_delivery_date IS NOT NULL AND estimated_delivery_date <= DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR) AS expired FROM shipments WHERE id = ? LIMIT 1",
      [shipmentId]
    );
    return Boolean(Number(rows[0]?.expired || 0));
  }

  async cancelShipmentForCustomer(shipment, nextStatus, reason, connection) {
    const normalizedStatus = String(nextStatus || "");
    if (!["failed", "returning"].includes(normalizedStatus)) throw new AppError("Customer cancellation shipment status is invalid.", 422, "INVALID_SHIPMENT_CANCELLATION_STATUS");
    const failedAt = normalizedStatus === "failed" ? ", failed_at = CURRENT_TIMESTAMP" : "";
    await connection.execute(
      `UPDATE shipments SET status = ?, failure_reason = ?${failedAt}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [normalizedStatus, String(reason || "").slice(0, 500) || "Customer cancelled the order.", shipment.id]
    );
    shipment.status = normalizedStatus;
    shipment.failure_reason = String(reason || "").slice(0, 500) || "Customer cancelled the order.";
  }

  async markShipmentReturning(shipment, connection) {
    await connection.execute(
      "UPDATE shipments SET status = 'returning', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'failed'", [shipment.id]
    );
    shipment.status = "returning";
  }

  async saveShipmentProof(shipmentId, proofImageUrl, connection) {
    await connection.execute("UPDATE shipments SET proof_image_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [proofImageUrl, shipmentId]);
  }

  async updateOrderStatus(orderId, status, note, actorId, connection) {
    await connection.execute("UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [status, orderId]);
    await connection.execute("INSERT INTO order_histories (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)", [orderId, status, note, actorId || null]);
  }

  async createPendingCod(shipmentId, orderId, expectedAmount, connection) {
    if (Number(expectedAmount) <= 0) return;
    await connection.execute(
      `INSERT INTO shipment_cod_collections (shipment_id, order_id, expected_amount, status)
       VALUES (?, ?, ?, 'pending') ON DUPLICATE KEY UPDATE expected_amount = VALUES(expected_amount)`,
      [shipmentId, orderId, expectedAmount]
    );
  }

  async findCodForUpdate(shipmentId, connection) {
    const [rows] = await connection.execute("SELECT * FROM shipment_cod_collections WHERE shipment_id = ? LIMIT 1 FOR UPDATE", [shipmentId]);
    return rows[0] || null;
  }

  async markCodCollected(cod, { amount, actorId, note }, connection) {
    await connection.execute(
      `UPDATE shipment_cod_collections SET collected_amount = ?, status = 'collected', collected_by = ?, collected_at = CURRENT_TIMESTAMP,
         note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [amount, actorId, note, cod.id]
    );
  }

  async markCodReconciled(codId, actorId, connection) {
    await connection.execute(
      `UPDATE shipment_cod_collections SET status = 'reconciled', reconciled_by = ?, reconciled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [actorId, codId]
    );
  }

  async voidPendingCod(shipmentId, connection) {
    await connection.execute("UPDATE shipment_cod_collections SET status = 'void', updated_at = CURRENT_TIMESTAMP WHERE shipment_id = ? AND status = 'pending'", [shipmentId]);
  }

  async reduceSold(productId, variantId, quantity, connection) {
    if (variantId) {
      await connection.execute("UPDATE product_variants SET sold = GREATEST(sold - ?, 0), updated_at = CURRENT_TIMESTAMP WHERE id = ?", [quantity, variantId]);
      await connection.execute(
        `UPDATE products p SET p.stock = (SELECT COALESCE(SUM(pv.stock), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL),
          p.sold = (SELECT COALESCE(SUM(pv.sold), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL),
          p.status = CASE WHEN (SELECT COALESCE(SUM(pv.stock), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL) <= 0 THEN 'out_of_stock' WHEN p.status = 'out_of_stock' THEN 'active' ELSE p.status END
         WHERE p.id = ?`, [productId]
      );
      return;
    }
    await connection.execute("UPDATE products SET sold = GREATEST(sold - ?, 0), updated_at = CURRENT_TIMESTAMP WHERE id = ?", [quantity, productId]);
  }

  async confirmReconciledCodPayment(orderId, actorId, connection) {
    const [collections] = await connection.execute(
      `SELECT status FROM shipment_cod_collections WHERE order_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE`, [orderId]
    );
    if (String(collections[0]?.status || "") !== "reconciled") {
      throw new AppError("Chỉ xác nhận thanh toán COD sau khi cửa hàng đã đối soát.", 409, "COD_RECONCILIATION_REQUIRED");
    }
    const [transactions] = await connection.execute(
      `SELECT id, status FROM payment_transactions WHERE order_id = ? AND LOWER(method) = 'cod' ORDER BY id DESC LIMIT 1 FOR UPDATE`, [orderId]
    );
    const transaction = transactions[0];
    if (!transaction) throw new AppError("COD payment transaction is missing for this order.", 409, "COD_PAYMENT_TRANSACTION_MISSING");
    if (String(transaction.status).toLowerCase() === "paid") return false;
    await connection.execute(
      `UPDATE payment_transactions SET status = 'paid', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [transaction.id]
    );
    await connection.execute(
      `UPDATE orders SET payment_status = 'paid', paid_amount = grand_total, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [orderId]
    );
    await connection.execute(
      `INSERT INTO payment_histories (transaction_id, status, note, changed_by) VALUES (?, 'paid', 'Cửa hàng đã đối soát và xác nhận khoản COD do shipper thu.', ?)`, [transaction.id, actorId]
    );
    return true;
  }

  async getDashboardStats() {
    const [rows] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS total, SUM(status IN ('assigned','accepted','picked_up','in_transit','returning')) AS active,
        SUM(status = 'delivered') AS delivered, SUM(status = 'failed') AS failed, SUM(status = 'returned') AS returned
       FROM shipments`
    );
    const [cod] = await this.client.getPool().execute(
      `SELECT SUM(status = 'pending') AS pending_count,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN expected_amount ELSE 0 END), 0) AS pending_amount,
        COALESCE(SUM(CASE WHEN status IN ('collected','reconciled') THEN collected_amount ELSE 0 END), 0) AS collected_amount
       FROM shipment_cod_collections WHERE status <> 'void'`
    );
    const [performance] = await this.client.getPool().execute(
      `SELECT u.id, u.full_name AS name,
        SUM(e.next_status = 'delivered') AS delivered,
        SUM(e.next_status = 'failed') AS failed
       FROM users u LEFT JOIN shipment_events e ON e.actor_id = u.id AND e.next_status IN ('delivered','failed')
       WHERE u.role = 'SHIPPER' AND u.deleted_at IS NULL GROUP BY u.id, u.full_name ORDER BY delivered DESC, failed ASC LIMIT 8`
    );
    const row = rows[0] || {};
    const delivered = Number(row.delivered || 0); const failed = Number(row.failed || 0);
    return {
      total: Number(row.total || 0), active: Number(row.active || 0), delivered, failed,
      returned: Number(row.returned || 0), successRate: delivered + failed ? Math.round(delivered * 1000 / (delivered + failed)) / 10 : 0,
      codPendingCount: Number(cod[0]?.pending_count || 0), codPendingAmount: Number(cod[0]?.pending_amount || 0),
      codCollectedAmount: Number(cod[0]?.collected_amount || 0),
      shippers: performance.map((item) => ({ id: Number(item.id), name: item.name, delivered: Number(item.delivered || 0), failed: Number(item.failed || 0), successRate: Number(item.delivered || 0) + Number(item.failed || 0) ? Math.round(Number(item.delivered || 0) * 1000 / (Number(item.delivered || 0) + Number(item.failed || 0))) / 10 : 0 }))
    };
  }

  async getShipperStats(shipperId) {
    const [rows] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS total, SUM(status IN ('assigned','accepted','picked_up','in_transit','returning')) AS active,
        SUM(status = 'delivered') AS delivered, SUM(status = 'failed') AS failed
       FROM shipments WHERE shipper_id = ?`, [shipperId]
    );
    const [cod] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS pending_count, COALESCE(SUM(expected_amount), 0) AS pending_amount
       FROM shipment_cod_collections c JOIN shipments s ON s.id = c.shipment_id WHERE s.shipper_id = ? AND c.status = 'pending'`, [shipperId]
    );
    const row = rows[0] || {};
    return { total: Number(row.total || 0), active: Number(row.active || 0), delivered: Number(row.delivered || 0), failed: Number(row.failed || 0), codPendingCount: Number(cod[0]?.pending_count || 0), codPendingAmount: Number(cod[0]?.pending_amount || 0) };
  }
}

function mapShipper(row) {
  const delivered = Number(row.delivered_count || 0); const failed = Number(row.failed_count || 0);
  return { id: Number(row.id), fullName: row.full_name, email: row.email, phone: row.phone, status: row.status, vehicleType: row.vehicle_type, vehiclePlate: row.vehicle_plate, serviceArea: row.service_area, serviceAreas: [], isAvailable: Boolean(row.is_available), activeShipments: Number(row.active_shipments || 0), delivered, failed, successRate: delivered + failed ? Math.round(delivered * 1000 / (delivered + failed)) / 10 : 0 };
}

function mapShipperServiceArea(row) {
  return { regionLevel: row.region_level, regionCode: String(row.region_code), provinceCode: String(row.province_code), regionName: row.region_name, provinceName: row.province_name };
}

function mapAdminShipment(row) {
  return { orderId: Number(row.order_id), orderCode: row.order_code, orderStatus: row.order_status, paymentStatus: row.payment_status, paymentMethod: row.payment_method, grandTotal: Number(row.grand_total || 0), customerName: row.customer_name, customerPhone: row.customer_phone, shippingAddress: parseJson(row.shipping_address), createdAt: row.created_at, shipmentId: row.shipment_id ? Number(row.shipment_id) : null, status: row.shipment_status, failureReason: row.failure_reason, assignedAt: row.assigned_at, updatedAt: row.shipment_updated_at, attemptCount: Number(row.attempt_count || 0), failedAttempts: Number(row.failed_attempts || 0), estimatedDeliveryDays: row.estimated_delivery_days === null || row.estimated_delivery_days === undefined ? null : Number(row.estimated_delivery_days), estimatedDeliveryDate: row.estimated_delivery_date || null, shipperId: row.shipper_id ? Number(row.shipper_id) : null, shipperName: row.shipper_name, shipperPhone: row.shipper_phone, codExpected: Number(row.cod_expected || 0), codCollected: Number(row.cod_collected || 0), codStatus: row.cod_status || null };
}

function mapAdminReturnTask(row) {
  return {
    taskId: Number(row.task_id), requestId: Number(row.request_id), taskType: row.task_type,
    requestType: row.request_type, requestCode: row.request_code, requestStatus: row.request_status,
    reasonCode: row.reason_code, orderId: Number(row.order_id), orderCode: row.order_code,
    parentOrderId: Number(row.parent_order_id || 0) || null, parentOrderCode: row.parent_order_code || null,
    customerName: row.customer_name, customerPhone: row.customer_phone,
    replacementName: row.replacement_name || null,
    replacementVariant: [row.replacement_size, row.replacement_color].filter(Boolean).join(" · ") || null,
    replacementQuantity: Number(row.replacement_quantity || 0),
    shippingAddress: parseJson(row.shipping_address), status: row.task_status,
    failureReason: row.failure_reason || null, proofImageUrl: row.proof_image_url || null,
    attemptCount: Number(row.attempt_count || 0), shipperId: row.shipper_id ? Number(row.shipper_id) : null,
    shipperName: row.shipper_name || null, shipperPhone: row.shipper_phone || null,
    assignedAt: row.assigned_at, acceptedAt: row.accepted_at, pickedUpAt: row.picked_up_at,
    deliveredAt: row.delivered_at, returnedAt: row.returned_at, updatedAt: row.updated_at
  };
}

function mapShipperShipment(row) {
  return { id: Number(row.shipment_id), orderId: Number(row.order_id), orderCode: row.order_code, status: row.shipment_status, failureReason: row.failure_reason, proofImageUrl: row.proof_image_url, attemptCount: Number(row.attempt_count || 0), failedAttempts: Number(row.failed_attempts || 0), estimatedDeliveryDays: row.estimated_delivery_days === null || row.estimated_delivery_days === undefined ? null : Number(row.estimated_delivery_days), estimatedDeliveryDate: row.estimated_delivery_date || null, updatedAt: row.updated_at, customerName: row.customer_name, customerPhone: row.customer_phone, shippingAddress: parseJson(row.shipping_address), paymentMethod: row.payment_method, paymentStatus: row.payment_status, grandTotal: Number(row.grand_total || 0), codExpected: Number(row.cod_expected || 0), codCollected: Number(row.cod_collected || 0), codStatus: row.cod_status || null };
}

function parseJson(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return null; }
}

function regionCode(value) {
  const code = String(value || "").trim();
  return /^\d{1,16}$/.test(code) ? code : "";
}
