/**
 * Order service.
 * It owns order totals, status transitions, history records, payment transactions, and transaction boundaries.
 */
import crypto from "node:crypto";
import { OrderRepository } from "../repositories/order.repository.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { InventoryRepository } from "../repositories/inventory.repository.js";
import { ShippingRepository } from "../repositories/shipping.repository.js";
import { IdempotencyRepository } from "../repositories/idempotency.repository.js";
import { BaseService } from "./base.service.js";
import { AppError } from "../utils/app-error.util.js";
import { logger } from "../utils/logger.util.js";
import { createPaginationMeta, parseQueryOptions } from "../utils/query-options.util.js";
import { withTransaction } from "../utils/database.util.js";
import { normalizeOptionalString } from "../utils/string.util.js";
import { createIdempotencyRequestHash, isCheckoutIdempotencyEnabled, isDuplicateKeyError, requireIdempotencyKey } from "../utils/idempotency.util.js";
import { FlashSaleService } from "./flash-sale.service.js";
import { RewardsService } from "./rewards.service.js";
import { StoreCreditRepository } from "../repositories/store-credit.repository.js";

const ORDER_STATUS = Object.freeze({
  PENDING: "pending",
  CONFIRMED: "confirmed",
  PROCESSING: "processing",
  SHIPPING: "shipping",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
  REFUNDED: "refunded"
});

const PAYMENT_STATUS = Object.freeze({
  UNPAID: "unpaid",
  PARTIAL: "partial",
  PAID: "paid",
  FAILED: "failed",
  REFUNDED: "refunded"
});

const TRANSACTION_STATUS = Object.freeze({
  PENDING: "pending",
  SUCCESS: "success",
  FAILED: "failed",
  REFUNDED: "refunded"
});

const ORDER_QUERY_OPTIONS = Object.freeze({
  allowedSortFields: ["createdAt", "updatedAt", "orderCode", "status", "paymentStatus", "grandTotal", "paidAmount"],
  allowedFilterFields: ["status", "paymentStatus", "paymentMethod", "customerId", "dateFrom", "dateTo"]
});

const STATUS_TRANSITIONS = Object.freeze({
  [ORDER_STATUS.PENDING]: [ORDER_STATUS.CONFIRMED, ORDER_STATUS.CANCELLED],
  [ORDER_STATUS.CONFIRMED]: [ORDER_STATUS.PROCESSING, ORDER_STATUS.CANCELLED],
  [ORDER_STATUS.PROCESSING]: [ORDER_STATUS.SHIPPING],
  [ORDER_STATUS.SHIPPING]: [ORDER_STATUS.COMPLETED],
  [ORDER_STATUS.COMPLETED]: [ORDER_STATUS.REFUNDED],
  [ORDER_STATUS.CANCELLED]: [],
  [ORDER_STATUS.REFUNDED]: []
});

export class OrderService extends BaseService {
  constructor(repository = new OrderRepository(), transactionRunner = withTransaction, idempotencyRepository = new IdempotencyRepository(), idempotencyEnabled = isCheckoutIdempotencyEnabled(), inventoryRepository = null, shippingRepository = null, flashSaleService = null, rewardsService = null, storeCreditRepository = null) {
    super(repository);
    this.transactionRunner = transactionRunner;
    this.idempotencyRepository = idempotencyRepository;
    this.idempotencyEnabled = idempotencyEnabled;
    this.inventoryRepository = inventoryRepository || (repository instanceof OrderRepository ? new InventoryRepository() : null);
    this.shippingRepository = shippingRepository || (repository instanceof OrderRepository ? new ShippingRepository() : null);
    this.flashSaleService = flashSaleService || (repository instanceof OrderRepository ? new FlashSaleService() : { releaseOrderReservations: async () => {}, captureOrderReservations: async () => {} });
    this.rewardsService = rewardsService || (repository instanceof OrderRepository ? new RewardsService() : null);
    this.storeCreditRepository = storeCreditRepository || (repository instanceof OrderRepository ? new StoreCreditRepository() : null);
    this.auditRepository = repository instanceof OrderRepository ? auditLogRepository : null;
  }

