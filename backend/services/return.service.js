import crypto from "node:crypto";
import { InventoryRepository } from "../repositories/inventory.repository.js";
import { ReturnRepository } from "../repositories/return.repository.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { UploadService } from "./upload.service.js";
import { databaseClient } from "../utils/database.util.js";
import { AppError } from "../utils/app-error.util.js";
import { RewardsService } from "./rewards.service.js";
import { StoreCreditRepository } from "../repositories/store-credit.repository.js";

const RETURN_WINDOW_DAYS = 7;
const ACTIVE_REQUEST_STATUSES = new Set(["requested", "approved", "pickup_assigned", "pickup_accepted", "pickup_in_progress", "awaiting_warehouse", "inspected", "refund_prepared", "exchange_delivery_assigned", "exchange_delivery_in_progress", "exchange_delivery_failed"]);
const ALLOWED_REASONS = new Set(["wrong_item", "damaged", "not_as_described", "size", "quality", "other"]);

export class ReturnService {
  constructor(repository = new ReturnRepository(), inventoryRepository = new InventoryRepository(), uploadService = new UploadService(), transactionRunner = (callback) => databaseClient.withTransaction(callback), rewardsService = null) {
    this.repository = repository;
    this.inventoryRepository = inventoryRepository;
    this.uploadService = uploadService;
    this.transactionRunner = transactionRunner;
    this.rewardsService = rewardsService || (repository instanceof ReturnRepository ? new RewardsService() : null);
    this.auditRepository = repository instanceof ReturnRepository ? auditLogRepository : null;
    this.storeCreditRepository = repository instanceof ReturnRepository ? new StoreCreditRepository() : null;
  }

  async customerEligibility(orderIdValue, customerIdValue) {
    const orderId = positiveId(orderIdValue);
    const customerId = positiveId(customerIdValue);
    if (!orderId || !customerId) throw invalid("Order is invalid.");
    const order = await this.repository.findCustomerOrder(orderId, customerId);
    if (!order) throw notFound("Order was not found.", "RETURN_ORDER_NOT_FOUND");
    const items = await this.repository.listCustomerOrderItems(orderId, customerId);
    const receivedAt = order.completed_at || order.updated_at;
    const deadline = receivedAt ? new Date(new Date(receivedAt).getTime() + RETURN_WINDOW_DAYS * 86400000) : null;
    const eligible = String(order.status).toLowerCase() === "completed" && deadline && deadline.getTime() >= Date.now();
    return {
      orderId: Number(order.id), orderCode: order.order_code, orderStatus: order.status,
      grandTotal: Number(order.grand_total || 0), paidAmount: Number(order.paid_amount || 0),
      subtotal: Number(order.subtotal || 0), shippingFee: Number(order.shipping_fee || 0), paymentMethod: order.payment_method,
      eligible: Boolean(eligible), returnWindowDays: RETURN_WINDOW_DAYS, receivedAt,
      deadlineAt: deadline && !Number.isNaN(deadline.getTime()) ? deadline.toISOString() : null,
      items: items.map((item) => ({ ...item, eligibleQuantity: eligible ? item.availableQuantity : 0 }))
    };
  }

  customerList(orderIdValue, customerIdValue) {
    const orderId = positiveId(orderIdValue); const customerId = positiveId(customerIdValue);
    if (!orderId || !customerId) throw invalid("Order is invalid.");
    return this.repository.getCustomerRequestList(orderId, customerId);
  }

  customerRequests(customerIdValue) {
    const customerId = positiveId(customerIdValue);
    if (!customerId) throw invalid("Customer session is invalid.");
    return this.repository.getCustomerRequests(customerId);
  }

  async customerStoreCredit(customerIdValue) {
    const customerId = positiveId(customerIdValue);
    if (!customerId) throw invalid("Customer session is invalid.");
    return { balance: await this.repository.getCustomerStoreCreditBalance(customerId) };
  }

  async customerDetail(requestIdValue, customerIdValue) {
    const requestId = positiveId(requestIdValue); const customerId = positiveId(customerIdValue);
    if (!requestId || !customerId) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
    const request = await this.repository.getRequest(requestId);
    if (!request || Number(request.customer_id) !== customerId) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
    return this.loadDetail(request, false);
  }

  async exchangeCatalog(query = {}) {
    const search = String(query.search || "").trim().slice(0, 80);
    if (search.length < 2) return [];
    return this.repository.listExchangeCatalog(search);
  }

  async createRequest(customerIdValue, payload = {}, files = [], principal = null) {
    const customerId = positiveId(customerIdValue);
    if (!customerId) throw invalid("Customer session is invalid.");
    const orderId = positiveId(payload.orderId);
    if (!orderId) throw invalid("Order is invalid.");
    const requestType = String(payload.requestType || "refund").trim().toLowerCase();
    if (!["refund", "exchange"].includes(requestType)) throw invalid("Return type is invalid.");
    const reasonCode = String(payload.reasonCode || "").trim().toLowerCase();
    if (!ALLOWED_REASONS.has(reasonCode)) throw invalid("Please select a return reason.");
    const note = String(payload.customerNote || "").trim();
    if (note.length > 1000) throw invalid("The note may contain up to 1,000 characters.");
    const requestKey = String(payload.requestKey || "").trim();
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(requestKey)) throw invalid("Request key is invalid.");
    const items = normalizeRequestItems(payload.items, requestType);
    const exchangePaymentMethod = normalizeExchangePaymentMethod(payload.exchangePaymentMethod);
    const exchangeSurplusMethod = normalizeExchangeSurplusMethod(payload.exchangeSurplusMethod);
    const exchangeSurplusDetails = normalizeExchangeSurplusDetails(payload.exchangeSurplusDetails);
    const media = await this.uploadFiles(files, false, customerId, principal);
    let uploaded = media;

