import { ShippingRepository } from "../repositories/shipping.repository.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { OrderRepository } from "../repositories/order.repository.js";
import { InventoryRepository } from "../repositories/inventory.repository.js";
import { NotificationService } from "./notification.service.js";
import { UploadService } from "./upload.service.js";
import { hashPassword } from "../utils/password.util.js";
import { AppError } from "../utils/app-error.util.js";
import { databaseClient } from "../utils/database.util.js";
import { createPaginationMeta, parsePagination } from "../utils/query-options.util.js";
import { resolveLegacyVariantReferences } from "../utils/order-inventory-reference.util.js";
import { createDeliveryEstimate } from "../utils/shipping-estimate.util.js";
import { FlashSaleService } from "./flash-sale.service.js";
import { RewardsService } from "./rewards.service.js";
import { StoreCreditRepository } from "../repositories/store-credit.repository.js";

const SHIPPER_TRANSITIONS = Object.freeze({
  assigned: ["accepted"], accepted: ["picked_up"], picked_up: ["in_transit"],
  in_transit: ["delivered", "failed"], failed: ["in_transit"], delivered: [], returning: [], returned: []
});
const RETURN_TASK_STATUSES = new Set(["unassigned", "assigned", "accepted", "picked_up", "delivered", "failed", "returning", "returned_to_store", "returned"]);

export class ShippingService {
  constructor(repository = new ShippingRepository(), orderRepository = new OrderRepository(), inventoryRepository = new InventoryRepository(), notificationService = new NotificationService(), transactionRunner = (callback) => databaseClient.withTransaction(callback), uploadService = new UploadService(), flashSaleService = null, rewardsService = null, storeCreditRepository = null) {
    this.repository = repository;
    this.orderRepository = orderRepository;
    this.inventoryRepository = inventoryRepository;
    this.notificationService = notificationService;
    this.transactionRunner = transactionRunner;
    this.uploadService = uploadService;
    this.flashSaleService = flashSaleService || (repository instanceof ShippingRepository ? new FlashSaleService() : { releaseOrderReservations: async () => {}, captureOrderReservations: async () => {} });
    this.rewardsService = rewardsService || (repository instanceof ShippingRepository ? new RewardsService() : null);
    this.storeCreditRepository = storeCreditRepository || (repository instanceof ShippingRepository ? new StoreCreditRepository() : null);
    this.auditRepository = repository instanceof ShippingRepository ? auditLogRepository : null;
  }

  async getAdminDashboard() { return this.repository.getDashboardStats(); }
  async getShipperDashboard(shipperId) {
    const [stats, result] = await Promise.all([
      this.repository.getShipperStats(shipperId),
      this.repository.listShipperShipments(shipperId, { page: 1, limit: 6 })
    ]);
    return { stats, nextShipments: result.items };
  }

  async listShippers(query = {}) {
    const page = parsePagination(query);
    const result = await this.repository.listShippers({
      ...page,
      search: searchTerm(query.search),
      status: ["active", "inactive"].includes(query.status) ? query.status : "all",
      wardCode: regionCode(query.wardCode),
      provinceCode: regionCode(query.provinceCode)
    });
    return { items: result.items, pagination: createPaginationMeta(page, result.totalItems) };
  }

  async createShipper(payload = {}) {
    const normalized = normalizeShipper(payload, true);
    const passwordHash = await hashPassword(normalized.password);
    try {
      const id = await this.transactionRunner((connection) => this.repository.createShipperAccount({ ...normalized, passwordHash }, connection));
      return this.repository.findShipperById(id);
    } catch (error) {
      if (isDuplicate(error)) throw new AppError("Email hoặc số điện thoại đã được sử dụng.", 409, "SHIPPER_ACCOUNT_EXISTS");
      throw error;
    }
  }

  async updateShipper(id, payload = {}) {
    const userId = positiveId(id);
    if (!userId) throw new AppError("Tài khoản shipper không hợp lệ.", 422, "INVALID_SHIPPER_ID");
    const passwordHash = payload.password ? await hashPassword(String(payload.password)) : null;
    const normalized = normalizeShipper(payload, false);
    try {
      await this.transactionRunner(async (connection) => {
        const current = await this.repository.findShipperById(userId, connection, true);
        if (!current) throw new AppError("Không tìm thấy tài khoản shipper.", 404, "SHIPPER_NOT_FOUND");
        const activeShipment = Number(current.activeShipments || 0) > 0;
        if (normalized.status !== "active" && activeShipment) throw new AppError("Hãy điều phối các đơn đang giao trước khi khóa tài khoản.", 409, "SHIPPER_HAS_ACTIVE_DELIVERIES");
        if (!await this.repository.updateShipper(userId, { ...normalized, passwordHash }, connection)) throw new AppError("Không thể cập nhật shipper.", 409, "SHIPPER_UPDATE_FAILED");
      });
    } catch (error) {
      if (isDuplicate(error)) throw new AppError("Số điện thoại đã được sử dụng.", 409, "SHIPPER_ACCOUNT_EXISTS");
      throw error;
    }
    return this.repository.findShipperById(userId);
  }