  async getOrders(query) {
    const options = parseQueryOptions(query, ORDER_QUERY_OPTIONS);
    const [orders, totalItems] = await Promise.all([
      this.repository.findAll(options),
      this.repository.countAll(options)
    ]);

    return {
      orders: orders.map((order) => order.toJSON()),
      meta: {
        pagination: createPaginationMeta(options.pagination, totalItems),
        search: options.search,
        sort: options.sort,
        filter: options.filter
      }
    };
  }

  async getCustomerOrders(customerId, query) {
    const scopedQuery = {
      ...query,
      customerId
    };

    return this.getOrders(scopedQuery);
  }

  async getOrderById(id) {
    const order = await this.repository.findById(id);

    if (!order) {
      throw new AppError("Order was not found.", 404, "ORDER_NOT_FOUND");
    }

    return order.toJSON();
  }

  async getCustomerOrderById(id, customerId) {
    const order = await this.getOrderById(id);

    if (String(order.customerId) !== String(customerId)) {
      throw new AppError("Order was not found.", 404, "ORDER_NOT_FOUND");
    }

    if (!this.shippingRepository?.getCustomerTracking) return order;
    return { ...order, shipment: await this.shippingRepository.getCustomerTracking(id, customerId) };
  }

  async getOrderDetails(id) {
    await this.getOrderById(id);
    const details = await this.repository.findDetailsByOrderId(id);

    return details.map((detail) => detail.toJSON());
  }

  async getOrderHistory(id) {
    await this.getOrderById(id);
    const history = await this.repository.findHistoryByOrderId(id);

    return history.map((item) => item.toJSON());
  }

  async getOrderTransactions(id) {
    await this.getOrderById(id);
    const transactions = await this.repository.findTransactionsByOrderId(id);

    return transactions.map((transaction) => transaction.toJSON());
  }

  async createOrder(payload, currentUserId, options = {}) {
    const idempotencyKey = this.idempotencyEnabled ? requireIdempotencyKey(options.idempotencyKey) : null;
    const normalizedPayload = this.normalizeOrderPayload(payload, {
      customerId: options.usePayloadCustomerId ? payload.customerId : currentUserId
    });
    const actorScope = options.actorScope || `user:${currentUserId}`;
    const requestHash = this.idempotencyEnabled ? createIdempotencyRequestHash(actorScope, payload) : null;
    let orderId;

    try {
      await this.transactionRunner(async (connection) => {
        if (this.idempotencyEnabled) {
          await this.idempotencyRepository.claim(actorScope, idempotencyKey, requestHash, connection);
        }
        orderId = await this.repository.create(normalizedPayload, connection);

        await this.repository.createDetails(orderId, normalizedPayload.items, connection);
        await this.repository.addHistory(orderId, {
          status: normalizedPayload.status,
          note: "Order created.",
          changedBy: currentUserId
        }, connection);

        if (this.idempotencyEnabled) {
          await this.idempotencyRepository.complete(actorScope, idempotencyKey, requestHash, { orderId }, connection, { orderId });
        }
      });
    } catch (error) {
      if (!this.idempotencyEnabled || !isDuplicateKeyError(error)) throw error;
      const previous = await this.idempotencyRepository.find(actorScope, idempotencyKey);
      if (!previous) throw error;
      if (previous.request_hash !== requestHash) {
        throw new AppError("This Idempotency-Key was already used with different order details.", 409, "IDEMPOTENCY_KEY_REUSED");
      }
      if (!previous.order_id) {
        throw new AppError("The previous order is still being finalized. Retry with the same key.", 409, "IDEMPOTENCY_RESULT_PENDING");
      }
      return { order: await this.getOrderById(previous.order_id), idempotentReplay: true };
    }

    return { order: await this.getOrderById(orderId), idempotentReplay: false };
  }

  async updateOrderStatus(id, payload, currentUserId) {
    const order = await this.getOrderById(id);
    if (order.orderKind === "exchange") throw new AppError("Đơn đổi được cập nhật theo luồng đổi trả.", 409, "EXCHANGE_ORDER_MANAGED_BY_RETURN_FLOW");
    const nextStatus = payload.status;

    this.ensureStatusTransition(order.status, nextStatus);

    await withTransaction(async (connection) => {
      await this.repository.updateStatus(id, { status: nextStatus }, connection);
      await this.repository.addHistory(id, {
        status: nextStatus,
        note: payload.note || null,
        changedBy: currentUserId
      }, connection);
      await this.rewardsService?.syncOrderSettlement(id, connection, currentUserId);
    });

    return this.getOrderById(id);
  }