    try {
      let requestId;
      let inserted = false;
      try {
        requestId = await this.transactionRunner(async (connection) => {
          const existing = await this.repository.findRequestByCustomerKey(customerId, requestKey, connection);
          if (existing) return existing;
          const order = await this.repository.findCustomerOrder(orderId, customerId, connection, true);
          if (!order) throw notFound("Order was not found.", "RETURN_ORDER_NOT_FOUND");
          assertReturnEligible(order);
          const orderItems = await this.repository.listCustomerOrderItems(orderId, customerId, connection);
          const byId = new Map(orderItems.map((item) => [item.orderDetailId, item]));
          if (requestType === "exchange" && items.length !== 1) throw invalid("An exchange request may include one product at a time.");

          const replacements = requestType === "exchange" ? await this.validateReplacement(items[0], connection) : new Map();
          for (const item of items) {
            const orderItem = byId.get(item.orderDetailId);
            if (!orderItem || item.quantity > orderItem.availableQuantity) throw new AppError("Requested quantity exceeds the unreturned quantity in this order.", 409, "RETURN_QUANTITY_EXCEEDED", { orderDetailId: item.orderDetailId, availableQuantity: orderItem?.availableQuantity || 0 });
            item.productId = orderItem.productId;
            item.productName = orderItem.productName;
            item.productSku = orderItem.productSku;
            item.size = orderItem.size;
            item.color = orderItem.color;
            item.replacement = replacements.get(item.orderDetailId) || null;
          }

          const settlement = requestType === "exchange"
            ? calculateExchangeSettlement(order, items[0], byId.get(items[0].orderDetailId))
            : { dueAmount: 0, surplusAmount: 0 };
          if (settlement.dueAmount > 0 && !exchangePaymentMethod) throw invalid("Chọn cách thanh toán phần chênh lệch cần trả thêm.");
          if (settlement.surplusAmount > 0 && !exchangeSurplusMethod) throw invalid("Chọn cách nhận lại phần tiền thừa.");
          if (settlement.surplusAmount > 0 && exchangeSurplusMethod === "credit_card" && !isCreditCardPayment(order.payment_method)) {
            throw invalid("Chỉ có thể hoàn về thẻ tín dụng khi đơn gốc đã thanh toán bằng thẻ.");
          }
          if (settlement.surplusAmount > 0 && ["bank_transfer", "momo"].includes(exchangeSurplusMethod)) {
            validateSurplusPayoutDetails(exchangeSurplusMethod, exchangeSurplusDetails);
          }

          const code = createReturnCode();
          const id = await this.repository.insertRequest({
            requestCode: code, orderId, customerId, requestType, reasonCode, customerNote: note || null, requestKey,
            exchangeDueAmount: settlement.dueAmount, exchangeSurplusAmount: settlement.surplusAmount,
            exchangePaymentStatus: settlement.dueAmount > 0 ? "pending" : "not_required",
            exchangePaymentMethod: settlement.dueAmount > 0 ? exchangePaymentMethod : null,
            exchangeSurplusMethod: settlement.surplusAmount > 0 ? exchangeSurplusMethod : null,
            exchangeSurplusDetails: settlement.surplusAmount > 0 ? exchangeSurplusDetails : null,
            exchangeSurplusStatus: settlement.surplusAmount > 0 ? "pending" : "not_required"
          }, connection);
          inserted = true;
          for (const item of items) await this.repository.insertRequestItem(id, item, connection);
          if (uploaded.length) await this.repository.insertMedia(id, uploaded, connection);
          await this.repository.recordEvent({ requestId: id, actorId: customerId, actorRole: "CUSTOMER", type: "requested", to: "requested", note: note || reasonCode, metadata: { requestType, itemCount: items.length } }, connection);
          return id;
        });
      } catch (error) {
        if (!isDuplicate(error)) throw error;
        const existingId = await this.repository.findRequestByCustomerKey(customerId, requestKey, null);
        if (!existingId) throw error;
        requestId = existingId;
        inserted = false;
      }
      if (!inserted) await this.deleteUploaded(uploaded);
      uploaded = [];
      const saved = await this.repository.getRequest(requestId);
      if (saved && (String(saved.customer_request_key) !== requestKey || Number(saved.order_id) !== orderId || Number(saved.customer_id) !== customerId)) {
        throw new AppError("This request key belongs to a different return request.", 409, "RETURN_REQUEST_CONFLICT");
      }
      return this.loadDetail(saved, false);
    } catch (error) {
      await this.deleteUploaded(uploaded);
      throw error;
    }
  }

  async adminDashboard() { return this.repository.dashboard(); }
  async adminShippers(query = {}) {
    return this.repository.listActiveShippers({
      limit: boundedInt(query.limit, 1, 250, 100),
      wardCode: normalizeRegionCode(query.wardCode),
      provinceCode: normalizeRegionCode(query.provinceCode)
    });
  }

  async adminList(query = {}) {
    const page = boundedInt(query.page, 1, 100000, 1);
    const limit = boundedInt(query.limit, 1, 100, 20);
    const status = normalizeStatus(query.status);
    const requestType = ["refund", "exchange"].includes(String(query.requestType || "")) ? String(query.requestType) : "all";
    const result = await this.repository.listAdmin({ page, limit, search: String(query.search || "").trim().slice(0, 120), status, requestType });
    return { items: result.items, pagination: { page, limit, total: result.totalItems, pages: Math.ceil(result.totalItems / limit) } };
  }

  async adminDetail(requestIdValue) {
    const requestId = positiveId(requestIdValue);
    if (!requestId) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
    const request = await this.repository.getRequest(requestId);
    if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
    return this.loadDetail(request, true);
  }

  async decide(requestIdValue, payload = {}, actor) {
    const requestId = positiveId(requestIdValue);
    const decision = String(payload.decision || "").trim().toLowerCase();
    const note = String(payload.note || "").trim().slice(0, 1000);
    if (!requestId || !["approve", "reject"].includes(decision)) throw invalid("Return decision is invalid.");
    return this.transactionRunner(async (connection) => {
      const request = await this.repository.lockRequest(requestId, connection);
      if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
      if (request.status !== "requested") throw new AppError("This request has already been reviewed.", 409, "RETURN_ALREADY_REVIEWED");
      if (decision === "reject" && note.length < 5) throw invalid("Please enter a clear reason for rejecting the request.");
      const next = decision === "approve" ? "approved" : "rejected";
      if (decision === "approve") {
        const items = await this.repository.getRequestItemsForUpdate(requestId, connection);
        for (const item of items) await this.repository.updateApprovedQuantity(item.id, Number(item.quantity_requested), connection);
      }
      await this.repository.updateRequestStatus(requestId, request.status, next, actor.id, note || (decision === "approve" ? "Return request approved." : null), connection);
      return { request: await this.getDetailInTransaction(requestId, connection) };
    });
  }

  async assignPickup(requestIdValue, payload = {}, actor) {
    return this.assignTask(requestIdValue, payload.shipperId, actor, "pickup");
  }

  async assignExchangeDelivery(requestIdValue, payload = {}, actor) {
    const requestId = positiveId(requestIdValue);
    const shipperId = positiveId(payload.shipperId);
    if (!requestId || !shipperId) throw invalid("Return request and shipper are required.");
    return this.transactionRunner(async (connection) => {
      const request = await this.repository.lockRequest(requestId, connection);
      if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
      if (request.request_type !== "exchange" || !["inspected", "exchange_delivery_failed"].includes(request.status)) throw new AppError("Only inspected or retryable exchange requests can be dispatched.", 409, "EXCHANGE_NOT_READY");
      if (Number(request.exchange_due_amount || 0) > 0 && request.exchange_payment_status !== "paid") {
        throw new AppError("Confirm the additional exchange payment before assigning delivery.", 409, "EXCHANGE_PAYMENT_REQUIRED", { amountDue: Number(request.exchange_due_amount) });
      }
      const shipper = await this.repository.getActiveShipper(shipperId, connection);
      if (!shipper) throw notFound("Active shipper was not found.", "RETURN_SHIPPER_NOT_FOUND");
      const items = await this.repository.getRequestItemsForUpdate(requestId, connection);
      if (items.length !== 1 || !Number(items[0].quantity_received)) throw new AppError("There are no received items to exchange.", 409, "EXCHANGE_QUANTITY_NOT_RECEIVED");
      const item = items[0];
      const exchangeOrder = await this.repository.ensureExchangeChildOrder(request, item, actor.id, connection);
      if (exchangeOrder.created) {
        await this.repository.recordEvent({ requestId, actorId: actor.id, actorRole: actor.role || "ADMIN", type: "exchange_order_created", from: request.status, to: request.status, note: `Đã tạo đơn đổi ${exchangeOrder.orderCode} từ đơn gốc ${request.order_code}.`, metadata: { exchangeOrderId: exchangeOrder.id, exchangeOrderCode: exchangeOrder.orderCode } }, connection);
      }
      const [existingRows] = await connection.execute("SELECT * FROM return_logistics_tasks WHERE request_id = ? AND task_type = 'exchange_delivery' LIMIT 1 FOR UPDATE", [requestId]);
      const existingTask = existingRows[0];
      if (existingTask?.inventory_issued_at && existingTask.status !== "returned") throw new AppError("The previous replacement item must be received back by the store before another delivery can be assigned.", 409, "EXCHANGE_PREVIOUS_ITEM_OUTSTANDING");
      if (existingTask && !["unassigned", "failed", "returned"].includes(existingTask.status)) throw new AppError("An exchange delivery task is already active or complete.", 409, "EXCHANGE_DELIVERY_ALREADY_ACTIVE");
      const taskId = await this.repository.createOrReassignTask(requestId, "exchange_delivery", shipperId, actor.id, connection);
      const task = await this.repository.lockTask(taskId, connection);
      if (task.inventory_issued_at) throw new AppError("The replacement item is already on a delivery task.", 409, "EXCHANGE_INVENTORY_ALREADY_ISSUED");
      await this.adjustStock({
        productId: Number(item.replacement_product_id), variantId: item.replacement_variant_id ? Number(item.replacement_variant_id) : null, orderId: exchangeOrder.id,
        delta: -Number(item.quantity_received), type: "exchange", actorId: actor.id, actorRole: actor.role,
        requestId, taskId, attempt: Number(task.attempt_count), productName: item.replacement_name_snapshot,
        sku: item.replacement_sku_snapshot, size: item.replacement_size_snapshot, color: item.replacement_color_snapshot,
        reason: `Xuất hàng đổi cho yêu cầu ${request.request_code}`
      }, connection);
      await this.repository.markInventoryIssued(taskId, connection);
      await this.repository.updateRequestStatus(requestId, request.status, "exchange_delivery_assigned", actor.id, "Replacement delivery assigned to shipper.", connection);
      await this.repository.recordTaskAssignment(requestId, taskId, actor.id, actor.role, "Replacement delivery assigned.", connection);
      return { request: await this.getDetailInTransaction(requestId, connection) };
    });
  }

  async confirmExchangePayment(requestIdValue, payload = {}, actor) {
    const requestId = positiveId(requestIdValue);
    const reference = String(payload.reference || "").trim();
    if (!requestId || reference.length < 4 || reference.length > 120) throw invalid("Nhập mã giao dịch xác nhận khoản thanh toán thêm.");
    return this.transactionRunner(async (connection) => {
      const request = await this.repository.lockRequest(requestId, connection);
      if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
      if (request.request_type !== "exchange" || !["inspected", "exchange_delivery_failed"].includes(request.status)
        || Number(request.exchange_due_amount || 0) <= 0 || request.exchange_payment_status !== "pending") {
        throw new AppError("This exchange request has no additional payment awaiting confirmation.", 409, "EXCHANGE_PAYMENT_NOT_PENDING");
      }
      const items = await this.repository.getRequestItemsForUpdate(requestId, connection);
      if (items.length !== 1 || Number(items[0].quantity_received || 0) <= 0) {
        throw new AppError("The store must record the received exchange item before confirming payment.", 409, "EXCHANGE_QUANTITY_NOT_RECEIVED");
      }
      await this.repository.confirmExchangePayment(requestId, { reference, actorId: actor.id }, connection);
      await this.repository.recordEvent({ requestId, actorId: actor.id, actorRole: actor.role || "ADMIN", type: "exchange_payment_confirmed", from: request.status, to: request.status, note: `Đã xác nhận thanh toán phần chênh lệch ${Number(request.exchange_due_amount).toLocaleString("vi-VN")}đ · ${reference}.`, metadata: { amount: Number(request.exchange_due_amount), reference } }, connection);
      await this.queueExchangeDelivery(requestId, items, actor, connection);
      return { request: await this.getDetailInTransaction(requestId, connection) };
    });
  }

  async assignTask(requestIdValue, shipperIdValue, actor, taskType) {
    const requestId = positiveId(requestIdValue); const shipperId = positiveId(shipperIdValue);
    if (!requestId || !shipperId) throw invalid("Return request and shipper are required.");
    return this.transactionRunner(async (connection) => {
      const request = await this.repository.lockRequest(requestId, connection);
      if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
      if (taskType !== "pickup" || !["approved", "pickup_failed"].includes(request.status)) throw new AppError("Approve the return request before assigning a pickup.", 409, "RETURN_PICKUP_NOT_READY");
      const shipper = await this.repository.getActiveShipper(shipperId, connection);
      if (!shipper) throw notFound("Active shipper was not found.", "RETURN_SHIPPER_NOT_FOUND");
      const taskId = await this.repository.createOrReassignTask(requestId, taskType, shipperId, actor.id, connection);
      await this.repository.updateRequestStatus(requestId, request.status, "pickup_assigned", actor.id, "Return pickup assigned to shipper.", connection);
      await this.repository.recordTaskAssignment(requestId, taskId, actor.id, actor.role, "Return pickup assigned.", connection);
      return { request: await this.getDetailInTransaction(requestId, connection) };
    });
  }

  async queueExchangeDelivery(requestId, items, actor, connection) {
    const request = await this.repository.lockRequest(requestId, connection);
    if (!request || request.request_type !== "exchange" || items.length !== 1 || Number(items[0].quantity_received || 0) <= 0) return null;
    if (Number(request.exchange_due_amount || 0) > 0 && request.exchange_payment_status !== "paid") return null;
    const exchangeOrder = await this.repository.ensureExchangeChildOrder(request, items[0], actor?.id, connection);
    if (exchangeOrder.created) {
      await this.repository.recordEvent({ requestId, actorId: actor?.id, actorRole: actor?.role || "SYSTEM", type: "exchange_order_created", from: request.status, to: request.status, note: `Đã tạo đơn đổi ${exchangeOrder.orderCode} từ đơn gốc ${request.order_code}.`, metadata: { exchangeOrderId: exchangeOrder.id, exchangeOrderCode: exchangeOrder.orderCode } }, connection);
    }
    const task = await this.repository.ensureUnassignedExchangeDeliveryTask(requestId, actor?.id, connection);
    if (task.created) {
      const item = items[0];
      const note = "Sản phẩm đổi đã sẵn sàng, đang chờ cửa hàng phân công shipper.";
      await this.repository.insertTaskEvent({ taskId: task.taskId, requestId, actorId: actor?.id, actorRole: actor?.role || "SYSTEM", type: "ready_for_assignment", from: null, to: "unassigned", note }, connection);
      await this.repository.recordEvent({ requestId, actorId: actor?.id, actorRole: actor?.role || "SYSTEM", type: "exchange_delivery_ready", from: request.status, to: request.status, note, metadata: { taskId: task.taskId, exchangeOrderId: exchangeOrder.id, exchangeOrderCode: exchangeOrder.orderCode, replacementProductId: Number(item.replacement_product_id), quantity: Number(item.quantity_received) } }, connection);
    }
    return { ...task, exchangeOrder };
  }

  async inspectReturn(requestIdValue, payload = {}, actor) {
    const requestId = positiveId(requestIdValue);
    const inspectedItems = normalizeInspection(payload.items);
    const note = String(payload.note || "").trim().slice(0, 1000);
    if (!requestId || !inspectedItems.length) throw invalid("Inspection quantities are required.");
    return this.transactionRunner(async (connection) => {
      const request = await this.repository.lockRequest(requestId, connection);
      if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
      const tasks = await this.repository.listTasks(requestId, connection);
      const pickup = tasks.find((task) => task.taskType === "pickup");
      if (!pickup || pickup.status !== "delivered") throw new AppError("The pickup task has not been handed over to the store.", 409, "RETURN_PICKUP_NOT_HANDED_OVER");
      const items = await this.repository.getRequestItemsForUpdate(requestId, connection);
      const exchangeTask = tasks.find((task) => task.taskType === "exchange_delivery");
      const canRepairEmptyExchangeInspection = request.request_type === "exchange"
        && request.status === "inspected"
        && !exchangeTask
        && items.length === 1
        && Number(items[0].quantity_received || 0) === 0;
      if (request.status === "inspected" && !canRepairEmptyExchangeInspection) {
        return { request: await this.getDetailInTransaction(requestId, connection), replayed: true };
      }
      if (request.status !== "awaiting_warehouse" && !canRepairEmptyExchangeInspection) {
        throw new AppError("The return must be handed to the store before inspection.", 409, "RETURN_NOT_AT_WAREHOUSE");
      }
      if (items.length !== inspectedItems.length) throw invalid("Inspection must include every requested product line.");
      const supplied = new Map(inspectedItems.map((item) => [item.returnItemId, item]));
      if (request.request_type === "exchange" && items.reduce((total, item) => total + Number(supplied.get(Number(item.id))?.received || 0), 0) <= 0) {
        throw new AppError("Enter the quantity actually received before confirming an exchange inspection.", 422, "EXCHANGE_RECEIVED_QUANTITY_REQUIRED");
      }
      let exchangeSettlement = null;
      for (const item of items) {
        const counts = supplied.get(Number(item.id));
        if (!counts || counts.received > Number(item.quantity_approved) || counts.restockable > counts.received) throw invalid("Received or restockable quantity is outside the approved amount.");
        await this.repository.updateInspection(item.id, counts.received, counts.restockable, connection);
        item.quantity_received = counts.received;
        item.quantity_restockable = counts.restockable;
        if (counts.restockable > 0) {
          await this.restoreReturnedStock(item, counts.restockable, requestId, actor.id, request.request_code, connection);
        }
      }
      if (request.request_type === "exchange") {
        const item = items[0];
        const received = supplied.get(Number(item.id))?.received || 0;
        exchangeSettlement = calculateExchangeSettlement(request, { quantity: received }, { unitPrice: item.unit_price }, Number(item.replacement_unit_price_snapshot || 0));
        await this.repository.updateExchangeSettlement(requestId, {
          dueAmount: exchangeSettlement.dueAmount, surplusAmount: exchangeSettlement.surplusAmount,
          paymentStatus: exchangeSettlement.dueAmount > 0 ? "pending" : "not_required",
          surplusStatus: exchangeSettlement.surplusAmount > 0 ? "pending" : "not_required"
        }, connection);
      }
      if (canRepairEmptyExchangeInspection) {
        const received = items.reduce((total, item) => total + Number(supplied.get(Number(item.id))?.received || 0), 0);
        await this.repository.recordEvent({ requestId, actorId: actor.id, actorRole: actor.role || "ADMIN", type: "exchange_inspection_corrected", from: "inspected", to: "inspected", note: note || `Cửa hàng cập nhật số lượng đã nhận là ${received}; hệ thống đã tính lại khoản chênh lệch.`, metadata: { receivedQuantity: received, dueAmount: exchangeSettlement?.dueAmount || 0, surplusAmount: exchangeSettlement?.surplusAmount || 0 } }, connection);
      } else {
        await this.repository.updateRequestStatus(requestId, request.status, "inspected", actor.id, note || "Return item inspection completed.", connection);
      }
      if (request.request_type === "exchange") await this.queueExchangeDelivery(requestId, items, actor, connection);
      return { request: await this.getDetailInTransaction(requestId, connection), replayed: false };
    });
  }

  async prepareRefund(requestIdValue, payload = {}, actor) {
    const requestId = positiveId(requestIdValue);
    const amount = money(payload.amount);
    const method = String(payload.method || "").trim().toLowerCase();
    const note = String(payload.note || "").trim().slice(0, 500);
    const idempotencyKey = String(payload.idempotencyKey || "").trim();
    if (!requestId || amount <= 0 || method !== "bank_transfer") throw invalid("Refunds must be made by external bank transfer.");
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(idempotencyKey)) throw invalid("Refund request key is invalid.");
    return this.transactionRunner(async (connection) => {
      const request = await this.repository.lockRequest(requestId, connection);
      if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
      if (request.status !== "inspected" || request.request_type !== "refund") throw new AppError("Only inspected refund requests can be prepared for payment.", 409, "RETURN_REFUND_NOT_READY");
      const items = await this.repository.getRequestItemsForUpdate(requestId, connection);
      const grossItemValue = items.reduce((sum, item) => sum + Number(item.unit_price || 0) * Number(item.quantity_received || 0), 0);
      const subtotal = Number(request.subtotal || 0);
      const orderItemValueFactor = subtotal > 0 ? Math.max(0, (Number(request.grand_total || 0) - Number(request.shipping_fee || 0)) / subtotal) : 0;
      const requestedValue = grossItemValue * orderItemValueFactor;
      const alreadyRefunded = await this.repository.sumCompletedRefunds(request.order_id, connection);
      const alreadyPrepared = await this.repository.sumPreparedRefunds(request.order_id, connection);
      const paid = Math.max(0, Number(request.paid_amount || 0));
      const maxRefund = Math.max(0, Math.min(requestedValue, paid - alreadyRefunded - alreadyPrepared));
      if (amount > maxRefund) throw new AppError("Refund amount exceeds the amount received or the remaining paid balance.", 409, "RETURN_REFUND_AMOUNT_EXCEEDED", { maxRefund });
      const refundId = await this.repository.createRefund({ requestId, amount, method, note, idempotencyKey, actorId: actor.id }, connection);
      await this.repository.updateRequestStatus(requestId, request.status, "refund_prepared", actor.id, note || "Refund prepared; payment has not yet been confirmed.", connection);
      return { refundId, amount, status: "prepared", request: await this.getDetailInTransaction(requestId, connection) };
    });
  }

  async completeRefund(refundIdValue, payload = {}, actor, proofFile) {
    const refundId = positiveId(refundIdValue);
    const reference = String(payload.transactionReference || "").trim();
    const note = String(payload.note || "").trim().slice(0, 500);
    if (!refundId || reference.length < 4 || reference.length > 120) throw invalid("Enter a valid external transaction reference.");
    if (!proofFile) throw new AppError("Upload a payment confirmation image before marking the refund complete.", 422, "RETURN_REFUND_PROOF_REQUIRED");
    const uploaded = await this.uploadFiles([proofFile], true, actor.id, actor);
    try {
      const result = await this.transactionRunner(async (connection) => {
        // Lock the shared order before any refund/request row. This keeps all
        // completions for an order on the same lock path and avoids deadlocks
        // with the current-read completed-refund scan below.
        const target = await this.repository.getRefund(refundId, connection);
        if (!target) throw notFound("Prepared refund was not found.", "RETURN_REFUND_NOT_FOUND");
        if (!await this.repository.lockOrder(target.order_id, connection)) throw notFound("Order was not found.", "ORDER_NOT_FOUND");
        const refund = await this.repository.findRefundForUpdate(refundId, connection);
        if (!refund) throw notFound("Prepared refund was not found.", "RETURN_REFUND_NOT_FOUND");
        if (Number(refund.request_id) !== Number(target.request_id) || Number(refund.order_id) !== Number(target.order_id)) {
          throw new AppError("Refund order linkage changed during confirmation.", 409, "RETURN_REFUND_CONFLICT");
        }
        const request = await this.repository.lockRequest(refund.request_id, connection);
        if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
        if (refund.status === "completed") {
          if (String(refund.transaction_reference || "") !== reference) throw new AppError("This refund has already been completed with another reference.", 409, "RETURN_REFUND_ALREADY_COMPLETED");
          return { replayed: true, requestId: Number(refund.request_id), refundId };
        }
        if (refund.status !== "prepared") throw new AppError("Only a prepared refund can be confirmed.", 409, "RETURN_REFUND_NOT_PREPARED");
        const proof = uploaded[0];
        if (request.request_type === "exchange") {
          await this.repository.updateRefundCompleted(refundId, { reference, proofUrl: proof.url, proofObjectKey: proof.objectKey, actorId: actor.id }, connection);
          await this.repository.updateExchangeSurplusStatus(refund.request_id, "paid", connection);
          await this.repository.recordEvent({ requestId: refund.request_id, actorId: actor.id, actorRole: "ADMIN", type: "exchange_surplus_refunded", from: request.status, to: request.status, note: `Đã hoàn phần tiền thừa ${Number(refund.amount).toLocaleString("vi-VN")}đ · ${reference}.`, metadata: { refundId, amount: Number(refund.amount), method: refund.method, transactionReference: reference, proofUrl: proof.url } }, connection);
          await this.auditRepository?.recordEvent({ actorId: actor?.id, actorRole: actor?.role || "ADMIN", module: "payment", action: "exchange.surplus.complete", entityType: "refund", entityId: refundId, entityLabel: request.request_code || String(refund.request_id), summary: "Đã xác nhận hoàn phần chênh lệch của yêu cầu đổi hàng.", changes: { status: "prepared -> completed" } }, connection);
          return { replayed: false, requestId: Number(refund.request_id), refundId };
        }
        const paid = Math.max(0, Number(request.paid_amount || 0));
        // The current refund is still prepared here. The locked order serializes
        // balance checks for all refunds belonging to the same order.
        const completedBefore = await this.repository.sumCompletedRefunds(request.order_id, connection);
        const refundAmount = Number(refund.amount);
        if (refundAmount > paid - completedBefore) throw new AppError("The order has insufficient remaining paid balance for this refund.", 409, "RETURN_REFUND_AMOUNT_EXCEEDED");
        const fullyRefunded = completedBefore + refundAmount >= paid - 0.009;
        await this.repository.updateRefundCompleted(refundId, { reference, proofUrl: proof.url, proofObjectKey: proof.objectKey, actorId: actor.id }, connection);
        await this.repository.updateRefundOrderPayment(request.order_id, fullyRefunded ? "refunded" : request.payment_status, actor.id, `Refund ${reference} confirmed for ${Number(refund.amount).toFixed(2)}. ${note}`.slice(0, 500), connection);
        await this.repository.updateRequestStatus(refund.request_id, request.status, "resolved", actor.id, note || `Refund confirmed with transaction ${reference}.`, connection);
        await this.rewardsService?.applyCompletedRefund({ refundId, orderId: Number(request.order_id), amount: Number(refund.amount), actorId: actor.id, connection });
        await this.repository.recordEvent({ requestId: refund.request_id, actorId: actor.id, actorRole: "ADMIN", type: "refund_completed", from: request.status, to: "resolved", note: `Refund of ${Number(refund.amount).toFixed(2)} confirmed.`, metadata: { refundId, transactionReference: reference, proofUrl: proof.url, amount: Number(refund.amount) } }, connection);
        await this.auditRepository?.recordEvent({ actorId: actor?.id, actorRole: actor?.role || "ADMIN", module: "payment", action: "refund.complete", entityType: "refund", entityId: refundId, entityLabel: request.request_code || String(refund.request_id), summary: "Hoàn tiền đã được xác nhận bằng giao dịch ngoài hệ thống.", changes: { status: "prepared -> completed", orderPaymentStatus: fullyRefunded ? "refunded" : request.payment_status } }, connection);
        return { replayed: false, requestId: Number(refund.request_id), refundId };
      });
      if (result.replayed) await this.deleteUploaded(uploaded);
      uploaded.length = 0;
      return { ...result, request: await this.adminDetail(result.requestId) };
    } catch (error) {
      await this.deleteUploaded(uploaded);
      throw error;
    }
  }

  async receiveExchangeReturn(taskIdValue, actor) {
    const taskId = positiveId(taskIdValue);
    if (!taskId) throw notFound("Exchange delivery task was not found.", "RETURN_TASK_NOT_FOUND");
    return this.transactionRunner(async (connection) => {
      const requestId = await this.getTaskRequestId(taskId, connection);
      if (!requestId) throw notFound("Exchange delivery task was not found.", "RETURN_TASK_NOT_FOUND");
      const request = await this.repository.lockRequest(requestId, connection);
      const task = await this.repository.lockTask(taskId, connection);
      if (!task || task.task_type !== "exchange_delivery") throw notFound("Exchange delivery task was not found.", "RETURN_TASK_NOT_FOUND");
      if (task.status === "returned") return { request: await this.getDetailInTransaction(requestId, connection), replayed: true };
      if (task.status !== "returned_to_store" || !task.inventory_issued_at) throw new AppError("The replacement item must be handed back to the store before stock can be restored.", 409, "EXCHANGE_RETURN_NOT_RECEIVED");
      const items = await this.repository.getRequestItemsForUpdate(requestId, connection);
      for (const item of items) {
        await this.adjustStock({ productId: Number(item.replacement_product_id), variantId: item.replacement_variant_id ? Number(item.replacement_variant_id) : null, orderId: Number(request.exchange_order_id || request.order_id), delta: Number(item.quantity_received), type: "return", actorId: actor.id, actorRole: actor.role, requestId, taskId, attempt: Number(task.attempt_count), productName: item.replacement_name_snapshot, sku: item.replacement_sku_snapshot, size: item.replacement_size_snapshot, color: item.replacement_color_snapshot, reason: `Nhận hàng đổi giao không thành công của ${request.request_code}` }, connection);
      }
      await this.repository.updateTaskStockReturn(taskId, "returned", connection);
      await this.repository.updateRequestStatus(requestId, request.status, "inspected", actor.id, "Replacement item returned to stock after failed delivery.", connection);
      await this.repository.insertTaskEvent({ taskId, requestId, actorId: actor.id, actorRole: "ADMIN", type: "return_received", from: task.status, to: "returned", note: "Store received the undelivered replacement item; stock restored." }, connection);
      return { request: await this.getDetailInTransaction(requestId, connection), replayed: false };
    });
  }

  async shipperTasks(shipperIdValue) {
    const shipperId = positiveId(shipperIdValue);
    if (!shipperId) return [];
    return this.repository.listShipperTasks(shipperId);
  }

  async updateShipperTask(taskIdValue, payload = {}, shipper) {
    const taskId = positiveId(taskIdValue);
    const status = String(payload.status || "").trim().toLowerCase();
    const reason = String(payload.reason || "").trim().slice(0, 500);
    if (!taskId) throw notFound("Return task was not found.", "RETURN_TASK_NOT_FOUND");
    return this.transactionRunner(async (connection) => {
      const requestId = await this.getTaskRequestId(taskId, connection);
      if (!requestId) throw notFound("Return task was not found.", "RETURN_TASK_NOT_FOUND");
      const request = await this.repository.lockRequest(requestId, connection);
      const task = await this.repository.lockTask(taskId, connection);
      if (!task || Number(task.shipper_id) !== Number(shipper.id)) throw notFound("Return task was not found.", "RETURN_TASK_NOT_FOUND");
      const next = allowedTaskTransition(task.task_type, task.status, status);
      if (!next) throw new AppError("This return task cannot move to the requested status.", 409, "RETURN_TASK_TRANSITION_INVALID");
      if (status === "failed" && reason.length < 5) throw invalid("Add a clear reason for the unsuccessful pickup or delivery.");
      if (["delivered", "returned_to_store"].includes(status) && !task.proof_image_url) throw new AppError("Upload a handoff photo before confirming this step.", 409, "RETURN_TASK_PROOF_REQUIRED");
      await this.repository.updateTask(taskId, status, reason || null, null, connection);
      await this.repository.insertTaskEvent({ taskId, requestId, actorId: shipper.id, actorRole: "SHIPPER", type: status, from: task.status, to: status, note: reason || null }, connection);
      if (task.task_type === "pickup") {
        await this.repository.updateRequestStatusForShipper(requestId, next, connection);
        await this.repository.recordEvent({ requestId, actorId: shipper.id, actorRole: "SHIPPER", type: status, from: request.status, to: next, note: reason || null }, connection);
      } else if (status === "delivered") {
        await this.repository.updateExchangeChildOrderStatus(request.exchange_order_id, "completed", "Shipper đã giao thành công sản phẩm đổi.", shipper.id, connection);
        await this.repository.updateRequestStatus(requestId, request.status, "resolved", shipper.id, "Replacement item delivered to customer.", connection);
        await this.repository.recordEvent({ requestId, actorId: shipper.id, actorRole: "SHIPPER", type: "exchange_delivered", from: request.status, to: "resolved", note: "Replacement item delivered to customer." }, connection);
        if (Number(request.exchange_surplus_amount || 0) > 0) {
          if (request.exchange_surplus_method === "store_credit") {
            await this.storeCreditRepository.applyDelta({
              userId: Number(request.customer_id), amountDelta: Number(request.exchange_surplus_amount),
              sourceType: "exchange_surplus", sourceId: requestId, idempotencyKey: `exchange-surplus:${requestId}:store-credit`,
              note: `Hoàn tiền thừa từ yêu cầu đổi ${request.request_code}.`, actorId: shipper.id
            }, connection);
            await this.repository.updateExchangeSurplusStatus(requestId, "credited", connection);
            await this.repository.recordEvent({ requestId, actorId: shipper.id, actorRole: "SYSTEM", type: "exchange_surplus_credited", from: request.status, to: "resolved", note: `Đã cộng ${Number(request.exchange_surplus_amount).toLocaleString("vi-VN")}đ vào số dư N&L để dùng cho đơn sau.` }, connection);
          } else if (["bank_transfer", "momo", "credit_card"].includes(request.exchange_surplus_method)) {
            await this.repository.createRefund({
              requestId, amount: Number(request.exchange_surplus_amount), method: request.exchange_surplus_method,
              note: "Hoàn phần tiền thừa sau khi giao sản phẩm đổi.", idempotencyKey: `exchange-surplus-${requestId}`, actorId: shipper.id
            }, connection);
            await this.repository.updateExchangeSurplusStatus(requestId, "pending", connection);
            await this.repository.recordEvent({ requestId, actorId: shipper.id, actorRole: "SYSTEM", type: "exchange_surplus_pending", from: request.status, to: "resolved", note: "Sản phẩm đổi đã giao; phần tiền thừa đang chờ cửa hàng hoàn theo phương thức đã chọn." }, connection);
          }
        }
      } else if (status === "accepted" || status === "picked_up") {
        if (status === "picked_up") await this.repository.updateExchangeChildOrderStatus(request.exchange_order_id, "shipping", "Shipper đã nhận sản phẩm đổi và đang giao cho khách.", shipper.id, connection);
        const nextRequestStatus = status === "picked_up" ? "exchange_delivery_in_progress" : "exchange_delivery_assigned";
        await this.repository.updateRequestStatusForShipper(requestId, nextRequestStatus, connection);
        await this.repository.recordEvent({ requestId, actorId: shipper.id, actorRole: "SHIPPER", type: `exchange_${status}`, from: request.status, to: nextRequestStatus, note: status === "picked_up" ? "Replacement item is on the way." : "Shipper accepted the exchange delivery." }, connection);
      } else if (status === "failed") {
        if (task.inventory_issued_at && task.status !== "picked_up") {
          const items = await this.repository.getRequestItemsForUpdate(requestId, connection);
          for (const item of items) {
            await this.adjustStock({ productId: Number(item.replacement_product_id), variantId: item.replacement_variant_id ? Number(item.replacement_variant_id) : null, orderId: Number(request.exchange_order_id || request.order_id), delta: Number(item.quantity_received), type: "return", actorId: shipper.id, actorRole: "SHIPPER", requestId, taskId, attempt: Number(task.attempt_count), productName: item.replacement_name_snapshot, sku: item.replacement_sku_snapshot, size: item.replacement_size_snapshot, color: item.replacement_color_snapshot, reason: `Hoàn lại hàng đổi chưa rời kho do giao không thành công ${request.request_code}` }, connection);
          }
          await this.repository.clearInventoryIssued(taskId, connection);
        }
        await this.repository.updateExchangeChildOrderStatus(request.exchange_order_id, "processing", "Đang xử lý lại sau lần giao đổi chưa thành công.", shipper.id, connection);
        await this.repository.updateRequestStatusForShipper(requestId, "exchange_delivery_failed", connection);
        await this.repository.recordEvent({ requestId, actorId: shipper.id, actorRole: "SHIPPER", type: status, from: request.status, to: "exchange_delivery_failed", note: reason }, connection);
      } else if (status === "returned_to_store") {
        await this.repository.updateExchangeChildOrderStatus(request.exchange_order_id, "processing", "Sản phẩm đổi đã được hoàn về cửa hàng để xử lý giao lại.", shipper.id, connection);
        await this.repository.updateRequestStatusForShipper(requestId, "exchange_delivery_failed", connection);
        await this.repository.recordEvent({ requestId, actorId: shipper.id, actorRole: "SHIPPER", type: status, from: request.status, to: "exchange_delivery_failed", note: "Replacement item handed back to the store." }, connection);
      }
      return { taskId, status, requestId };
    });
  }

  async uploadShipperProof(taskIdValue, file, shipper) {
    const taskId = positiveId(taskIdValue);
    if (!taskId || !file) throw invalid("Return task proof image is required.");
    validateMediaFiles([file], true);
    const uploaded = await this.uploadFiles([file], true, shipper.id, shipper);
    try {
      await this.transactionRunner(async (connection) => {
        const requestId = await this.getTaskRequestId(taskId, connection);
        if (!requestId) throw notFound("Return task was not found.", "RETURN_TASK_NOT_FOUND");
        await this.repository.lockRequest(requestId, connection);
        const task = await this.repository.lockTask(taskId, connection);
        if (!task || Number(task.shipper_id) !== Number(shipper.id)) throw notFound("Return task was not found.", "RETURN_TASK_NOT_FOUND");
        if (!["assigned", "accepted", "picked_up", "failed", "returning"].includes(task.status)) throw new AppError("This task no longer accepts handoff evidence.", 409, "RETURN_TASK_CLOSED");
        await this.repository.updateTask(taskId, task.status, task.failure_reason, uploaded[0].url, connection);
        await this.repository.insertTaskEvent({ taskId, requestId, actorId: shipper.id, actorRole: "SHIPPER", type: "proof_uploaded", from: task.status, to: task.status, note: "Handoff proof uploaded.", metadata: { proofImageUrl: uploaded[0].url } }, connection);
      });
      return { proofImageUrl: uploaded[0].url };
    } catch (error) { await this.deleteUploaded(uploaded); throw error; }
  }

  async validateReplacement(item, connection) {
    const productId = positiveId(item.replacementProductId);
    const variantId = item.replacementVariantId == null ? null : positiveId(item.replacementVariantId);
    if (!productId || (item.replacementVariantId != null && !variantId)) throw invalid("Select a replacement product and its size/color.");
    const [products] = await connection.execute(`SELECT p.id, p.name, p.sku, p.stock, p.thumbnail_url, p.price, p.sale_price,
        (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = p.id AND pv.deleted_at IS NULL) AS variant_count
      FROM products p WHERE p.id = ? AND p.deleted_at IS NULL AND p.status = 'active' LIMIT 1`, [productId]);
    const product = products[0];
    if (!product) throw new AppError("Replacement product is no longer available.", 409, "EXCHANGE_PRODUCT_UNAVAILABLE");
    let variant = null;
    if (variantId) {
      const [variants] = await connection.execute(`SELECT id, sku, size, color, stock, price, sale_price FROM product_variants
        WHERE id = ? AND product_id = ? AND deleted_at IS NULL AND status = 'active' AND stock > 0 LIMIT 1`, [variantId, productId]);
      variant = variants[0];
      if (!variant) throw new AppError("Replacement size/color is no longer available.", 409, "EXCHANGE_VARIANT_UNAVAILABLE");
    } else if (Number(product.variant_count) > 0) {
      throw invalid("Choose an available size and color for the replacement product.");
    } else if (Number(product.stock) <= 0) throw new AppError("Replacement product is out of stock.", 409, "EXCHANGE_PRODUCT_OUT_OF_STOCK");
    const unitPrice = effectivePrice(variant, product);
    if (!(unitPrice > 0)) throw new AppError("Replacement product has no valid selling price.", 409, "EXCHANGE_PRICE_UNAVAILABLE");
    return new Map([[item.orderDetailId, { productId, variantId, productName: product.name, productSku: variant?.sku || product.sku, size: variant?.size || null, color: variant?.color || null, unitPrice }]]);
  }

  async restoreReturnedStock(item, quantity, requestId, actorId, requestCode, connection) {
    const productId = Number(item.product_id || 0);
    if (!productId) throw new AppError("The original product is unavailable, so inventory was not changed.", 409, "RETURN_PRODUCT_UNAVAILABLE");
    const variantId = await this.resolveOriginalVariant(item, connection);
    await this.adjustStock({ productId, variantId, orderId: Number(item.order_id), orderDetailId: Number(item.order_detail_id), delta: quantity, type: "return", actorId, actorRole: "ADMIN", requestId, returnItemId: Number(item.id), productName: item.product_name_snapshot, sku: item.sku_snapshot, size: item.size || item.size_snapshot, color: item.color || item.color_snapshot, reason: `Nhận lại hàng đủ điều kiện nhập kho từ ${requestCode}` }, connection);
  }

  async resolveOriginalVariant(item, connection) {
    const raw = item.original_variant_id ?? item.variant_id;
    if (raw == null || raw === "") return null;
    if (/^\d+$/.test(String(raw)) && Number(raw) > 0) return Number(raw);
    const [variants] = await connection.execute(`SELECT id FROM product_variants WHERE product_id = ? AND deleted_at IS NULL
      AND LOWER(size) = LOWER(?) AND LOWER(color) = LOWER(?) ORDER BY id LIMIT 2`, [item.product_id, item.size || item.size_snapshot || "", item.color || item.color_snapshot || ""]);
    if (variants.length !== 1) throw new AppError("The original SKU could not be identified safely; stock was not changed.", 409, "RETURN_ORIGINAL_VARIANT_UNRESOLVED");
    return Number(variants[0].id);
  }

  async adjustStock({ productId, variantId, orderId = null, orderDetailId = null, delta, type, actorId, actorRole = "SYSTEM", requestId, returnItemId = null, taskId = null, attempt = null, productName, sku, size, color, reason }, connection) {
    const product = await this.inventoryRepository.lockProduct(productId, connection);
    if (!product) throw new AppError("Product was deleted; inventory was not changed.", 409, "RETURN_PRODUCT_UNAVAILABLE");
    let variant = null;
    if (variantId) {
      variant = await this.inventoryRepository.lockVariant(productId, variantId, connection);
      if (!variant) throw new AppError("SKU was deleted; inventory was not changed.", 409, "RETURN_VARIANT_UNAVAILABLE");
    } else if (Number(product.variant_count || 0) > 0) {
      throw new AppError("The product has variants; a precise size/color SKU is required.", 409, "RETURN_VARIANT_REQUIRED");
    }
    const before = Number((variant || product).stock || 0);
    const after = before + Number(delta);
    if (after < 0) throw new AppError("Insufficient stock for the replacement SKU.", 409, "RETURN_EXCHANGE_STOCK_INSUFFICIENT", { stock: before, requested: Math.abs(Number(delta)) });
    if (!await this.inventoryRepository.updateStock({ productId, variantId, stock: after }, connection)) throw new AppError("Inventory could not be updated.", 409, "RETURN_INVENTORY_UPDATE_FAILED");
    const referenceKey = taskId
      ? `return:${requestId}:task:${taskId}:attempt:${attempt}:${type === "exchange" ? "exchange-issue" : "exchange-return"}`
      : `return:${requestId}:item:${returnItemId}:restock`;
    await this.inventoryRepository.insertMovement({ productId, variantId, sku: (variant || product).sku || sku, productName: product.name || productName, size: variant?.size || size || null, color: variant?.color || color || null, type, delta, stockBefore: before, stockAfter: after, reason, actorId, orderId, orderDetailId, referenceKey }, connection);
    await this.auditRepository?.recordEvent({ actorId, actorRole, module: "inventory", action: "inventory.adjust", entityType: variantId ? "variant" : "product", entityId: variantId || productId, entityLabel: (variant || product).sku || sku || product.name, summary: type === "return" ? "Hàng hoàn đã được nhập lại kho sau khi tiếp nhận thực tế." : "Kho đã cập nhật tồn cho nghiệp vụ đổi hàng.", changes: { movementType: type, quantity: Math.abs(Number(delta)), stockBefore: before, stockAfter: after, orderId, returnRequestId: requestId } }, connection);
  }

  async loadDetail(request, includePrivate) {
    if (!request) throw notFound("Return request was not found.", "RETURN_REQUEST_NOT_FOUND");
    const [items, media, events, tasks, refunds] = await Promise.all([
      this.repository.listRequestItems(request.id), this.repository.listMedia(request.id),
      this.repository.listEvents(request.id), this.repository.listTasks(request.id), this.repository.listRefunds(request.id)
    ]);
    return {
      id: Number(request.id), requestCode: request.request_code, orderId: Number(request.order_id), orderCode: request.order_code,
      customerId: Number(request.customer_id), customerName: request.customer_name || request.customer_full_name,
      customerEmail: request.customer_email || request.customer_account_email, customerPhone: request.customer_phone,
      requestType: request.request_type, status: request.status, reasonCode: request.reason_code,
      customerNote: request.customer_note, adminNote: request.admin_note,
      paymentStatus: request.payment_status, paymentMethod: request.payment_method,
      paidAmount: Number(request.paid_amount || 0), grandTotal: Number(request.grand_total || 0),
      exchangeDueAmount: Number(request.exchange_due_amount || 0), exchangeSurplusAmount: Number(request.exchange_surplus_amount || 0),
      exchangePaymentStatus: request.exchange_payment_status || "not_required", exchangePaymentMethod: request.exchange_payment_method || null,
      exchangePaymentReference: request.exchange_payment_reference || null, exchangeSurplusMethod: request.exchange_surplus_method || null,
      exchangeSurplusStatus: request.exchange_surplus_status || "not_required",
      exchangeOrder: request.exchange_order_id ? { id: Number(request.exchange_order_id), orderCode: request.exchange_order_code || null, status: request.exchange_order_status || null } : null,
      requestedAt: request.requested_at, reviewedAt: request.reviewed_at, receivedAt: request.received_at,
      inspectedAt: request.inspected_at, resolvedAt: request.resolved_at,
      items, media, events, tasks, refunds,
      ...(includePrivate ? { shippingAddress: parseJson(request.shipping_address), exchangeSurplusDetails: parseJson(request.exchange_surplus_details) } : {})
    };
  }

  async getDetailInTransaction(requestId, connection) {
    const request = await this.repository.getRequest(requestId, connection);
    if (!request) return null;
    const [items, media, events, tasks, refunds] = await Promise.all([
      this.repository.listRequestItems(requestId, connection), this.repository.listMedia(requestId, connection),
      this.repository.listEvents(requestId, connection), this.repository.listTasks(requestId, connection),
      this.repository.listRefunds(requestId, connection)
    ]);
    return { id: Number(request.id), requestCode: request.request_code, orderId: Number(request.order_id), orderCode: request.order_code, customerId: Number(request.customer_id), customerName: request.customer_name || request.customer_full_name, customerPhone: request.customer_phone, requestType: request.request_type, status: request.status, reasonCode: request.reason_code, customerNote: request.customer_note, adminNote: request.admin_note, paymentStatus: request.payment_status, paymentMethod: request.payment_method, paidAmount: Number(request.paid_amount || 0), grandTotal: Number(request.grand_total || 0), exchangeDueAmount: Number(request.exchange_due_amount || 0), exchangeSurplusAmount: Number(request.exchange_surplus_amount || 0), exchangePaymentStatus: request.exchange_payment_status || "not_required", exchangePaymentMethod: request.exchange_payment_method || null, exchangePaymentReference: request.exchange_payment_reference || null, exchangeSurplusMethod: request.exchange_surplus_method || null, exchangeSurplusStatus: request.exchange_surplus_status || "not_required", exchangeSurplusDetails: parseJson(request.exchange_surplus_details), exchangeOrder: request.exchange_order_id ? { id: Number(request.exchange_order_id), orderCode: request.exchange_order_code || null, status: request.exchange_order_status || null } : null, requestedAt: request.requested_at, reviewedAt: request.reviewed_at, receivedAt: request.received_at, inspectedAt: request.inspected_at, resolvedAt: request.resolved_at, items, media, events, tasks, refunds, shippingAddress: parseJson(request.shipping_address) };
  }

  async getTaskRequestId(taskId, connection) {
    const [rows] = await connection.execute("SELECT request_id FROM return_logistics_tasks WHERE id = ? LIMIT 1", [taskId]);
    return rows[0] ? Number(rows[0].request_id) : null;
  }

  async uploadFiles(files, imagesOnly, ownerId, principal) {
    validateMediaFiles(files, imagesOnly);
    const uploaded = [];
    try {
      for (const file of files) uploaded.push(await this.uploadService.createReturnMediaPayload(file, classifyMedia(file), ownerId, principal));
      return uploaded;
    } catch (error) { await this.deleteUploaded(uploaded); throw error; }
  }

  async deleteUploaded(media = []) {
    for (const item of media) {
      if (!item.objectKey) continue;
      try { await this.uploadService.deleteReturnMedia(item.objectKey); } catch { /* Storage cleanup may be retried separately. */ }
    }
  }
}