  async listAdminShipments(query = {}) {
    const page = parsePagination(query);
    const shipperId = positiveId(query.shipperId);
    const result = await this.repository.listAdminShipments({ ...page, search: searchTerm(query.search), status: normalizeAdminStatus(query.status), shipperId });
    return { items: result.items, pagination: createPaginationMeta(page, result.totalItems) };
  }

  async listAdminReturnTasks(query = {}) {
    const page = parsePagination(query);
    const requestedStatus = String(query.status || "all");
    const result = await this.repository.listAdminReturnTasks({
      ...page,
      search: searchTerm(query.search),
      status: requestedStatus === "all" || RETURN_TASK_STATUSES.has(requestedStatus) ? requestedStatus : "all"
    });
    return { items: result.items, pagination: createPaginationMeta(page, result.totalItems) };
  }

  async getAdminReturnTaskDetail(taskIdValue) {
    const taskId = positiveId(taskIdValue);
    if (!taskId) throw new AppError("Yêu cầu đổi trả không hợp lệ.", 422, "INVALID_RETURN_TASK_ID");
    const task = await this.repository.getAdminReturnTaskDetail(taskId);
    if (!task) throw new AppError("Không tìm thấy chặng vận chuyển đổi trả.", 404, "RETURN_TASK_NOT_FOUND");
    return { task };
  }

  async getShipmentAdminDetail(shipmentId) {
    const shipment = await this.repository.findShipmentForUpdateRead(shipmentId);
    if (!shipment) throw new AppError("Không tìm thấy chuyến giao.", 404, "SHIPMENT_NOT_FOUND");
    return { shipment, events: await this.repository.listShipmentEvents(shipment.id) };
  }

  async assign(orderId, shipperId, adminUser, note = "") {
    const orderKey = positiveId(orderId); const assignedId = positiveId(shipperId);
    if (!orderKey || !assignedId) throw new AppError("Đơn hàng hoặc shipper không hợp lệ.", 422, "INVALID_SHIPMENT_ASSIGNMENT");
    return this.transactionRunner(async (connection) => {
      const order = await this.repository.findOrderForUpdate(orderKey, connection);
      if (!order) throw new AppError("Không tìm thấy đơn hàng.", 404, "ORDER_NOT_FOUND");
      const shipper = await this.repository.findShipperById(assignedId, connection, true);
      if (!shipper || shipper.status !== "active" || !shipper.isAvailable) throw new AppError("Tài khoản shipper chưa sẵn sàng.", 409, "SHIPPER_UNAVAILABLE");
      if (!["confirmed", "processing", "shipping"].includes(String(order.status).toLowerCase())) throw new AppError("Chỉ có thể phân công đơn đã xác nhận và chưa kết thúc.", 409, "ORDER_NOT_READY_FOR_SHIPMENT");
      let shipment = await this.repository.findShipmentByOrderForUpdate(orderKey, connection);
      if (shipment && !["unassigned", "assigned", "accepted", "failed"].includes(shipment.status)) throw new AppError("Đơn đã được nhận hoặc đang giao; không thể đổi shipper ở trạng thái này.", 409, "SHIPMENT_CANNOT_REASSIGN");
      const previousStatus = shipment?.status || "unassigned";
      const previousShipper = shipment?.shipper_id || null;
      if (shipment) await this.repository.reassignShipment(shipment.id, assignedId, connection);
      else {
        const estimate = createDeliveryEstimate();
        const shipmentId = await this.repository.createShipment(orderKey, assignedId, estimate, connection);
        shipment = { id: shipmentId, order_id: orderKey, estimated_delivery_days: estimate.days, estimated_delivery_date: estimate.date };
      }
      if (!shipment.estimated_delivery_date) {
        const estimate = createDeliveryEstimate();
        await this.repository.setShipmentEstimate(shipment.id, estimate, connection);
        shipment.estimated_delivery_days = estimate.days;
        shipment.estimated_delivery_date = estimate.date;
      }
      const expectedCod = String(order.payment_method || "").toLowerCase() === "cod" && String(order.payment_status || "").toLowerCase() !== "paid" ? Number(order.grand_total || 0) : 0;
      await this.repository.createPendingCod(shipment.id, orderKey, expectedCod, connection);
      await this.repository.recordEvent({
        shipmentId: shipment.id, orderId: orderKey, actorId: adminUser.id, actorRole: adminUser.role,
        type: previousShipper && Number(previousShipper) !== assignedId ? "reassigned" : "assigned",
        from: previousStatus, to: "assigned", note: String(note || "").trim() || `Đã phân công cho ${shipper.fullName}.`,
        metadata: { shipperId: assignedId }
      }, connection);
      await this.auditRepository?.recordEvent({ actorId: adminUser?.id, actorRole: adminUser?.role, module: "shipping", action: "shipping.assign", entityType: "order", entityId: orderKey, entityLabel: order.order_code || String(orderKey), summary: "Đơn hàng đã được phân công nhân viên giao hàng.", changes: { previousStatus, status: "assigned", previousShipperId: previousShipper, shipperId: assignedId } }, connection);
      return { shipmentId: shipment.id, shipperId: assignedId, status: "assigned", estimatedDeliveryDays: Number(shipment.estimated_delivery_days), estimatedDeliveryDate: shipment.estimated_delivery_date };
    });
  }