  async addPaymentTransaction(id, payload, currentUserId) {
    const order = await this.getOrderById(id);
    const normalizedTransaction = this.normalizeTransactionPayload(payload);
    const paidAmount = this.calculatePaidAmount(order, normalizedTransaction);
    const paymentStatus = this.resolvePaymentStatus(order.grandTotal, paidAmount, normalizedTransaction.status);

    await withTransaction(async (connection) => {
      await this.repository.createTransaction(id, normalizedTransaction, connection);
      await this.repository.updatePaymentSummary(id, {
        paymentStatus,
        paymentMethod: normalizedTransaction.method,
        paidAmount
      }, connection);
      await this.repository.addHistory(id, {
        status: order.status,
        note: `Payment transaction ${normalizedTransaction.status}.`,
        changedBy: currentUserId
      }, connection);
      await this.rewardsService?.syncOrderSettlement(id, connection, currentUserId);
    });

    return this.getOrderById(id);
  }


  async cancelCustomerOrder(id, customerId, payload = {}) {
    const reason = normalizeOptionalString(payload.reason) || "Order cancelled by customer.";
    let currentStatus = null;
    try {
      await this.transactionRunner(async (connection) => {
        const order = await this.repository.findByIdForUpdate(id, connection);
        currentStatus = order?.status || null;
        if (!order) {
          throw new AppError("Order was not found.", 404, "ORDER_NOT_FOUND");
        }
        if (String(order.customerId) !== String(customerId)) {
          throw new AppError("You are not allowed to cancel this order.", 403, "ORDER_FORBIDDEN");
        }
        if (order.orderKind === "exchange") throw new AppError("Đơn đổi được xử lý theo yêu cầu đổi trả, không thể hủy như đơn bán thường.", 409, "EXCHANGE_ORDER_MANAGED_BY_RETURN_FLOW");

        const normalizedStatus = String(order.status || "").trim().toLowerCase();
        const allowedStatuses = new Set([
          "pending",
          "confirmed",
          "processing",
          "shipping",
          "pending_confirmation",
          "waiting_for_confirmation",
          "awaiting_confirmation",
          "pending_payment",
          "waiting_payment",
          "chờ xác nhận",
          "chờ thanh toán"
        ]);
        if (!allowedStatuses.has(normalizedStatus)) {
          throw new AppError("This order can no longer be cancelled.", 409, "ORDER_CANNOT_BE_CANCELLED", {
            currentStatus: order.status
          });
        }

        const shipment = await this.shippingRepository?.findShipmentByOrderForUpdate?.(id, connection);
        if (!shipment && normalizedStatus === ORDER_STATUS.SHIPPING) {
          throw new AppError("Không thể xác định trạng thái chuyến giao của đơn này.", 409, "ORDER_SHIPMENT_STATUS_UNKNOWN");
        }

        const normalizedPaymentStatus = String(order.paymentStatus || "").trim().toLowerCase();
        const isPaid = ["paid", "success", "completed", "succeeded", "thanh toán thành công", "đã thanh toán"].includes(normalizedPaymentStatus);
        const transactions = await this.repository.findTransactionsByOrderId(id, connection);
        const hasSuccessfulPayment = transactions.some((transaction) => ["paid", "success", "completed", "succeeded"].includes(String(transaction.status || "").toLowerCase()));
        const paidEntirelyWithStoreCredit = String(order.paymentMethod || "").toLowerCase() === "store_credit"
          && Number(order.storeCreditAppliedAmount || 0) >= Number(order.grandTotal || 0) - 0.009;
        if (!paidEntirelyWithStoreCredit && (isPaid || hasSuccessfulPayment)) {
          throw new AppError("Paid orders must use the refund flow before cancellation.", 409, "ORDER_PAID_CANNOT_BE_CANCELLED");
        }

        let returnAfterPickup = false;
        if (shipment) {
          const shipmentStatus = String(shipment.status || "").toLowerCase();
          if (["delivered", "returned"].includes(shipmentStatus)) {
            throw new AppError("Đơn đã giao hoặc đã hoàn về kho; không thể hủy theo luồng này.", 409, "ORDER_SHIPMENT_ALREADY_CLOSED");
          }
          if (["unassigned", "assigned", "accepted"].includes(shipmentStatus)) {
            returnAfterPickup = false;
          } else if (["picked_up", "in_transit", "failed", "returning"].includes(shipmentStatus)) {
            returnAfterPickup = true;
          } else {
            throw new AppError("Không thể xác định trạng thái chuyến giao của đơn này.", 409, "ORDER_SHIPMENT_STATUS_UNKNOWN");
          }

          const nextShipmentStatus = returnAfterPickup ? "returning" : "failed";
          await this.shippingRepository.cancelShipmentForCustomer(shipment, nextShipmentStatus, reason, connection);
          await this.shippingRepository.recordEvent({
            shipmentId: Number(shipment.id),
            orderId: Number(id),
            actorId: customerId,
            actorRole: "CUSTOMER",
            type: returnAfterPickup ? "return_started" : "customer_cancelled",
            from: shipmentStatus,
            to: nextShipmentStatus,
            note: returnAfterPickup
              ? `Khách yêu cầu hủy đơn sau khi lấy hàng; chuyển hoàn về kho. ${reason}`.slice(0, 500)
              : `Khách đã hủy đơn trước khi lấy hàng. ${reason}`.slice(0, 500),
            metadata: { cancelledByCustomer: true, inventoryRestored: !returnAfterPickup }
          }, connection);
          await this.shippingRepository.voidPendingCod(shipment.id, connection);
        }

        if (!returnAfterPickup) {
          const items = await this.repository.findDetailsByOrderId(id, connection, { requireVariantColumns: true });
          await this.repository.restoreInventory(items, connection);
          await this.inventoryRepository?.recordCancellationMovements?.(items, customerId, connection);
        }

        const cancelled = await this.repository.cancelOrder(id, {
          paymentStatus: PAYMENT_STATUS.FAILED,
          forcePaymentStatus: paidEntirelyWithStoreCredit
        }, connection);
        if (!cancelled) {
          throw new AppError("This order can no longer be cancelled.", 409, "ORDER_CANNOT_BE_CANCELLED", {
            currentStatus: order.status
          });
        }

        if (Number(order.storeCreditAppliedAmount || 0) > 0) {
          await this.storeCreditRepository?.applyDelta({
            userId: Number(order.customerId), amountDelta: Number(order.storeCreditAppliedAmount),
            sourceType: "order_cancellation", sourceId: Number(order.id),
            idempotencyKey: `order:${order.id}:store-credit-reversal`,
            note: `Hoàn số dư N&L đã dùng cho đơn ${order.orderCode || order.id} bị hủy.`, actorId: customerId
          }, connection);
        }

        try {
          await this.repository.cancelOpenPaymentTransactions(id, connection);
        } catch (error) {
          logger.warn("Customer order cancellation payment transaction update failed; continuing with order cancellation.", {
            orderId: id,
            userId: customerId,
            message: error?.message,
            stack: error?.stack
          });
        }

        await this.repository.addHistory(id, {
          status: "cancelled",
          note: reason,
          changedBy: customerId
        }, connection);
        // Reload the persisted order in this transaction so Rewards receives
        // canonical customer and loyalty fields rather than the Order model.
        await this.rewardsService?.syncOrderSettlement(id, connection, customerId);
        await this.flashSaleService.releaseOrderReservations(id, connection);
        await this.auditRepository?.recordEvent({ actorId: customerId, actorRole: "CUSTOMER", module: "order", action: "order.cancel", entityType: "order", entityId: id, entityLabel: order.orderCode || String(id), severity: "warning", summary: returnAfterPickup ? "Khách hủy đơn sau khi lấy hàng; đơn chuyển sang hoàn về kho." : "Khách đã hủy đơn; tồn kho được hoàn trong cùng giao dịch.", changes: { status: `${order.status} -> cancelled`, returnAfterPickup } }, connection);
      });
    } catch (error) {
      logger.error("Customer order cancellation failed.", {
        message: error?.message,
        stack: error?.stack,
        code: error?.code,
        sqlMessage: error?.sqlMessage,
        orderId: id,
        userId: customerId,
        currentStatus
      });
      throw error;
    }

    return this.getCustomerOrderById(id, customerId);
  }
  async confirmCustomerOrderReceived(id, customerId) {
    await this.transactionRunner(async (connection) => {
      const order = await this.repository.findByIdForUpdate(id, connection);
      if (!order) {
        throw new AppError("Order was not found.", 404, "ORDER_NOT_FOUND");
      }
      if (String(order.customerId) !== String(customerId)) {
        throw new AppError("You are not allowed to update this order.", 403, "ORDER_FORBIDDEN");
      }

      const normalizedStatus = String(order.status || "").trim().toLowerCase();
      if (normalizedStatus === ORDER_STATUS.COMPLETED) {
        return;
      }
      if (normalizedStatus !== ORDER_STATUS.SHIPPING) {
        throw new AppError("Only shipping orders can be confirmed as received.", 409, "ORDER_RECEIVE_CONFIRMATION_NOT_ALLOWED", {
          currentStatus: order.status
        });
      }

      const shipment = await this.shippingRepository?.findShipmentByOrderForUpdate?.(id, connection);
      if (shipment) {
        const shipmentStatus = String(shipment.status || "").toLowerCase();
        if (!["in_transit", "delivered"].includes(shipmentStatus)) {
          throw new AppError("Chuyến giao chưa ở trạng thái có thể xác nhận đã nhận hàng.", 409, "ORDER_SHIPMENT_NOT_DELIVERED");
        }
        if (shipmentStatus !== "delivered") {
          await this.shippingRepository.updateShipmentStatus(shipment, "delivered", {}, connection);
          await this.shippingRepository.recordEvent({
            shipmentId: Number(shipment.id), orderId: Number(id), actorId: customerId,
            actorRole: "CUSTOMER", type: "delivered", from: shipmentStatus, to: "delivered",
            note: "Khách hàng xác nhận đã nhận được hàng."
          }, connection);
        }
      }

      await this.repository.updateStatus(id, { status: ORDER_STATUS.COMPLETED }, connection);
      await this.flashSaleService.captureOrderReservations(id, connection);
      await this.repository.addHistory(id, {
        status: ORDER_STATUS.COMPLETED,
        note: "Customer confirmed order received.",
        changedBy: customerId
      }, connection);
      await this.rewardsService?.syncOrderSettlement(id, connection, customerId);
    });

    return this.getCustomerOrderById(id, customerId);
  }

