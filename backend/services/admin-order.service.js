import { AdminOrderRepository } from "../repositories/admin-order.repository.js";
import { InventoryRepository } from "../repositories/inventory.repository.js";
import { ShippingRepository } from "../repositories/shipping.repository.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { BaseService } from "./base.service.js";
import { AppError } from "../utils/app-error.util.js";
import { createPaginationMeta, parsePagination } from "../utils/query-options.util.js";
import { withTransaction } from "../utils/database.util.js";
import { NotificationService } from "./notification.service.js";
import { createDeliveryEstimate } from "../utils/shipping-estimate.util.js";
import { FlashSaleService } from "./flash-sale.service.js";
import { RewardsService } from "./rewards.service.js";
import { StoreCreditRepository } from "../repositories/store-credit.repository.js";

const ORDER_STATUSES = ["pending", "confirmed", "processing", "shipping", "completed", "cancelled", "refunded"];
const ORDER_WORKFLOW = ["pending", "confirmed", "processing", "shipping", "completed"];
const TERMINAL_STATUSES = new Set(["completed", "cancelled", "refunded"]);
const TRANSITIONS = Object.freeze({
  pending: ["confirmed", "processing", "shipping", "completed", "cancelled"],
  confirmed: ["processing", "shipping", "completed", "cancelled"],
  processing: ["shipping", "completed"],
  shipping: ["completed"],
  completed: [],
  cancelled: [],
  refunded: []
});
const ORDER_STATUS_LABELS = Object.freeze({
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  processing: "Đang xử lý",
  shipping: "Đang giao",
  completed: "Hoàn thành",
  cancelled: "Đã hủy",
  refunded: "Đã hoàn tiền"
});

export class AdminOrderService extends BaseService {
  constructor(repository = new AdminOrderRepository(), notificationService = new NotificationService(), transactionRunner = withTransaction, inventoryRepository = null, shippingRepository = null, flashSaleService = null, rewardsService = null, storeCreditRepository = null) {
    super(repository);
    this.notificationService = notificationService;
    this.withTransaction = transactionRunner;
    this.inventoryRepository = inventoryRepository || (repository instanceof AdminOrderRepository ? new InventoryRepository() : null);
    this.shippingRepository = shippingRepository || (repository instanceof AdminOrderRepository ? new ShippingRepository() : null);
    this.flashSaleService = flashSaleService || (repository instanceof AdminOrderRepository ? new FlashSaleService() : { releaseOrderReservations: async () => {}, captureOrderReservations: async () => {} });
    this.rewardsService = rewardsService || (repository instanceof AdminOrderRepository ? new RewardsService() : null);
    this.storeCreditRepository = storeCreditRepository || (repository instanceof AdminOrderRepository ? new StoreCreditRepository() : null);
    this.auditRepository = repository instanceof AdminOrderRepository ? auditLogRepository : null;
  }

  async listOrders(query = {}) {
    const options = normalizeListOptions(query);
    const [orders, totalItems] = await Promise.all([
      this.repository.findAll(options),
      this.repository.countAll(options)
    ]);
    return {
      orders: orders.map((order) => order.toJSON()),
      pagination: createPaginationMeta(options, totalItems)
    };
  }

  async getOrderDetail(orderId) {
    const order = await this.repository.findById(orderId);
    if (!order) throw new AppError("Order was not found.", 404, "ADMIN_ORDER_NOT_FOUND");
    const [items, payments, histories, codCollection] = await Promise.all([
      this.repository.findItemsByOrderId(orderId),
      this.repository.findPaymentByOrderId(orderId),
      this.repository.findHistoriesByOrderId(orderId),
      this.shippingRepository?.getCodCollectionByOrder?.(orderId) || null
    ]);
    return {
      order: order.toJSON(),
      items: items.map((item) => item.toJSON()),
      payment: payments[0]?.toJSON() || null,
      payments: payments.map((payment) => payment.toJSON()),
      histories: histories.map((history) => history.toJSON()),
      codCollection
    };
  }