  async listMyShipments(shipperId, query = {}) {
    const page = parsePagination(query);
    const status = ["assigned", "accepted", "picked_up", "in_transit", "delivered", "failed", "returning", "returned"].includes(query.status) ? query.status : "all";
    const result = await this.repository.listShipperShipments(shipperId, { ...page, status });
    return { items: result.items, pagination: createPaginationMeta(page, result.totalItems) };
  }

  async getMyShipment(shipmentId, shipperId) {
    const shipment = await this.repository.getShipperShipment(positiveId(shipmentId), shipperId);
    if (!shipment) throw new AppError("Không tìm thấy chuyến giao được phân công cho bạn.", 404, "SHIPMENT_NOT_FOUND");
    return { shipment, events: await this.repository.listShipmentEvents(shipment.id) };
  }

  async updateMyShipment(shipmentId, payload = {}, shipper) {
    const nextStatus = String(payload.status || "").trim().toLowerCase();
    const failureReason = String(payload.reason || "").trim();
    if (!["accepted", "picked_up", "in_transit", "delivered", "failed"].includes(nextStatus)) throw new AppError("Trạng thái giao hàng không hợp lệ.", 422, "INVALID_SHIPMENT_STATUS");
    if (nextStatus === "failed" && failureReason.length < 5) throw new AppError("Vui lòng nhập lý do giao thất bại.", 422, "SHIPMENT_FAILURE_REASON_REQUIRED");
    if (payload.proofImageUrl) throw new AppError("Upload delivery evidence through the assigned shipment proof endpoint.", 422, "PRIVATE_MEDIA_UPLOAD_REQUIRED");
    const proofImageUrl = null;
    return this.transactionRunner(async (connection) => {
      const shipment = await this.lockShipmentOrderFirst(shipmentId, connection, shipper.id);
      if (!shipment || Number(shipment.shipper_id) !== Number(shipper.id)) throw new AppError("Chuyến giao không được phân công cho tài khoản này.", 404, "SHIPMENT_NOT_FOUND");
      if (["cancelled", "refunded"].includes(String(shipment.order_status || "").toLowerCase())) throw new AppError("Đơn hàng đã đóng; không thể tiếp tục giao.", 409, "SHIPMENT_ORDER_ALREADY_CLOSED");
      if (shipment.status === nextStatus) return { shipmentId: Number(shipment.id), status: shipment.status, replayed: true };
      if (!(SHIPPER_TRANSITIONS[shipment.status] || []).includes(nextStatus)) throw new AppError("Không thể chuyển trạng thái giao hàng theo bước này.", 409, "SHIPMENT_TRANSITION_NOT_ALLOWED", { currentStatus: shipment.status, nextStatus });
      const previous = shipment.status;
      await this.repository.updateShipmentStatus(shipment, nextStatus, { reason: failureReason, proofImageUrl }, connection);
      await this.repository.recordEvent({ shipmentId: shipment.id, orderId: shipment.order_id, actorId: shipper.id, actorRole: "SHIPPER", type: nextStatus, from: previous, to: nextStatus, note: nextStatus === "failed" ? failureReason : null, metadata: proofImageUrl ? { proofImageUrl } : null }, connection);
      await this.auditRepository?.recordEvent({ actorId: shipper?.id, actorRole: shipper?.role || "SHIPPER", module: "shipping", action: "shipping.status_change", entityType: "shipment", entityId: shipment.id, entityLabel: shipment.order_code || String(shipment.order_id), severity: nextStatus === "failed" ? "warning" : "info", summary: "Đã cập nhật trạng thái vận chuyển.", changes: { status: `${previous} -> ${nextStatus}` } }, connection);
      let failedAttempts = null;
      if (nextStatus === "failed") {
        failedAttempts = await this.repository.countShipmentFailures(shipment.id, connection);
        if (failedAttempts >= 3) {
          await this.repository.markShipmentReturning(shipment, connection);
          await this.repository.recordEvent({ shipmentId: shipment.id, orderId: shipment.order_id, actorId: null, actorRole: "SYSTEM", type: "return_started", from: "failed", to: "returning", note: "Đã giao không thành công đủ 3 lần; đơn đang được hoàn về cửa hàng.", metadata: { failedAttempts } }, connection);
          await this.notificationService.notifyCustomer(shipment.customer_id, {
            type: "ORDER_RETURNING", title: "Đơn hàng đang được hoàn về cửa hàng",
            message: `Đơn ${shipment.order_code} đã được giao thử 3 lần nhưng chưa thành công. Cửa hàng sẽ cập nhật khi nhận lại hàng.`,
            link: `#orders/${shipment.order_id}`, relatedId: shipment.order_id,
            eventKey: `shipment-return-started:${shipment.id}`
          }, connection);
          return { shipmentId: Number(shipment.id), status: "returning", failedAttempts, replayed: false };
        }
      }
      if (nextStatus === "in_transit" && shipment.order_status !== "shipping") {
        await this.repository.updateOrderStatus(shipment.order_id, "shipping", "Đơn hàng bắt đầu được giao.", shipper.id, connection);
        await this.auditRepository?.recordEvent({ actorId: shipper?.id, actorRole: shipper?.role || "SHIPPER", module: "order", action: "order.status_change", entityType: "order", entityId: shipment.order_id, entityLabel: shipment.order_code || String(shipment.order_id), summary: "Đơn hàng bắt đầu được giao.", changes: { status: `${shipment.order_status} -> shipping` } }, connection);
        await this.notificationService.notifyCustomer(shipment.customer_id, { type: "ORDER_SHIPPING", title: "Đơn hàng đang được giao", message: `Đơn ${shipment.order_code} đang trên đường đến bạn.`, link: `#orders/${shipment.order_id}`, relatedId: shipment.order_id, eventKey: `shipment-in-transit:${shipment.id}` }, connection);
      }
      if (nextStatus === "delivered" && shipment.order_status !== "completed") {
        await this.repository.updateOrderStatus(shipment.order_id, "completed", "Đơn hàng được giao thành công.", shipper.id, connection);
        await this.flashSaleService.captureOrderReservations(shipment.order_id, connection);
        await this.rewardsService?.syncOrderSettlement(shipment.order_id, connection, shipper.id);
        await this.auditRepository?.recordEvent({ actorId: shipper?.id, actorRole: shipper?.role || "SHIPPER", module: "order", action: "order.status_change", entityType: "order", entityId: shipment.order_id, entityLabel: shipment.order_code || String(shipment.order_id), summary: "Đơn hàng được xác nhận giao thành công.", changes: { status: `${shipment.order_status} -> completed` } }, connection);
        await this.notificationService.notifyCustomer(shipment.customer_id, { type: "ORDER_DELIVERED", title: "Đơn hàng đã giao thành công", message: `Đơn ${shipment.order_code} đã được giao.`, link: `#orders/${shipment.order_id}`, relatedId: shipment.order_id, eventKey: `shipment-delivered:${shipment.id}` }, connection);
      }
      return { shipmentId: Number(shipment.id), status: nextStatus, ...(failedAttempts === null ? {} : { failedAttempts }), replayed: false };
    });
  }