  async deleteOrder(id) {
    await this.getOrderById(id);

    const deleted = await this.repository.softDelete(id);

    if (!deleted) {
      throw new AppError("Order could not be deleted.", 409, "ORDER_DELETE_FAILED");
    }

    return {
      id,
      deleted: true
    };
  }

  normalizeOrderPayload(payload, options = {}) {
    const items = payload.items.map((item) => normalizeOrderItem(item));
    const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
    const discountTotal = Math.min(Math.max(Math.round(Number(payload.discountTotal || 0)), 0), subtotal);
    const shippingFee = Math.max(Math.round(Number(payload.shippingFee || 0)), 0);
    const subtotalAfterDiscount = Math.max(subtotal - discountTotal, 0);
    const taxTotal = Math.round(subtotalAfterDiscount - subtotalAfterDiscount / 1.1);
    const grandTotal = subtotalAfterDiscount + shippingFee;

    return {
      orderCode: payload.orderCode || createOrderCode(),
      customerId: options.customerId || payload.customerId || null,
      customerName: String(payload.customerName).trim(),
      customerEmail: String(payload.customerEmail).trim().toLowerCase(),
      customerPhone: String(payload.customerPhone).trim(),
      shippingAddress: normalizeShippingAddress(payload.shippingAddress),
      status: payload.status || ORDER_STATUS.PENDING,
      paymentStatus: payload.paymentStatus || PAYMENT_STATUS.UNPAID,
      paymentMethod: payload.paymentMethod || null,
      subtotal,
      discountTotal,
      shippingFee,
      taxTotal,
      grandTotal,
      paidAmount: Number(payload.paidAmount || 0),
      note: payload.note ? String(payload.note).trim() : null,
      items
    };
  }