function normalizeRequestItems(value, requestType) {
  let items = value;
  if (typeof items === "string") { try { items = JSON.parse(items); } catch { items = null; } }
  if (!Array.isArray(items) || items.length < 1 || items.length > 10) throw invalid("Select between 1 and 10 product lines.");
  const seen = new Set();
  return items.map((raw) => {
    const orderDetailId = positiveId(raw?.orderDetailId);
    const quantity = Number(raw?.quantity);
    if (!orderDetailId || !Number.isSafeInteger(quantity) || quantity < 1) throw invalid("Product line or quantity is invalid.");
    if (seen.has(orderDetailId)) throw invalid("A product line was selected more than once.");
    seen.add(orderDetailId);
    return {
      orderDetailId, quantity,
      replacementProductId: requestType === "exchange" ? raw.replacementProductId : null,
      replacementVariantId: requestType === "exchange" ? raw.replacementVariantId ?? null : null
    };
  });
}

function normalizeInspection(value) {
  if (typeof value === "string") { try { value = JSON.parse(value); } catch { value = null; } }
  if (!Array.isArray(value) || !value.length) return [];
  return value.map((raw) => ({ returnItemId: positiveId(raw?.returnItemId), received: Number(raw?.received), restockable: Number(raw?.restockable) }))
    .filter((item) => item.returnItemId && Number.isSafeInteger(item.received) && Number.isSafeInteger(item.restockable) && item.received >= 0 && item.restockable >= 0);
}