  async confirmCodCollection(shipmentId, payload = {}, shipper) {
    const amount = Number(payload.amount);
    const note = String(payload.note || "").trim();
    if (!Number.isFinite(amount) || amount < 0) throw new AppError("Số tiền COD không hợp lệ.", 422, "INVALID_COD_AMOUNT");
    return this.transactionRunner(async (connection) => {
      const shipment = await this.lockShipmentOrderFirst(shipmentId, connection, shipper.id);
      if (!shipment || Number(shipment.shipper_id) !== Number(shipper.id)) throw new AppError("Chuyến giao không được phân công cho tài khoản này.", 404, "SHIPMENT_NOT_FOUND");
      if (shipment.status !== "delivered") throw new AppError("Chỉ xác nhận COD sau khi giao hàng thành công.", 409, "COD_REQUIRES_DELIVERY");
      if (String(shipment.payment_method || "").toLowerCase() !== "cod") throw new AppError("Đơn này không thanh toán bằng COD.", 409, "SHIPMENT_NOT_COD");
      const cod = await this.repository.findCodForUpdate(shipment.id, connection);
      if (!cod) throw new AppError("Không tìm thấy khoản COD cần thu.", 409, "COD_COLLECTION_NOT_FOUND");
      if (cod.status === "collected" || cod.status === "reconciled") {
        if (Math.abs(Number(cod.collected_amount) - amount) > 0.01) throw new AppError("COD đã được ghi nhận với số tiền khác.", 409, "COD_ALREADY_COLLECTED");
        return { status: cod.status, amount: Number(cod.collected_amount), replayed: true };
      }
      if (Math.abs(Number(cod.expected_amount) - amount) > 0.01) throw new AppError("Số tiền thu phải khớp với tiền COD cần thu.", 409, "COD_AMOUNT_MISMATCH", { expected: Number(cod.expected_amount), received: amount });
      await this.repository.markCodCollected(cod, { amount, actorId: shipper.id, note }, connection);
      await this.auditRepository?.recordEvent({ actorId: shipper?.id, actorRole: shipper?.role || "SHIPPER", module: "payment", action: "payment.cod_collection", entityType: "order", entityId: shipment.order_id, entityLabel: shipment.order_code || String(shipment.order_id), summary: "Shipper ghi nhận đã thu COD; khoản tiền đang chờ cửa hàng đối soát.", changes: { collectionStatus: "pending -> collected", collectedAmount: amount } }, connection);
      await this.notificationService.notifyCustomer(shipment.customer_id, {
        type: "COD_COLLECTED", title: "Đã ghi nhận thu tiền COD",
        message: `Shipper đã ghi nhận thu ${amount.toLocaleString("vi-VN")} ₫ cho đơn ${shipment.order_code}. Cửa hàng sẽ đối soát trước khi cập nhật trạng thái thanh toán.`,
        link: `#orders/${shipment.order_id}`, relatedId: shipment.order_id,
        eventKey: `shipment-cod-collected:${shipment.id}`
      }, connection);
      await this.repository.recordEvent({ shipmentId: shipment.id, orderId: shipment.order_id, actorId: shipper.id, actorRole: "SHIPPER", type: "cod_collected", from: shipment.status, to: shipment.status, note: note || "Shipper xác nhận đã thu đủ COD.", metadata: { amount } }, connection);
      return { status: "collected", amount, replayed: false };
    });
  }