  async updateOrderStatus(orderId, status, adminUser, note = null) {
    if (!ORDER_STATUSES.includes(status)) {
      throw new AppError("Order status is invalid.", 422, "INVALID_ORDER_STATUS");
    }
    await this.withTransaction(async (connection) => {
      const order = await this.repository.findById(orderId, connection, true);
      if (!order) throw new AppError("Order was not found.", 404, "ADMIN_ORDER_NOT_FOUND");
      if (order.orderKind === "exchange") throw new AppError("Đơn đổi được cập nhật theo luồng đổi trả; không chỉnh trạng thái ở luồng đơn bán thường.", 409, "EXCHANGE_ORDER_MANAGED_BY_RETURN_FLOW");
      const allowedStatuses = TRANSITIONS[order.status] || [];
      if (status === order.status) return;
      if (status === "cancelled") {
        throw new AppError("Use the order cancellation flow to cancel this order.", 409, "ORDER_CANCEL_REQUIRES_CANCEL_FLOW", {
          currentStatus: order.status
        });
      }
      if (TERMINAL_STATUSES.has(order.status)) {
        throw new AppError("Order status transition is not allowed.", 409, "ORDER_STATUS_TRANSITION_NOT_ALLOWED", {
          currentStatus: order.status,
          nextStatus: status,
          allowedStatuses
        });
      }
      const transitionSteps = getForwardTransitionSteps(order.status, status);
      if (!transitionSteps.length || !allowedStatuses.includes(status)) {
        throw new AppError("Order status transition is not allowed.", 409, "ORDER_STATUS_TRANSITION_NOT_ALLOWED", {
          currentStatus: order.status,
          nextStatus: status,
          allowedStatuses
        });
      }
      const targetLabel = orderStatusLabel(status);
      for (const stepStatus of transitionSteps) {
        await this.repository.updateStatus(orderId, stepStatus, connection);
        await this.repository.createOrderHistory({
          orderId: Number(orderId),
          status: stepStatus,
          note: buildStatusHistoryNote({ stepStatus, targetStatus: status, targetLabel, note }),
          changedBy: adminUser.id
        }, connection);
      }
      if (["confirmed", "processing", "shipping"].includes(status)) {
        await this.autoAssignOrderToAreaShipper(order, adminUser, connection);
      }
      if (status === "completed") {
        await this.flashSaleService.captureOrderReservations(orderId, connection);
        await this.rewardsService?.syncOrderSettlement(orderId, connection, adminUser.id);
      }
      await this.auditRepository?.recordEvent({ actorId: adminUser?.id, actorRole: adminUser?.role, module: "order", action: "order.status_change", entityType: "order", entityId: orderId, entityLabel: order.orderCode || order.order_code || order.code || String(orderId), summary: "Đã cập nhật trạng thái đơn hàng.", changes: { status: `${order.status} -> ${status}` } }, connection);
    });
    return this.getOrderDetail(orderId);
  }

  async autoAssignOrderToAreaShipper(order, adminUser, connection) {
    const repository = this.shippingRepository;
    if (!repository?.findAvailableShipperForOrder) return null;
    const existing = await repository.findShipmentByOrderForUpdate(order.id, connection);
    if (existing) return existing;
    const shipper = await repository.findAvailableShipperForOrder(order.shippingAddress, connection);
    if (!shipper) return null;

    const estimate = createDeliveryEstimate();
    const shipmentId = await repository.createShipment(order.id, shipper.id, estimate, connection);
    const codAmount = String(order.paymentMethod || "").toLowerCase() === "cod"
      && String(order.paymentStatus || "").toLowerCase() !== "paid"
      ? Number(order.grandTotal || 0)
      : 0;
    await repository.createPendingCod(shipmentId, order.id, codAmount, connection);
    await repository.recordEvent({
      shipmentId,
      orderId: Number(order.id),
      actorId: adminUser.id,
      actorRole: adminUser.role || "ADMIN",
      type: "assigned",
      from: "unassigned",
      to: "assigned",
      note: `Tự động phân công cho ${shipper.fullName} theo khu vực giao hàng.`,
      metadata: { shipperId: Number(shipper.id), estimatedDeliveryDays: estimate.days, estimatedDeliveryDate: estimate.date }
    }, connection);
    await this.auditRepository?.recordEvent({ actorId: adminUser?.id, actorRole: adminUser?.role || "ADMIN", module: "shipping", action: "shipping.assign", entityType: "order", entityId: order.id, entityLabel: order.orderCode || order.order_code || String(order.id), summary: "Đơn đã tự động phân công shipper theo khu vực.", changes: { shipmentStatus: "unassigned -> assigned", shipperId: Number(shipper.id), estimatedDeliveryDays: estimate.days } }, connection);
    return { shipmentId, shipperId: Number(shipper.id), ...estimate };
  }