  normalizeTransactionPayload(payload) {
    return {
      transactionCode: payload.transactionCode || createTransactionCode(),
      provider: String(payload.provider).trim(),
      method: String(payload.method).trim(),
      amount: Number(payload.amount),
      status: payload.status || TRANSACTION_STATUS.PENDING,
      paidAt: payload.paidAt || (payload.status === TRANSACTION_STATUS.SUCCESS ? new Date() : null),
      metadata: payload.metadata || null
    };
  }

  ensureStatusTransition(currentStatus, nextStatus) {
    const allowedStatuses = STATUS_TRANSITIONS[currentStatus] || [];

    if (!allowedStatuses.includes(nextStatus)) {
      throw new AppError("Order status transition is not allowed.", 409, "ORDER_STATUS_TRANSITION_NOT_ALLOWED", {
        currentStatus,
        nextStatus,
        allowedStatuses
      });
    }
  }

  calculatePaidAmount(order, transaction) {
    if (transaction.status === TRANSACTION_STATUS.SUCCESS) {
      return Math.min(Number(order.paidAmount || 0) + transaction.amount, Number(order.grandTotal || 0));
    }

    if (transaction.status === TRANSACTION_STATUS.REFUNDED) {
      return Math.max(Number(order.paidAmount || 0) - transaction.amount, 0);
    }

    return Number(order.paidAmount || 0);
  }