  async uploadProof(shipmentId, file, shipper) {
    if (!file) throw new AppError("Vui lòng chọn ảnh xác nhận.", 422, "DELIVERY_PROOF_REQUIRED");
    const existing = await this.repository.getShipperShipment(positiveId(shipmentId), shipper.id);
    if (!existing) throw new AppError("Chuyến giao không được phân công cho tài khoản này.", 404, "SHIPMENT_NOT_FOUND");
    if (!["picked_up", "in_transit", "delivered"].includes(existing.status)) throw new AppError("Chỉ tải ảnh cho chuyến đã nhận hàng.", 409, "DELIVERY_PROOF_STATUS_INVALID");
    const uploaded = await this.uploadService.createShippingMediaPayload(file, shipper.id, shipper);
    try {
      await this.transactionRunner(async (connection) => {
      const shipment = await this.lockShipmentOrderFirst(shipmentId, connection, shipper.id);
      if (!shipment || Number(shipment.shipper_id) !== Number(shipper.id)) throw new AppError("Chuyến giao không được phân công cho tài khoản này.", 404, "SHIPMENT_NOT_FOUND");
      await this.repository.saveShipmentProof(shipment.id, uploaded.url, connection);
      await this.repository.recordEvent({ shipmentId: shipment.id, orderId: shipment.order_id, actorId: shipper.id, actorRole: "SHIPPER", type: "proof_uploaded", from: shipment.status, to: shipment.status, note: "Shipper tải ảnh xác nhận giao hàng.", metadata: { proofImageUrl: uploaded.url } }, connection);
      });
    } catch (error) {
      try { await this.uploadService.deletePrivateMedia(uploaded.objectKey, "shipping"); } catch { /* Cleanup may be retried from storage inventory. */ }
      throw error;
    }
    return { proofImageUrl: uploaded.url };
  }

  async reconcileCod(shipmentId, admin) {
    if (admin.role !== "ADMIN") throw new AppError("Chỉ quản trị viên được đối soát COD.", 403, "COD_RECONCILE_FORBIDDEN");
    return this.transactionRunner(async (connection) => {
      const shipment = await this.lockShipmentOrderFirst(shipmentId, connection);
      if (!shipment) throw new AppError("Không tìm thấy chuyến giao.", 404, "SHIPMENT_NOT_FOUND");
      if (shipment.status !== "delivered") throw new AppError("Chỉ đối soát COD cho chuyến đã giao thành công.", 409, "COD_RECONCILE_REQUIRES_DELIVERY");
      const cod = await this.repository.findCodForUpdate(shipment.id, connection);
      if (!cod) throw new AppError("Không tìm thấy khoản COD.", 404, "COD_COLLECTION_NOT_FOUND");
      if (cod.status === "reconciled") return { status: "reconciled", replayed: true, amount: Number(cod.collected_amount) };
      if (cod.status !== "collected") throw new AppError("Chỉ đối soát khoản COD đã thu thực tế.", 409, "COD_NOT_COLLECTED");
      await this.repository.markCodReconciled(cod.id, admin.id, connection);
      const paymentConfirmed = await this.repository.confirmReconciledCodPayment(shipment.order_id, admin.id, connection);
      await this.rewardsService?.syncOrderSettlement(shipment.order_id, connection, admin.id);
      await this.repository.recordEvent({ shipmentId: shipment.id, orderId: shipment.order_id, actorId: admin.id, actorRole: "ADMIN", type: "cod_reconciled", from: cod.status, to: "reconciled", note: "Quản trị viên đã đối soát tiền COD.", metadata: { amount: Number(cod.collected_amount) } }, connection);
      await this.auditRepository?.recordEvent({ actorId: admin?.id, actorRole: admin?.role, module: "payment", action: "payment.cod_reconcile", entityType: "shipment", entityId: shipment.id, entityLabel: shipment.order_code || String(shipment.order_id), summary: "Cửa hàng đã đối soát COD và xác nhận thanh toán cho đơn hàng.", changes: { collectionStatus: "collected -> reconciled", paymentStatus: "unpaid -> paid" } }, connection);
      if (paymentConfirmed) await this.notificationService.notifyCustomer(shipment.customer_id, {
        type: "PAYMENT_CONFIRMED", title: "Cửa hàng đã đối soát tiền COD",
        message: `Khoản COD ${Number(cod.collected_amount).toLocaleString("vi-VN")} ₫ của đơn ${shipment.order_code} đã được cửa hàng xác nhận.`,
        link: `#orders/${shipment.order_id}`, relatedId: shipment.order_id,
        eventKey: `shipment-cod-reconciled:${shipment.id}`
      }, connection);
      return { status: "reconciled", replayed: false, amount: Number(cod.collected_amount) };
    });
  }