function assertReturnEligible(order) {
  if (String(order.status || "").toLowerCase() !== "completed") throw new AppError("Only completed orders can be returned or exchanged.", 409, "RETURN_ORDER_NOT_COMPLETED");
  const receivedAt = order.completed_at || order.updated_at;
  const timestamp = receivedAt instanceof Date ? receivedAt.getTime() : Date.parse(`${String(receivedAt || "").replace(" ", "T")}${String(receivedAt || "").includes("Z") ? "" : "Z"}`);
  if (!Number.isFinite(timestamp) || timestamp + RETURN_WINDOW_DAYS * 86400000 < Date.now()) throw new AppError("The 7-day return window has expired.", 409, "RETURN_WINDOW_EXPIRED", { returnWindowDays: RETURN_WINDOW_DAYS, receivedAt });
}

function validateMediaFiles(files, imagesOnly) {
  if (!files.length) return;
  const images = files.filter((file) => classifyMedia(file) === "image");
  const videos = files.filter((file) => classifyMedia(file) === "video");
  if (images.length > 5 || videos.length > (imagesOnly ? 0 : 1) || files.length > (imagesOnly ? 1 : 6)) throw invalid(imagesOnly ? "Attach one confirmation image." : "Attach up to 5 images and one video.");
  for (const file of images) {
    if (file.size > 5 * 1024 * 1024) throw new AppError("Each image must be 5 MB or smaller.", 413, "RETURN_IMAGE_TOO_LARGE");
    const buffer = file.buffer || Buffer.alloc(0);
    const valid = file.mimetype === "image/jpeg" ? buffer.subarray(0, 3).toString("hex") === "ffd8ff"
      : file.mimetype === "image/png" ? buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        : file.mimetype === "image/webp" ? buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP" : false;
    if (!valid) throw new AppError("Image content does not match an allowed format.", 422, "INVALID_RETURN_IMAGE");
  }
  for (const file of videos) {
    if (imagesOnly || file.size > 20 * 1024 * 1024) throw new AppError("Videos must be 20 MB or smaller.", 413, "RETURN_VIDEO_TOO_LARGE");
    const buffer = file.buffer || Buffer.alloc(0);
    const valid = file.mimetype === "video/mp4" ? buffer.toString("ascii", 4, 8) === "ftyp" : file.mimetype === "video/webm" ? buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3 : false;
    if (!valid) throw new AppError("Video content does not match MP4 or WebM.", 422, "INVALID_RETURN_VIDEO");
  }
}