  resolvePaymentStatus(grandTotal, paidAmount, transactionStatus) {
    if (transactionStatus === TRANSACTION_STATUS.FAILED) {
      return PAYMENT_STATUS.FAILED;
    }

    if (transactionStatus === TRANSACTION_STATUS.REFUNDED) {
      return paidAmount === 0 ? PAYMENT_STATUS.REFUNDED : PAYMENT_STATUS.PARTIAL;
    }

    if (paidAmount <= 0) {
      return PAYMENT_STATUS.UNPAID;
    }

    return paidAmount >= grandTotal ? PAYMENT_STATUS.PAID : PAYMENT_STATUS.PARTIAL;
  }
}

function normalizeOrderItem(item) {
  const quantity = Number(item.quantity);
  const unitPrice = Number(item.unitPrice);
  const discountAmount = Number(item.discountAmount || 0);

  return {
    productId: item.productId || null,
    variantId: item.variantId || null,
    size: item.size || null,
    color: item.color || null,
    productName: String(item.productName).trim(),
    productSku: String(item.productSku).trim(),
    productImageUrl: item.productImageUrl ? String(item.productImageUrl).trim() : null,
    quantity,
    unitPrice,
    discountAmount,
    totalPrice: Math.max(quantity * unitPrice - discountAmount, 0)
  };
}

function normalizeShippingAddress(address = {}) {
  const detailAddress = address.detail_address || address.detailAddress || address.line1 || null;
  const provinceName = address.province_name || address.province || address.city || null;
  const wardName = address.ward_name || address.ward || null;

  return {
    fullName: address.fullName ? String(address.fullName).trim() : address.receiver_name ? String(address.receiver_name).trim() : null,
    phone: address.phone ? String(address.phone).trim() : address.receiver_phone ? String(address.receiver_phone).trim() : null,
    line1: detailAddress ? String(detailAddress).trim() : null,
    line2: address.line2 ? String(address.line2).trim() : null,
    ward: wardName ? String(wardName).trim() : null,
    city: provinceName ? String(provinceName).trim() : null,
    province: provinceName ? String(provinceName).trim() : null,
    country: address.country ? String(address.country).trim() : "Vietnam",
    postalCode: address.postalCode ? String(address.postalCode).trim() : null,
    detail_address: detailAddress ? String(detailAddress).trim() : null,
    province_code: address.province_code ? String(address.province_code).trim() : null,
    province_name: provinceName ? String(provinceName).trim() : null,
    ward_code: address.ward_code ? String(address.ward_code).trim() : null,
    ward_name: wardName ? String(wardName).trim() : null,
    full_address: address.full_address ? String(address.full_address).trim() : null
  };
}

function createOrderCode() {
  return `ORD-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

function createTransactionCode() {
  return `TRX-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export { ORDER_STATUS, PAYMENT_STATUS, TRANSACTION_STATUS };