  async receiveReturnedShipment(shipmentId, admin) {
    if (admin.role !== "ADMIN") throw new AppError("Chỉ quản trị viên được xác nhận hàng hoàn.", 403, "SHIPMENT_RETURN_FORBIDDEN");
    return this.transactionRunner(async (connection) => {
      const shipment = await this.lockShipmentOrderFirst(shipmentId, connection);
      if (!shipment) throw new AppError("Không tìm thấy chuyến giao.", 404, "SHIPMENT_NOT_FOUND");
      if (shipment.status === "returned") return { status: "returned", replayed: true };
      if (["completed", "refunded"].includes(String(shipment.order_status || "").toLowerCase())) throw new AppError("Đơn hàng đã kết thúc; không thể nhận hoàn và cộng lại tồn kho.", 409, "SHIPMENT_ORDER_ALREADY_CLOSED");
      if (shipment.status !== "returning") throw new AppError("Chỉ xác nhận nhận hàng hoàn sau khi đơn đã đủ 3 lần giao thất bại và chuyển sang trạng thái đang hoàn.", 409, "SHIPMENT_NOT_RETURNABLE");
      const cod = await this.repository.findCodForUpdate(shipment.id, connection);
      if (cod?.status === "collected" || cod?.status === "reconciled") throw new AppError("COD đã thu; cần xử lý hoàn tiền trước khi nhận hàng hoàn.", 409, "SHIPMENT_COD_ALREADY_COLLECTED");
      const items = await this.orderRepository.findDetailsByOrderId(shipment.order_id, connection);
      await this.restoreReturnedItems(items, shipment, admin, connection);
      await this.repository.updateShipmentStatus(shipment, "returned", {}, connection);
      if (shipment.order_status !== "cancelled") {
        await this.repository.updateOrderStatus(shipment.order_id, "cancelled", "Đơn giao thất bại và hàng đã được nhận lại tại kho.", admin.id, connection);
        await this.refundCancelledOrderStoreCredit(shipment, admin.id, connection);
        await this.auditRepository?.recordEvent({ actorId: admin?.id, actorRole: admin?.role, module: "order", action: "order.status_change", entityType: "order", entityId: shipment.order_id, entityLabel: shipment.order_code || String(shipment.order_id), severity: "warning", summary: "Đơn được đóng sau khi kho xác nhận đã nhận hàng hoàn.", changes: { status: `${shipment.order_status} -> cancelled`, inventoryRestored: true } }, connection);
      }
      await this.repository.voidPendingCod(shipment.id, connection);
      await this.repository.recordEvent({ shipmentId: shipment.id, orderId: shipment.order_id, actorId: admin.id, actorRole: "ADMIN", type: "return_received", from: "returning", to: "returned", note: "Kho xác nhận đã nhận lại hàng hoàn.", metadata: { inventoryRestored: true } }, connection);
      await this.auditRepository?.recordEvent({ actorId: admin?.id, actorRole: admin?.role, module: "shipping", action: "shipping.status_change", entityType: "shipment", entityId: shipment.id, entityLabel: shipment.order_code || String(shipment.order_id), severity: "warning", summary: "Kho đã nhận hàng hoàn và cập nhật tồn kho.", changes: { status: "returning -> returned", inventoryRestored: true } }, connection);
      await connection.execute("INSERT INTO order_histories (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)", [shipment.order_id, shipment.order_status, "Kho đã nhận hàng hoàn; tồn kho được cộng lại một lần.", admin.id]);
      return { status: "returned", replayed: false, itemCount: items.length };
    });
  }

  async processExpiredFailedDeliveries() {
    const shipmentIds = await this.repository.listExpiredReturningShipmentIds(100);
    let processed = 0;
    for (const shipmentId of shipmentIds) {
      await this.transactionRunner(async (connection) => {
        const shipment = await this.lockShipmentOrderFirst(shipmentId, connection);
        if (!shipment || shipment.status !== "returning") return;
        const orderStatus = String(shipment.order_status || "").toLowerCase();
        if (["completed", "cancelled", "refunded"].includes(orderStatus)) return;
        const failedAttempts = await this.repository.countShipmentFailures(shipment.id, connection);
        if (failedAttempts < 3 || !await this.repository.isShipmentEstimateExpired(shipment.id, connection)) return;

        const note = "Đơn giao thất bại sau 3 lần thử và đã tới ngày giao tối đa; đơn được đóng, chờ kho xác nhận nhận hàng hoàn.";
        await this.repository.updateOrderStatus(shipment.order_id, "cancelled", note, null, connection);
        await this.refundCancelledOrderStoreCredit(shipment, null, connection);
        await this.flashSaleService.releaseOrderReservations(shipment.order_id, connection);
        await this.auditRepository?.recordEvent({ actorId: null, actorRole: "SYSTEM", module: "order", action: "order.status_change", entityType: "order", entityId: shipment.order_id, entityLabel: shipment.order_code || String(shipment.order_id), severity: "warning", summary: "Đơn tự chuyển sang thất bại sau ba lần giao không thành công và quá hạn giao.", changes: { status: `${shipment.order_status} -> cancelled`, failedAttempts } }, connection);
        await this.repository.voidPendingCod(shipment.id, connection);
        await this.repository.recordEvent({
          shipmentId: shipment.id,
          orderId: shipment.order_id,
          actorId: null,
          actorRole: "SYSTEM",
          type: "delivery_failed",
          from: "returning",
          to: "returning",
          note,
          metadata: { failedAttempts, estimatedDeliveryDate: shipment.estimated_delivery_date }
        }, connection);
        if (shipment.customer_id) {
          await this.notificationService.notifyCustomer(shipment.customer_id, {
            type: "ORDER_DELIVERY_FAILED",
            title: "Đơn hàng giao không thành công",
            message: `Đơn ${shipment.order_code} đã giao thử 3 lần và chuyển hoàn về cửa hàng. Kho sẽ cập nhật sau khi nhận lại hàng.`,
            link: `#orders/${shipment.order_id}`,
            relatedId: shipment.order_id,
            eventKey: `shipment-delivery-failed:${shipment.id}`
          }, connection);
        }
        if (["paid", "partial"].includes(String(shipment.payment_status || "").toLowerCase())) {
          await this.notificationService.notifyAdmin({
            type: "ORDER_DELIVERY_FAILED",
            title: "Đơn đã thanh toán cần xử lý hoàn tiền",
            message: `Đơn ${shipment.order_code} giao thất bại sau 3 lần; cần kiểm tra và xử lý hoàn tiền riêng.`,
            link: `#orders/${shipment.order_id}`,
            relatedId: shipment.order_id,
            eventKey: `shipment-delivery-refund-review:${shipment.id}`
          }, connection);
        }
        processed += 1;
      });
    }
    return { processed };
  }