function classifyMedia(file) {
  if (/^image\/(jpeg|png|webp)$/.test(String(file.mimetype || ""))) return "image";
  if (/^video\/(mp4|webm)$/.test(String(file.mimetype || ""))) return "video";
  throw new AppError("Only JPEG, PNG, WebP, MP4, and WebM evidence is supported.", 422, "INVALID_RETURN_MEDIA");
}

function allowedTaskTransition(type, current, next) {
  const flows = {
    pickup: { assigned: { accepted: "pickup_accepted", failed: "pickup_failed" }, accepted: { picked_up: "pickup_in_progress", failed: "pickup_failed" }, picked_up: { delivered: "awaiting_warehouse" } },
    exchange_delivery: { assigned: { accepted: "exchange_delivery_assigned", failed: "exchange_delivery_failed" }, accepted: { picked_up: "exchange_delivery_in_progress", failed: "exchange_delivery_failed" }, picked_up: { delivered: "resolved", failed: "exchange_delivery_failed" }, failed: { returning: "exchange_delivery_failed" }, returning: { returned_to_store: "exchange_delivery_failed" } }
  };
  return flows[type]?.[current]?.[next] || null;
}

function normalizeStatus(value) {
  const status = String(value || "all");
  return status === "all" || ACTIVE_REQUEST_STATUSES.has(status) || ["refund_prepared", "exchange_delivery_assigned", "exchange_delivery_failed", "resolved", "rejected", "cancelled", "pickup_failed"].includes(status) ? status : "all";
}
function positiveId(value) { const number = Number(value); return Number.isSafeInteger(number) && number > 0 ? number : null; }
function boundedInt(value, min, max, fallback) { const number = Number.parseInt(value, 10); return Number.isInteger(number) ? Math.min(max, Math.max(min, number)) : fallback; }
function normalizeRegionCode(value) { const code = String(value || "").trim(); return /^\d{1,16}$/.test(code) ? code : ""; }
function money(value) { const amount = Number(value); return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0; }
function effectivePrice(row, product = null) {
  const sale = Number(row?.sale_price || 0);
  const price = Number(row?.price || 0);
  const productSale = Number(product?.sale_price || 0);
  const productPrice = Number(product?.price || 0);
  return sale > 0 ? sale : price > 0 ? price : productSale > 0 ? productSale : productPrice;
}
function calculateExchangeSettlement(order, item, orderItem, replacementUnitPrice = null) {
  const quantity = Math.max(0, Number(item?.quantity || 0));
  const subtotal = Number(order?.subtotal || 0);
  const factor = subtotal > 0 ? Math.max(0, (Number(order?.grand_total || 0) - Number(order?.shipping_fee || 0)) / subtotal) : 1;
  const originalValue = Number(orderItem?.unitPrice ?? orderItem?.unit_price ?? 0) * quantity * factor;
  const replacementPrice = Number(replacementUnitPrice ?? item?.replacement?.unitPrice ?? 0);
  const replacementValue = replacementPrice * quantity;
  const difference = Math.round(replacementValue - originalValue);
  return { dueAmount: Math.max(0, difference), surplusAmount: Math.max(0, -difference) };
}
function normalizeExchangePaymentMethod(value) {
  const method = String(value || "").trim().toLowerCase();
  return ["bank_transfer", "momo"].includes(method) ? method : null;
}
function normalizeExchangeSurplusMethod(value) {
  const method = String(value || "").trim().toLowerCase();
  if (!method) return null;
  if (!["bank_transfer", "momo", "credit_card", "store_credit"].includes(method)) throw invalid("Phương thức nhận tiền thừa không hợp lệ.");
  return method;
}
function normalizeExchangeSurplusDetails(value) {
  let details = value;
  if (typeof details === "string") { try { details = JSON.parse(details); } catch { details = null; } }
  if (!details || typeof details !== "object" || Array.isArray(details)) return {};
  return {
    accountName: String(details.accountName || "").trim().slice(0, 120),
    bankName: String(details.bankName || "").trim().slice(0, 120),
    accountNumber: String(details.accountNumber || "").replace(/\s+/g, "").slice(0, 40),
    momoPhone: String(details.momoPhone || "").replace(/[^+\d]/g, "").slice(0, 20)
  };
}
function validateSurplusPayoutDetails(method, details) {
  if (method === "bank_transfer") {
    if (!details.accountName || !details.bankName || !/^\d{6,32}$/.test(details.accountNumber)) throw invalid("Nhập tên chủ tài khoản, ngân hàng và số tài khoản hợp lệ để nhận tiền.");
  } else if (method === "momo" && !/^\+?\d{9,15}$/.test(details.momoPhone)) {
    throw invalid("Nhập số điện thoại MoMo hợp lệ để nhận tiền.");
  }
}
function isCreditCardPayment(value) { return String(value || "").toLowerCase().includes("credit_card"); }
function createReturnCode() { return `RT${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(3).toString("hex").toUpperCase()}`; }
function parseJson(value) { if (!value) return null; if (typeof value === "object") return value; try { return JSON.parse(value); } catch { return null; } }
function isDuplicate(error) { return error?.code === "ER_DUP_ENTRY" || error?.errno === 1062; }
function invalid(message) { return new AppError(message, 422, "INVALID_RETURN_REQUEST"); }
function notFound(message, code) { return new AppError(message, 404, code); }