  async cancelOrder(orderId, reason, adminUser) {
    await this.withTransaction(async (connection) => {
      const order = await this.repository.findById(orderId, connection, true);
      if (!order) throw new AppError("Order was not found.", 404, "ADMIN_ORDER_NOT_FOUND");
      if (order.orderKind === "exchange") throw new AppError("Đơn đổi được xử lý trong luồng đổi trả và không thể hủy như đơn bán thường.", 409, "EXCHANGE_ORDER_MANAGED_BY_RETURN_FLOW");
      if (!["pending", "confirmed"].includes(order.status)) {
        throw new AppError("This order can no longer be cancelled.", 409, "ORDER_CANNOT_BE_CANCELLED", {
          currentStatus: order.status
        });
      }
      const shipment = await this.shippingRepository?.findShipmentByOrderForUpdate?.(orderId, connection);
      if (shipment) throw new AppError("Đơn hàng đã được phân công vận chuyển; hãy xử lý chuyến giao trước khi hủy.", 409, "ORDER_SHIPMENT_ALREADY_ASSIGNED");
      const normalizedPaymentStatus = String(order.paymentStatus || "").trim().toLowerCase();
      const payments = await this.repository.findPaymentByOrderId(orderId, connection);
      const hasSuccessfulPayment = payments.some((payment) => ["paid", "success", "completed", "succeeded"].includes(String(payment.status || "").trim().toLowerCase()));
      const storeCreditAppliedAmount = Number(order.storeCreditAppliedAmount || 0);
      const externallyPaidAmount = Math.max(0, Number(order.paidAmount || 0) - storeCreditAppliedAmount);
      const paidEntirelyWithStoreCredit = String(order.paymentMethod || "").toLowerCase() === "store_credit"
        && storeCreditAppliedAmount >= Number(order.grandTotal || 0) - 0.009;
      if (!paidEntirelyWithStoreCredit && (["paid", "success", "completed", "succeeded"].includes(normalizedPaymentStatus)
        || externallyPaidAmount > 0.009
        || hasSuccessfulPayment)) {
        throw new AppError("Paid orders must use the refund flow before cancellation.", 409, "ORDER_PAID_CANNOT_BE_CANCELLED");
      }
      await this.cancelLockedOrder(order, reason || "Order cancelled by administrator.", adminUser, connection);
      if (Number(order.storeCreditAppliedAmount || 0) > 0) {
        await this.storeCreditRepository?.applyDelta({
          userId: Number(order.customerId), amountDelta: Number(order.storeCreditAppliedAmount),
          sourceType: "order_cancellation", sourceId: Number(order.id),
          idempotencyKey: `order:${order.id}:store-credit-reversal`,
          note: `Hoàn số dư N&L đã dùng cho đơn ${order.orderCode || order.id} bị hủy.`, actorId: adminUser.id
        }, connection);
      }
      await this.rewardsService?.syncOrderSettlement(orderId, connection, adminUser.id);
      await this.flashSaleService.releaseOrderReservations(orderId, connection);
      await this.auditRepository?.recordEvent({ actorId: adminUser?.id, actorRole: adminUser?.role, module: "order", action: "order.cancel", entityType: "order", entityId: orderId, entityLabel: order.orderCode || order.order_code || order.code || String(orderId), severity: "warning", summary: "Đơn hàng đã được hủy; tồn kho được xử lý trong cùng giao dịch.", changes: { status: `${order.status} -> cancelled` } }, connection);
    });
    return this.getOrderDetail(orderId);
  }

  async getOrderPayments(orderId) {
    const order = await this.repository.findById(orderId);
    if (!order) throw new AppError("Order was not found.", 404, "ADMIN_ORDER_NOT_FOUND");
    const payments = await this.repository.findPaymentByOrderId(orderId);
    return payments.map((payment) => payment.toJSON());
  }

  async cancelLockedOrder(order, reason, adminUser, connection) {
    const items = await this.repository.findItemsByOrderId(order.id, connection);
    await this.repository.restoreInventory(items, connection);
    await this.inventoryRepository?.recordCancellationMovements?.(items, adminUser.id, connection);
    await this.repository.updateCancelled(order.id, connection);
    await this.repository.cancelOpenPaymentTransactions(order.id, connection);
    await this.repository.createOrderHistory({
      orderId: order.id, status: "cancelled", note: reason, changedBy: adminUser.id
    }, connection);
    await this.notificationService.notifyAdmin({
      type: "ORDER_CANCELLED",
      title: "Đơn hàng bị hủy",
      message: `Đơn ${order.orderCode} đã bị hủy. Lý do: ${reason}`,
      link: "#orders",
      relatedId: order.id,
      eventKey: `order-cancelled:${order.id}`
    }, connection);
  }
}

function getForwardTransitionSteps(currentStatus, targetStatus) {
  const currentIndex = ORDER_WORKFLOW.indexOf(currentStatus);
  const targetIndex = ORDER_WORKFLOW.indexOf(targetStatus);
  if (currentIndex < 0 || targetIndex < 0 || targetIndex <= currentIndex) return [];
  return ORDER_WORKFLOW.slice(currentIndex + 1, targetIndex + 1);
}

function buildStatusHistoryNote({ stepStatus, targetStatus, targetLabel, note }) {
  if (stepStatus !== targetStatus) {
    return `Tự động hoàn tất bước trung gian khi quản trị viên chọn ${targetLabel}.`;
  }
  return note || `Quản trị viên cập nhật trạng thái đơn hàng thành ${orderStatusLabel(stepStatus)}.`;
}

function orderStatusLabel(status) {
  return ORDER_STATUS_LABELS[status] || status;
}

function normalizeListOptions(query) {
  const pagination = parsePagination(query);
  return {
    ...pagination,
    search: String(query.search || "").trim(),
    status: query.status || null,
    paymentStatus: query.paymentStatus || null,
    paymentMethod: query.paymentMethod || null,
    dateFrom: query.dateFrom || null,
    dateTo: query.dateTo || null,
    sortBy: query.sortBy || "createdAt",
    sortDirection: String(query.sortDirection || query.sortOrder || "desc").toLowerCase() === "asc" ? "asc" : "desc"
  };
}

export { ORDER_STATUSES, TRANSITIONS as ADMIN_ORDER_TRANSITIONS };