  async lockShipmentOrderFirst(shipmentId, connection, shipperId = null) {
    const id = positiveId(shipmentId);
    if (!id) return null;
    let orderId;
    if (shipperId !== null) {
      const assigned = await this.repository.getShipperShipment(id, shipperId);
      if (!assigned) return null;
      orderId = positiveId(assigned.orderId);
    } else {
      orderId = await this.repository.findShipmentOrderId(id);
    }
    if (!orderId || !await this.repository.findOrderForUpdate(orderId, connection)) return null;
    return this.repository.findShipmentForUpdate(id, connection);
  }

  async refundCancelledOrderStoreCredit(shipment, actorId, connection) {
    const amount = Number(shipment.store_credit_applied_amount || 0);
    const customerId = Number(shipment.customer_id);
    const orderId = Number(shipment.order_id);
    if (amount <= 0 || !customerId || !orderId) return;
    await this.storeCreditRepository?.applyDelta({
      userId: customerId, amountDelta: amount, sourceType: "order_cancellation", sourceId: orderId,
      idempotencyKey: `order:${orderId}:store-credit-reversal`,
      note: `Hoàn số dư N&L đã dùng cho đơn ${shipment.order_code || orderId} giao thất bại.`, actorId
    }, connection);
  }

  async restoreReturnedItems(items, shipment, admin, connection) {
    const normalized = items.map((item) => ({ ...item, productId: Number(item.productId || item.product_id), variantId: item.variantId ?? item.variant_id ?? null, quantity: Number(item.quantity) })).sort((a, b) => a.productId - b.productId || Number(a.variantId || 0) - Number(b.variantId || 0) || Number(a.id) - Number(b.id));
    const products = new Map(); const variants = new Map();
    for (const productId of [...new Set(normalized.map((item) => item.productId))]) {
      const product = await this.inventoryRepository.lockProduct(productId, connection);
      if (!product) throw new AppError("Không tìm thấy sản phẩm để nhận hàng hoàn.", 409, "RETURN_PRODUCT_NOT_FOUND");
      products.set(productId, product);
    }
    await resolveLegacyVariantReferences(normalized, (sql, params) => connection.execute(sql, params));
    normalized.sort((a, b) => a.productId - b.productId || Number(a.variantId || 0) - Number(b.variantId || 0) || Number(a.id) - Number(b.id));
    for (const variantId of [...new Set(normalized.map((item) => item.variantId).filter(Boolean))]) {
      const item = normalized.find((entry) => entry.variantId === variantId);
      const variant = await this.inventoryRepository.lockVariant(item.productId, variantId, connection);
      if (!variant) throw new AppError("SKU đã bị xóa hoặc không còn khả dụng để nhận hàng hoàn.", 409, "RETURN_VARIANT_NOT_FOUND", { variantId });
      variants.set(variantId, variant);
    }
    for (const item of normalized) {
      const { productId, variantId, quantity } = item;
      if (!Number.isInteger(quantity) || quantity < 1) throw new AppError("Chi tiết số lượng hàng hoàn không hợp lệ.", 409, "RETURN_ITEM_INVALID");
      const leaf = variantId ? variants.get(variantId) : products.get(productId);
      const before = Number(leaf.stock || 0); const after = before + quantity;
      if (!await this.inventoryRepository.updateStock({ productId, variantId, stock: after }, connection)) throw new AppError("Không thể cộng hàng hoàn vào tồn kho.", 409, "RETURN_STOCK_UPDATE_FAILED");
      await this.repository.reduceSold(productId, variantId, quantity, connection);
      await this.inventoryRepository.insertMovement({ productId, variantId, sku: leaf.sku || item.productSku, productName: item.productName || products.get(productId).name, size: item.size || leaf.size, color: item.color || leaf.color, type: "return", delta: quantity, stockBefore: before, stockAfter: after, reason: "Nhận hàng hoàn thực tế tại kho", actorId: admin.id, orderId: shipment.order_id, orderDetailId: item.id, referenceKey: `shipment-return:${shipment.id}:detail:${item.id}` }, connection);
    }
  }

  async getCustomerTracking(orderId, customerId) { return this.repository.getCustomerTracking(positiveId(orderId), customerId); }
}

function normalizeShipper(payload, creating) {
  const email = String(payload.email || "").trim().toLowerCase();
  const fullName = String(payload.fullName || payload.full_name || "").trim();
  const phone = String(payload.phone || "").trim();
  const password = String(payload.password || "");
  const vehicleType = String(payload.vehicleType || payload.vehicle_type || "").trim() || null;
  const vehiclePlate = String(payload.vehiclePlate || payload.vehicle_plate || "").trim().toUpperCase() || null;
  const serviceAreaProvided = Object.prototype.hasOwnProperty.call(payload, "serviceArea") || Object.prototype.hasOwnProperty.call(payload, "service_area");
  const serviceArea = serviceAreaProvided ? String(payload.serviceArea ?? payload.service_area ?? "").trim() || null : null;
  const serviceAreasProvided = Object.prototype.hasOwnProperty.call(payload, "serviceAreas") || Object.prototype.hasOwnProperty.call(payload, "service_areas");
  const serviceAreas = serviceAreasProvided ? normalizeShipperServiceAreas(payload.serviceAreas ?? payload.service_areas) : [];
  const status = payload.status === "inactive" ? "inactive" : "active";
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new AppError("Email shipper không hợp lệ.", 422, "INVALID_SHIPPER_EMAIL");
  if (!fullName || fullName.length > 150) throw new AppError("Họ tên shipper là bắt buộc.", 422, "INVALID_SHIPPER_NAME");
  if (phone && !/^\+?[0-9\s().-]{8,20}$/.test(phone)) throw new AppError("Số điện thoại shipper không hợp lệ.", 422, "INVALID_SHIPPER_PHONE");
  if (serviceArea && serviceArea.length > 255) throw new AppError("Khu vực phụ trách không được vượt quá 255 ký tự.", 422, "INVALID_SHIPPER_SERVICE_AREA");
  if (serviceAreas.length > 6000) throw new AppError("Số khu vực phụ trách vượt giới hạn.", 422, "INVALID_SHIPPER_SERVICE_AREAS");
  if (creating && password.length < 8 || password && password.length < 8) throw new AppError("Mật khẩu cần tối thiểu 8 ký tự.", 422, "INVALID_SHIPPER_PASSWORD");
  return { email, fullName, phone: phone || null, password, vehicleType, vehiclePlate, serviceArea, serviceAreaProvided, serviceAreas, serviceAreasProvided, status, isAvailable: payload.isAvailable !== false && status === "active" };
}

function normalizeShipperServiceAreas(value) {
  if (!Array.isArray(value)) throw new AppError("Danh sách khu vực phụ trách không hợp lệ.", 422, "INVALID_SHIPPER_SERVICE_AREAS");
  if (value.length > 6000) throw new AppError("Số khu vực phụ trách vượt giới hạn.", 422, "INVALID_SHIPPER_SERVICE_AREAS");
  const seen = new Set();
  const areas = value.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new AppError("Thông tin khu vực phụ trách không hợp lệ.", 422, "INVALID_SHIPPER_SERVICE_AREAS");
    const regionLevel = String(item.regionLevel || item.region_level || "").trim();
    const regionCode = String(item.regionCode || item.region_code || "").trim();
    const provinceCode = String(item.provinceCode || item.province_code || "").trim();
    const regionName = String(item.regionName || item.region_name || "").trim();
    const provinceName = String(item.provinceName || item.province_name || "").trim();
    if (!["province", "ward"].includes(regionLevel) || !/^\d{1,16}$/.test(regionCode) || !/^\d{1,16}$/.test(provinceCode) || !regionName || regionName.length > 150 || !provinceName || provinceName.length > 150) {
      throw new AppError("Thông tin tỉnh/thành hoặc phường/xã không hợp lệ.", 422, "INVALID_SHIPPER_SERVICE_AREAS");
    }
    if (regionLevel === "province" && regionCode !== provinceCode) throw new AppError("Mã tỉnh/thành phụ trách không khớp.", 422, "INVALID_SHIPPER_SERVICE_AREAS");
    const key = `${regionLevel}:${regionCode}`;
    if (seen.has(key)) throw new AppError("Danh sách khu vực phụ trách bị trùng.", 422, "INVALID_SHIPPER_SERVICE_AREAS");
    seen.add(key);
    return { regionLevel, regionCode, provinceCode, regionName, provinceName };
  });
  const provinceCoverage = new Set(areas.filter((area) => area.regionLevel === "province").map((area) => area.regionCode));
  if (areas.some((area) => area.regionLevel === "ward" && provinceCoverage.has(area.provinceCode))) {
    throw new AppError("Không cần chọn phường/xã riêng khi đã chọn toàn tỉnh/thành.", 422, "INVALID_SHIPPER_SERVICE_AREAS");
  }
  return areas;
}
function searchTerm(value) { return String(value || "").trim().slice(0, 150); }
function regionCode(value) { const code = String(value || "").trim(); return /^\d{1,16}$/.test(code) ? code : ""; }
function positiveId(value) { const number = Number(value); return Number.isSafeInteger(number) && number > 0 ? number : null; }
function normalizeAdminStatus(value) { return ["unassigned", "assigned", "accepted", "picked_up", "in_transit", "delivered", "failed", "returning", "returned"].includes(String(value || "")) ? String(value) : "all"; }
function isDuplicate(error) { return error?.code === "ER_DUP_ENTRY" || error?.errno === 1062; }
