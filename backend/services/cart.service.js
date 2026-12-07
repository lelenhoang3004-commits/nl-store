/**
 * Cart service.
 * It validates product, stock, variants, size, and color before writing cart data.
 */
import { CartRepository } from "../repositories/cart.repository.js";
import { ProductVariantRepository } from "../repositories/product-variant.repository.js";
import { VoucherService } from "./voucher.service.js";
import { NotificationService } from "./notification.service.js";
import { IdempotencyRepository } from "../repositories/idempotency.repository.js";
import { BaseService } from "./base.service.js";
import { Order } from "../models/order.model.js";
import { AppError } from "../utils/app-error.util.js";
import { withTransaction } from "../utils/database.util.js";
import { normalizeOptionalString } from "../utils/string.util.js";
import { createCheckoutAttemptOrderCode, createIdempotencyRequestHash, isCheckoutIdempotencyEnabled, isDuplicateKeyError, requireIdempotencyKey } from "../utils/idempotency.util.js";
import crypto from "node:crypto";
import { createPaymentProviderAdapter } from "./payment-providers/index.js";
import { logger } from "../utils/logger.util.js";
import { InventoryRepository } from "../repositories/inventory.repository.js";
import { FlashSaleService } from "./flash-sale.service.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { RewardsService } from "./rewards.service.js";
import { StoreCreditRepository } from "../repositories/store-credit.repository.js";

export class CartService extends BaseService {
  constructor(repository = new CartRepository(), variantRepository = new ProductVariantRepository(), voucherService = new VoucherService(), notificationService = new NotificationService(), idempotencyRepository = new IdempotencyRepository(), transactionRunner = withTransaction, idempotencyEnabled = isCheckoutIdempotencyEnabled(), addressService = null, inventoryRepository = new InventoryRepository(), flashSaleService = null, rewardsService = null, storeCreditRepository = new StoreCreditRepository()) {
    super(repository);
    this.variantRepository = variantRepository;
    this.voucherService = voucherService;
    this.notificationService = notificationService;
    this.idempotencyRepository = idempotencyRepository;
    this.transactionRunner = transactionRunner;
    this.idempotencyEnabled = idempotencyEnabled;
    this.addressService = addressService;
    this.inventoryRepository = inventoryRepository;
    this.flashSaleService = flashSaleService || (repository instanceof CartRepository ? new FlashSaleService() : { applyPrices: async () => [], attachReservations: async () => {} });
    this.rewardsService = rewardsService || (repository instanceof CartRepository ? new RewardsService() : null);
    this.storeCreditRepository = storeCreditRepository;
  }

  async getStoreCreditBalance(userId) {
    return { balance: await this.storeCreditRepository.getBalance(userId) };
  }

  async getCart(userId) {
    let cart = await this.repository.findActiveCartByUserId(userId);

    if (cart) {
      const payload = cart.toJSON();
      await this.attachCurrentStock(payload.items);
      return payload;
    }

    await this.repository.createActiveCart(userId);
    cart = await this.repository.findActiveCartByUserId(userId);
    const payload = cart.toJSON();
    await this.attachCurrentStock(payload.items);
    return payload;
  }

  async attachCurrentStock(items = []) {
    if (!items.length) return;

    const variantIds = uniquePositiveIds(items.map((item) => item.variantId));
    const productIds = uniquePositiveIds(items
      .filter((item) => !item.variantId)
      .map((item) => item.productId));
    const [variantMap, productMap] = await Promise.all([
      this.variantRepository.findByIds(variantIds),
      this.repository.findProductsByIds(productIds)
    ]);

    for (const item of items) {
      if (item.variantId) {
        const variant = variantMap.get(Number(item.variantId));
        item.variantStock = variant ? Number(variant.stock || 0) : 0;
      } else {
        const product = productMap.get(Number(item.productId));
        item.productStock = product ? Number(product.stock || 0) : 0;
      }
    }
  }

  async addItem(userId, payload) {
    const normalizedPayload = this.normalizeAddItemPayload(payload);
    const product = await this.repository.findProductById(normalizedPayload.productId);
    const allVariants = product ? await this.variantRepository.findByProductId(product.id) : [];
    const variant = this.resolveVariant(allVariants, normalizedPayload, product);
    const productImageUrl = variant
      ? product.thumbnailUrl
      : this.resolveProductImage(product, normalizedPayload.selectedImageUrl);
    if (!variant && normalizedPayload.selectedImageUrl) normalizedPayload.selectedImageUrl = productImageUrl;
    if (variant) this.ensureVariantCanBeAdded(variant, normalizedPayload.quantity);
    else this.ensureProductCanBeAdded(product, normalizedPayload.quantity);

    await withTransaction(async (connection) => {
      const cartId = await this.repository.createActiveCart(userId, connection);
      const variantKey = createVariantKey(normalizedPayload);
      const existingItem = await this.repository.findItemByVariantKey(cartId, variantKey, connection);
      const unitPrice = variant ? Number(variant.salePrice ?? variant.price ?? product.salePrice ?? product.price) : (product.salePrice === null ? product.price : Number(product.salePrice));
      const nextQuantity = Number(existingItem?.quantity || 0) + normalizedPayload.quantity;

      if (variant) this.ensureVariantCanBeAdded(variant, nextQuantity); else this.ensureProductCanBeAdded(product, nextQuantity);

      if (existingItem) {
        await this.repository.updateItemQuantity(existingItem.id, nextQuantity, unitPrice, connection);
        return;
      }

      await this.repository.addItem(cartId, {
        productId: product.id,
        variantId: variant?.id || null,
        variantKey,
        size: variant?.size || null,
        color: variant?.color || null,
        productName: product.name,
        productSku: variant?.sku || product.sku,
        productImageUrl,
        unitPrice,
        quantity: normalizedPayload.quantity,
        totalPrice: unitPrice * normalizedPayload.quantity
      }, connection);
    });

    return this.getCart(userId);
  }

  async addItems(userId, payload = []) {
    const items = Array.isArray(payload) ? payload : payload?.items;
    const sourceLook = Array.isArray(payload) ? null : payload?.sourceLook;
    if (!Array.isArray(items) || !items.length || items.length > 12) {
      throw new AppError("A complete outfit must contain between 1 and 12 items.", 422, "CART_BUNDLE_INVALID");
    }

    const combined = new Map();
    for (const rawItem of items) {
      const item = this.normalizeAddItemPayload(rawItem);
      const key = [
        item.productId,
        item.variantId || "base",
        String(item.size || "").toLowerCase(),
        String(item.color || "").toLowerCase(),
        String(item.selectedImageUrl || "")
      ].join("|");
      const existing = combined.get(key);
      const quantity = Number(existing?.quantity || 0) + item.quantity;
      this.normalizeQuantity(quantity);
      combined.set(key, { ...item, quantity });
    }

    const normalizedItems = [...combined.values()];
    const productIds = uniquePositiveIds(normalizedItems.map((item) => item.productId)).sort((a, b) => a - b);

    await this.transactionRunner(async (connection) => {
      const products = await this.repository.findProductsForUpdate(productIds, connection);
      const variantsByProduct = new Map();
      for (const productId of productIds) {
        variantsByProduct.set(productId, await this.variantRepository.findByProductId(productId, {
          connection,
          forUpdate: true
        }));
      }

      const cartId = await this.repository.createActiveCart(userId, connection);
      for (const item of normalizedItems) {
        const product = products.get(Number(item.productId));
        const variants = variantsByProduct.get(Number(item.productId)) || [];
        if (item.variantId && !variants.some((variant) => String(variant.id) === String(item.variantId))) {
          throw new AppError("Product variant is not available.", 409, "VARIANT_NOT_AVAILABLE");
        }
        const variant = this.resolveVariant(variants, item, product);
        const productImageUrl = variant
          ? product.thumbnailUrl
          : this.resolveProductImage(product, item.selectedImageUrl);
        const variantKey = createVariantKey({ ...item, size: variant?.size || item.size, color: variant?.color || item.color });
        const existingItem = await this.repository.findItemByVariantKey(cartId, variantKey, connection, true);
        const unitPrice = variant
          ? Number(variant.salePrice ?? variant.price ?? product.salePrice ?? product.price)
          : Number(product?.salePrice ?? product?.price ?? 0);
        const nextQuantity = Number(existingItem?.quantity || 0) + item.quantity;

        if (variant) this.ensureVariantCanBeAdded(variant, nextQuantity);
        else this.ensureProductCanBeAdded(product, nextQuantity);

        if (existingItem) {
          await this.repository.updateItemQuantity(existingItem.id, nextQuantity, unitPrice, connection);
          continue;
        }

        await this.repository.addItem(cartId, {
          productId: product.id,
          variantId: variant?.id || null,
          variantKey,
          size: variant?.size || null,
          color: variant?.color || null,
          productName: product.name,
          productSku: variant?.sku || product.sku,
          productImageUrl,
          unitPrice,
          quantity: item.quantity,
          totalPrice: unitPrice * item.quantity
        }, connection);
      }
      await recordMixMatchCartEvent(sourceLook, normalizedItems.map((item) => item.productId), connection);
    });

    return this.getCart(userId);
  }

  async updateItemQuantity(userId, itemId, quantity) {
    const item = await this.getOwnedItem(userId, itemId);
    const product = await this.repository.findProductById(item.productId);
    const normalizedQuantity = this.normalizeQuantity(quantity);
    const variant = await this.getCurrentVariant(item.variantId);
    if (variant) this.ensureVariantCanBeAdded(variant, normalizedQuantity); else this.ensureProductCanBeAdded(product, normalizedQuantity);

    await this.repository.updateItemQuantity(item.id, normalizedQuantity, item.unitPrice);
    return this.getCart(userId);
  }

  async removeItem(userId, itemId) {
    const item = await this.getOwnedItem(userId, itemId);

    await this.repository.deleteItem(item.id);
    return this.getCart(userId);
  }

  async removeItems(userId, itemIds = []) {
    const normalizedItemIds = [...new Set(itemIds.map((itemId) => Number(itemId)))];

    if (!normalizedItemIds.length) {
      throw new AppError("No cart items were selected.", 422, "CART_ITEM_IDS_REQUIRED");
    }

    const items = [];
    for (const itemId of normalizedItemIds) {
      items.push(await this.getOwnedItem(userId, itemId));
    }

    await withTransaction(async (connection) => {
      await this.repository.deleteItems(items.map((item) => item.id), connection);
    });

    return this.getCart(userId);
  }

  async updateItemSelection(userId, itemId, isSelected) {
    const item = await this.getOwnedItem(userId, itemId);

    await this.repository.updateItemSelection(item.id, Boolean(isSelected));
    return this.getCart(userId);
  }

  async updateAllSelection(userId, isSelected) {
    const cart = await this.repository.findActiveCartByUserId(userId);

    if (!cart) {
      return this.getCart(userId);
    }

    await this.repository.updateAllSelection(cart.id, Boolean(isSelected));
    return this.getCart(userId);
  }

  async checkout(userId, payload, idempotencyKeyValue) {
    const normalizedPayload = this.normalizeCheckoutPayload(payload);
    const isBuyNow = normalizedPayload.checkoutMode === "buy_now";
    const actorScope = `customer:${userId}`;
    const checkoutAttemptId = idempotencyKeyValue ? requireIdempotencyKey(idempotencyKeyValue) : null;
    const idempotencyKey = this.idempotencyEnabled ? checkoutAttemptId || requireIdempotencyKey(idempotencyKeyValue) : null;
    const requestHash = checkoutAttemptId ? createIdempotencyRequestHash(actorScope, normalizedPayload) : null;
    let createdOrderId = null;
    let createdPaymentTransactionId = null;
    let createdPaymentGuide = null;
    let resultPayload = null;

    try {
      await this.transactionRunner(async (connection) => {
      if (this.idempotencyEnabled) {
        await this.idempotencyRepository.claim(actorScope, idempotencyKey, requestHash, connection);
      }
      let selectedItems;
      if (isBuyNow) {
        selectedItems = await this.buildBuyNowItems(normalizedPayload.items, connection);
      } else {
        const cartId = await this.repository.createActiveCart(userId, connection);
        selectedItems = await this.repository.findSelectedItemsByCartId(cartId, connection);
      }

      if (!selectedItems.length) {
        throw new AppError("Cart has no selected items.", 422, "CHECKOUT_EMPTY_CART");
      }


      const lockedProducts = new Map();
      const requestedProductQuantities = new Map();
      const requestedVariantQuantities = new Map();
      const lockedVariants = new Map();
      const lockOrder = [...selectedItems].sort((left, right) => (
        Number(left.productId) - Number(right.productId)
        || Number(left.variantId || 0) - Number(right.variantId || 0)
      ));
      const productIdsToLock = [...new Set(lockOrder.map((item) => Number(item.productId)))].sort((left, right) => left - right);
      if (!isBuyNow && this.repository.findProductsForUpdate) {
        const productsById = await this.repository.findProductsForUpdate(productIdsToLock, connection);
        productsById.forEach((product, productId) => lockedProducts.set(Number(productId), product));
      }
      const allItemsNeedingVariantLookup = lockOrder.filter((item) => item._variant === undefined && item.variantId != null);
      const hasBatchedVariantLookup = allItemsNeedingVariantLookup.length > 0 && Boolean(this.variantRepository.findByIds);
      const allVariantsById = hasBatchedVariantLookup
        ? await this.variantRepository.findByIds(
          allItemsNeedingVariantLookup.map((item) => item.variantId),
          { connection, forUpdate: true }
        )
        : new Map();
      for (let offset = 0; offset < lockOrder.length;) {
        const productId = Number(lockOrder[offset].productId);
        let end = offset + 1;
        while (end < lockOrder.length && Number(lockOrder[end].productId) === productId) end += 1;
        const productItems = lockOrder.slice(offset, end);
        let product = lockedProducts.get(productId) || productItems.find((item) => item._product)?._product;
        if (!product) product = await this.repository.findProductForUpdate(productId, connection);
        lockedProducts.set(productId, product);

        const itemsNeedingVariantLookup = productItems.filter((item) => item._variant === undefined && item.variantId != null);
        if (!hasBatchedVariantLookup && itemsNeedingVariantLookup.length) {
          const variantsById = new Map();
          for (const item of itemsNeedingVariantLookup) {
            const variant = await this.getCurrentVariant(item.variantId, connection, true);
            if (variant) variantsById.set(Number(item.variantId), variant);
          }
          productItems.forEach((item) => {
            if (item._variant === undefined && item.variantId != null) {
              item._variant = variantsById.get(Number(item.variantId)) || null;
            }
          });
        }

        for (const item of productItems) {
          const variant = item._variant !== undefined
            ? item._variant
            : item.variantId != null
              ? allVariantsById.has(Number(item.variantId))
                ? allVariantsById.get(Number(item.variantId))
                : null
              : null;
          if (!product || product.status !== "active") {
            throw new AppError("Product is not available.", 404, "PRODUCT_NOT_AVAILABLE");
          }
          if (variant) {
            this.ensureVariantCanBeAdded(variant, item.quantity);
            const variantId = Number(variant.id);
            lockedVariants.set(variantId, variant);
            requestedVariantQuantities.set(variantId, Number(requestedVariantQuantities.get(variantId) || 0) + Number(item.quantity || 0));
          } else {
            this.ensureProductCanBeAdded(product, item.quantity);
          }
          requestedProductQuantities.set(productId, Number(requestedProductQuantities.get(productId) || 0) + Number(item.quantity || 0));
          item._product = product;
          item._variant = variant;
        }
        offset = end;
      }

      for (const [productId, requestedQuantity] of requestedProductQuantities) {
        this.ensureProductCanBeAdded(lockedProducts.get(productId), requestedQuantity);
      }
      for (const [variantId, requestedQuantity] of requestedVariantQuantities) {
        this.ensureVariantCanBeAdded(lockedVariants.get(variantId), requestedQuantity);
      }

      const flashSaleReservations = await this.flashSaleService.applyPrices(selectedItems, connection);

      const subtotal = selectedItems.reduce((sum, item) => sum + Number(item.totalPrice || 0), 0);
      const voucherResult = normalizedPayload.voucherCode
        ? await this.voucherService.validateVoucher({ code: normalizedPayload.voucherCode, orderTotal: subtotal, userId }, { connection, forUpdate: true })
        : null;
      if (voucherResult?.voucher?.id) await this.rewardsService?.assertTierVoucherAllowed(userId, voucherResult.voucher.id, connection);
      const discountTotal = voucherResult ? Number(voucherResult.discountAmount || 0) : 0;
      const loyalty = this.rewardsService
        ? await this.rewardsService.reserveCheckout(userId, { requestedPoints: normalizedPayload.loyaltyPoints, eligibleMerchandiseAmount: Math.max(0, subtotal - discountTotal), connection })
        : { requestedPoints: 0, discountAmount: 0, eligibleAmount: Math.max(0, subtotal - discountTotal), earnedPoints: 0, policySnapshot: null };
      const orderDiscountTotal = discountTotal + Number(loyalty.discountAmount || 0);
      const totals = calculateCheckoutTotals({ subtotal, discountTotal: orderDiscountTotal, shippingDiscountPercent: loyalty.shippingDiscountPercent || 0 });
      const shippingFee = totals.shippingFee;
      const taxTotal = totals.taxTotal;
      const grandTotal = totals.grandTotal;
      if (normalizedPayload.storeCreditAmount > 0 && this.storeCreditRepository?.isSchemaAvailable) {
        const storeCreditReady = await this.storeCreditRepository.isSchemaAvailable(connection);
        if (!storeCreditReady) {
          throw new AppError(
            "Thanh toán bằng số dư N&L tạm thời chưa khả dụng vì cơ sở dữ liệu cần được cập nhật.",
            503,
            "STORE_CREDIT_SCHEMA_UNAVAILABLE"
          );
        }
      }
      const walletBalance = normalizedPayload.storeCreditAmount > 0
        ? await this.storeCreditRepository.lockBalance(userId, connection)
        : 0;
      const storeCreditAppliedAmount = Math.min(normalizedPayload.storeCreditAmount, walletBalance, grandTotal);
      const amountToCollect = Math.max(0, grandTotal - storeCreditAppliedAmount);
      const isPaid = amountToCollect <= 0;
      const paymentMethod = isPaid ? "store_credit" : normalizedPayload.paymentMethod;
      // Checkout never trusts a client-provided paid flag. Gateway placeholders and COD
      // always start pending and can only be paid through the payment status API.
      const orderCode = checkoutAttemptId
        ? createCheckoutAttemptOrderCode(actorScope, checkoutAttemptId)
        : createOrderCode();

      createdOrderId = await this.repository.createOrder({
        orderCode,
        customerId: userId,
        customerName: normalizedPayload.customerName,
        customerEmail: normalizedPayload.customerEmail,
        customerPhone: normalizedPayload.customerPhone,
        shippingAddress: normalizedPayload.shippingAddress,
        status: "pending",
        paymentStatus: isPaid ? "paid" : "unpaid",
        paymentMethod,
        subtotal,
        discountTotal: orderDiscountTotal,
        shippingFee,
        taxTotal,
        grandTotal,
        paidAmount: storeCreditAppliedAmount,
        storeCreditAppliedAmount,
        loyaltyPointsRedeemed: loyalty.requestedPoints,
        loyaltyPointsEarned: loyalty.earnedPoints,
        loyaltyDiscountAmount: loyalty.discountAmount,
        loyaltyEligibleAmount: loyalty.eligibleAmount,
        loyaltyPolicySnapshot: loyalty.policySnapshot,
        note: normalizedPayload.note
      }, connection);

      if (storeCreditAppliedAmount > 0) {
        await this.storeCreditRepository.applyDelta({
          userId, amountDelta: -storeCreditAppliedAmount, sourceType: "order", sourceId: createdOrderId,
          idempotencyKey: `order:${createdOrderId}:store-credit`, note: `Thanh toán đơn ${orderCode} bằng số dư N&L.`
        }, connection);
      }

      await this.rewardsService?.attachRedemptionToOrder(loyalty.redemptionLedgerKey, createdOrderId, connection);

      await this.repository.createOrderDetails(createdOrderId, selectedItems.map((item) => ({
        productId: item.productId,
        productName: createOrderItemName(item),
        productSku: item.productSku,
        productImageUrl: item.productImageUrl,
        variantId: item.variantId,
        size: item.size,
        color: item.color,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice
      })), connection);

      await this.flashSaleService.attachReservations(createdOrderId, flashSaleReservations, connection);
      await this.rewardsService?.recordPendingAward({ userId, orderId: createdOrderId, points: loyalty.earnedPoints, eligibleAmount: loyalty.eligibleAmount, policySnapshot: loyalty.policySnapshot }, connection);

      await this.repository.addOrderHistory(createdOrderId, {
        status: "pending",
        note: "Order created from checkout.",
        changedBy: userId
      }, connection);

      const paymentTransactionCode = createPaymentTransactionCode();
      const paymentGuide = isPaid
        ? { available: true, provider: "store_credit", status: "PAID", orderId: createdOrderId, orderCode, amount: 0, message: "Đơn hàng đã được thanh toán bằng số dư N&L." }
        : await createCheckoutPaymentGuide({
          method: paymentMethod,
          orderId: createdOrderId,
          orderCode,
          amount: amountToCollect,
          transactionCode: paymentTransactionCode
        });
      if (paymentMethod === "momo" && !paymentGuide?.available) {
        throw new AppError(paymentGuide?.message || "Khong the tao huong dan thanh toan MoMo.", 502, "MOMO_PAYMENT_GUIDE_FAILED");
      }

      const paymentTransactionId = await this.repository.createPaymentTransaction({
        orderId: createdOrderId,
        paymentMethodId: normalizedPayload.paymentMethodId,
        transactionCode: paymentTransactionCode,
        provider: paymentGuide?.provider || normalizedPayload.paymentProvider,
        method: paymentMethod,
        amount: amountToCollect,
        currency: "VND",
        status: isPaid ? "paid" : "pending",
        paidAt: isPaid ? new Date() : null,
        metadata: {
          source: isBuyNow ? "customer_buy_now_checkout" : "customer_cart_checkout",
          voucherCode: voucherResult?.code || normalizedPayload.voucherCode,
          discountAmount: orderDiscountTotal,
          storeCreditAppliedAmount,
          voucherDiscountAmount: discountTotal,
          loyaltyPointsRedeemed: loyalty.requestedPoints,
          loyaltyDiscountAmount: loyalty.discountAmount,
          ...(checkoutAttemptId ? { checkoutAttemptId, checkoutAttemptHash: requestHash } : {}),
          paymentGuide: sanitizePaymentGuideForMetadata(paymentGuide)
        }
      }, connection);
      createdPaymentTransactionId = paymentTransactionId;
      createdPaymentGuide = paymentGuide;

      await this.repository.addPaymentHistory(paymentTransactionId, {
        status: isPaid ? "paid" : "pending",
        note: "Payment transaction created from checkout.",
        changedBy: userId
      }, connection);

      const adminNotifications = [
        {
          type: "ORDER_CREATED",
          title: "Đơn hàng mới",
          message: `Đơn ${createdOrderId} vừa được tạo với tổng ${grandTotal.toLocaleString("vi-VN")}đ.`,
          link: "#orders",
          relatedId: createdOrderId,
          eventKey: `order-created:${createdOrderId}`
        },
        {
          type: "PAYMENT_UPDATED",
          title: "Thanh toán mới",
          message: `Giao dịch ${paymentMethod.toUpperCase()} cho đơn ${createdOrderId} đang chờ xử lý.`,
          link: "#payments",
          relatedId: paymentTransactionId,
          eventKey: `payment-created:${paymentTransactionId}`
        }
      ];

      if (voucherResult?.code) {
        await this.voucherService.markVoucherUsed(voucherResult.code, connection);
      }

      const variantInventoryUpdates = [...requestedVariantQuantities]
        .sort(([left], [right]) => left - right)
        .map(([id, quantity]) => ({ id, quantity }));
      if (variantInventoryUpdates.length) {
        if (!await this.variantRepository.updateInventories(variantInventoryUpdates, connection)) {
          const { id, quantity } = variantInventoryUpdates[0];
          const variant = lockedVariants.get(id);
          throw new AppError("Requested quantity exceeds variant stock.", 409, "CART_VARIANT_STOCK_EXCEEDED", {
            productId: Number(variant?.productId || 0),
            productName: selectedItems.find((item) => Number(item.variantId) === id)?.productName || "",
            variantId: id,
            variantSku: variant?.sku || "",
            size: variant?.size || "",
            color: variant?.color || "",
            stock: Number(variant?.stock || 0),
            availableStock: Number(variant?.stock || 0),
            requestedQuantity: quantity
          });
        }
      }

      const productInventoryUpdates = [...requestedProductQuantities]
        .sort(([left], [right]) => left - right)
        .map(([productId, quantity]) => ({ productId, quantity }));
      if (!await this.repository.updateProductInventories(productInventoryUpdates, connection)) {
        const failedUpdate = productInventoryUpdates.find(({ productId, quantity }) => Number(lockedProducts.get(productId)?.stock || 0) < quantity)
          || productInventoryUpdates[0];
        const product = lockedProducts.get(failedUpdate?.productId);
        throw new AppError("Requested quantity exceeds available product stock.", 409, "CART_STOCK_EXCEEDED", {
          productId: Number(failedUpdate?.productId || 0),
          productName: product?.name || "",
          stock: Number(product?.stock || 0),
          availableStock: Number(product?.stock || 0),
          requestedQuantity: Number(failedUpdate?.quantity || 0)
        });
      }

      const variantProductIds = [...new Set(variantInventoryUpdates.map(({ id }) => Number(lockedVariants.get(id)?.productId)).filter(Boolean))].sort((a, b) => a - b);
      for (const productId of variantProductIds) await this.variantRepository.syncProductInventory?.(productId, connection);
      await this.recordCheckoutInventory(createdOrderId, userId, lockedProducts, lockedVariants, connection);

      for (const { productId, quantity } of productInventoryUpdates) {
        const product = lockedProducts.get(productId);
        const remainingStock = Math.max(Number(product?.stock || 0) - quantity, 0);
        if (remainingStock <= 5) {
          adminNotifications.push({
            type: remainingStock <= 0 ? "PRODUCT_OUT_OF_STOCK" : "LOW_STOCK",
            title: remainingStock <= 0 ? "Sản phẩm hết hàng" : "Sản phẩm sắp hết hàng",
            message: `${product?.name || `Sản phẩm ${productId}`} còn ${remainingStock} sản phẩm.`,
            link: "#products",
            relatedId: productId,
            eventKey: `stock:${productId}:${remainingStock <= 0 ? "out" : "low"}`
          });
        }
      }

      await this.notificationService.notifyAdminMany(adminNotifications, connection);

      if (!isBuyNow) {
        await this.repository.deleteItems(selectedItems.map((item) => item.id), connection);
      }
      const orderPayload = new Order({
        id: createdOrderId,
        orderCode,
        customerId: userId,
        customerName: normalizedPayload.customerName,
        customerEmail: normalizedPayload.customerEmail,
        customerPhone: normalizedPayload.customerPhone,
        shippingAddress: normalizedPayload.shippingAddress,
        status: "pending",
        paymentStatus: isPaid ? "paid" : "unpaid",
        paymentMethod,
        subtotal,
        discountTotal: orderDiscountTotal,
        shippingFee,
        taxTotal,
        grandTotal,
        paidAmount: storeCreditAppliedAmount,
        storeCreditAppliedAmount,
        loyaltyPointsRedeemed: loyalty.requestedPoints,
        loyaltyPointsEarned: loyalty.earnedPoints,
        loyaltyDiscountAmount: loyalty.discountAmount,
        loyaltyEligibleAmount: loyalty.eligibleAmount,
        note: normalizedPayload.note
      }).toJSON();
      if (createdPaymentGuide) {
        createdPaymentGuide.orderCode = orderPayload.orderCode || createdPaymentGuide.orderCode;
        if (createdPaymentGuide.transferContent) {
          createdPaymentGuide.transferContent = createTransferContent(orderPayload.orderCode || createdOrderId);
        }
      }

      resultPayload = {
        order: orderPayload,
        payment: {
          id: createdPaymentTransactionId,
          method: orderPayload.paymentMethod,
          status: "pending",
          amount: orderPayload.grandTotal,
          currency: "VND"
        },
        paymentGuide: sanitizePaymentGuideForClient(createdPaymentGuide, createdPaymentTransactionId),
        payment_guide: sanitizePaymentGuideForClient(createdPaymentGuide, createdPaymentTransactionId)
      };
      if (this.idempotencyEnabled) {
        await this.idempotencyRepository.complete(actorScope, idempotencyKey, requestHash, {
          payment: resultPayload.payment,
          paymentGuide: resultPayload.paymentGuide,
          payment_guide: resultPayload.payment_guide
        }, connection, {
          orderId: createdOrderId,
          paymentTransactionId: createdPaymentTransactionId
        });
      }
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      if (this.idempotencyEnabled) {
        const previous = await this.idempotencyRepository.find(actorScope, idempotencyKey);
        if (previous) {
          if (previous.request_hash !== requestHash) {
            throw new AppError("This Idempotency-Key was already used with different checkout details.", 409, "IDEMPOTENCY_KEY_REUSED");
          }
          const storedResult = parseStoredIdempotencyResult(previous.response_json);
          if (!storedResult || !previous.order_id) {
            throw new AppError("The previous checkout is still being finalized. Retry with the same key.", 409, "IDEMPOTENCY_RESULT_PENDING");
          }
          const order = await this.repository.findOrderById(previous.order_id);
          return {
            ...storedResult,
            ...(order ? { order: order.toJSON() } : {}),
            idempotentReplay: true
          };
        }
      }
      if (!checkoutAttemptId) throw error;
      const replay = await this.getCheckoutAttempt(userId, checkoutAttemptId, { expectedHash: requestHash });
      if (replay.status !== "confirmed") throw error;
      return { ...replay, idempotentReplay: true };
    }

    if (this.addressService && typeof this.addressService.ensureDefaultFromCheckout === "function") {
      try {
        await this.addressService.ensureDefaultFromCheckout(userId, normalizedPayload);
      } catch (error) {
        // The order is already committed. Address persistence must not turn it
        // into a retryable checkout failure.
        logger.warn("Order succeeded but default shipping address could not be saved.", {
          userId,
          orderId: createdOrderId,
          code: error?.code || "ADDRESS_SAVE_FAILED"
        });
      }
    }

    return {
      ...resultPayload,
      idempotentReplay: false
    };
  }

  async recordCheckoutInventory(orderId, actorId, lockedProducts, lockedVariants, connection) {
    if (!this.repository.findOrderDetailsForInventory || !this.inventoryRepository?.insertMovement) return;
    const details = await this.repository.findOrderDetailsForInventory(orderId, connection);
    const runningStock = new Map();
    for (const detail of details) {
      const productId = Number(detail.product_id);
      const variantId = detail.variant_id ? Number(detail.variant_id) : null;
      const key = variantId ? `variant:${variantId}` : `product:${productId}`;
      const leaf = variantId ? lockedVariants.get(variantId) : lockedProducts.get(productId);
      if (!leaf) throw new AppError("Could not resolve locked inventory for order history.", 409, "ORDER_INVENTORY_SNAPSHOT_MISSING");
      const before = runningStock.has(key) ? runningStock.get(key) : Number(leaf.stock || 0);
      const quantity = Number(detail.quantity || 0);
      const after = before - quantity;
      if (!Number.isInteger(quantity) || quantity < 1 || after < 0) throw new AppError("Order inventory history is inconsistent.", 409, "ORDER_INVENTORY_SNAPSHOT_INVALID");
      await this.inventoryRepository.insertMovement({
        productId, variantId, sku: variantId ? leaf.sku : (detail.product_sku || leaf.sku),
        productName: detail.product_name || leaf.name, size: detail.size || leaf.size || null,
        color: detail.color || leaf.color || null, type: "sale", delta: -quantity,
        stockBefore: before, stockAfter: after, reason: "Xuất kho theo đơn hàng",
        actorId, orderId: Number(orderId), orderDetailId: Number(detail.id),
        referenceKey: `order:${orderId}:detail:${detail.id}:sale`
      }, connection);
      runningStock.set(key, after);
    }
  }

  async getCheckoutAttempt(userId, attemptId, { expectedHash = null, recoveryVersion = 1 } = {}) {
    const checkoutAttemptId = requireIdempotencyKey(attemptId);
    const actorScope = `customer:${userId}`;
    if (typeof this.repository.findCheckoutAttempt === "function") {
      const record = await this.repository.findCheckoutAttempt(
        userId,
        createCheckoutAttemptOrderCode(actorScope, checkoutAttemptId)
      );
      if (record?.order && record?.paymentTransaction) {
        const metadata = record.paymentTransaction.metadata || {};
        if (metadata.checkoutAttemptId === checkoutAttemptId) {
          if (expectedHash && metadata.checkoutAttemptHash !== expectedHash) {
            throw new AppError("This checkout attempt was already used with different order details.", 409, "CHECKOUT_ATTEMPT_REUSED");
          }

          const order = record.order.toJSON();
          const transaction = record.paymentTransaction;
          const paymentGuide = sanitizePaymentGuideForClient(metadata.paymentGuide || null, transaction.id);
          return {
            status: "confirmed",
            order,
            payment: {
              id: transaction.id,
              orderId: order.id,
              method: order.paymentMethod || transaction.method,
              status: transaction.status,
              amount: order.grandTotal,
              currency: transaction.currency || "VND"
            },
            paymentGuide,
            payment_guide: paymentGuide
          };
        }
      }
    }

    // Older clients used random order codes, so correlate those attempts through
    // the durable idempotency row before declaring that an order can be retried.
    if (typeof this.idempotencyRepository.find === "function") {
      let previous = null;
      try {
        previous = await this.idempotencyRepository.find(actorScope, checkoutAttemptId);
      } catch (error) {
        // The table is optional while idempotency is disabled. When enabled,
        // a failed lookup must remain an error because it cannot prove safety.
        if (this.idempotencyEnabled) throw error;
      }
      if (previous) {
        const storedResult = parseStoredIdempotencyResult(previous.response_json);
        const order = previous.order_id && typeof this.repository.findOrderById === "function"
          ? await this.repository.findOrderById(previous.order_id)
          : null;
        if (!storedResult || !order) return { status: "pending" };
        return {
          status: "confirmed",
          ...storedResult,
          order: order.toJSON()
        };
      }
    }

    // A version 2 attempt is protected by the deterministic order code. A
    // legacy attempt is retryable only when the idempotency table can prove
    // that another in-flight request with this key will serialize safely.
    if (this.idempotencyEnabled || Number(recoveryVersion) === 2) {
      return { status: "retryable" };
    }
    return { status: "not_found" };
  }

  normalizeCheckoutPayload(payload = {}) {
    const shippingAddress = payload.shippingAddress || {};
    const paymentMethod = String(payload.paymentMethod || "cod").trim().toLowerCase();
    const fullAddress = normalizeOptionalString(shippingAddress.fullAddress || shippingAddress.full_address || shippingAddress.full_address_text);

    return {
      checkoutMode: String(payload.checkoutMode || "cart").trim().toLowerCase(),
      items: Array.isArray(payload.items) ? payload.items : [],
      customerName: normalizeRequiredString(payload.customerName, "Customer name is required.", "CHECKOUT_CUSTOMER_NAME_REQUIRED"),
      customerEmail: normalizeRequiredString(payload.customerEmail, "Customer email is required.", "CHECKOUT_CUSTOMER_EMAIL_REQUIRED").toLowerCase(),
      customerPhone: normalizeRequiredString(payload.customerPhone, "Customer phone is required.", "CHECKOUT_CUSTOMER_PHONE_REQUIRED"),
      shippingAddress: {
        receiver_name: normalizeOptionalString(shippingAddress.receiver_name || shippingAddress.fullName || payload.customerName),
        receiver_phone: normalizeOptionalString(shippingAddress.receiver_phone || shippingAddress.phone || payload.customerPhone),
        detail_address: normalizeOptionalString(shippingAddress.detail_address || shippingAddress.detailAddress || shippingAddress.line1),
        province_code: normalizeOptionalString(shippingAddress.province_code),
        province_name: normalizeOptionalString(shippingAddress.province_name || shippingAddress.province || shippingAddress.city),
        ward_code: normalizeOptionalString(shippingAddress.ward_code),
        ward_name: normalizeOptionalString(shippingAddress.ward_name || shippingAddress.ward),
        email: normalizeOptionalString(shippingAddress.email || payload.customerEmail)?.toLowerCase() || null,
        label: normalizeOptionalString(shippingAddress.label || "home"),
        full_address: fullAddress,
        country: normalizeOptionalString(shippingAddress.country) || "Vietnam"
      },
      paymentMethod: normalizePaymentMethodCode(paymentMethod),
      paymentProvider: normalizePaymentMethodCode(payload.paymentProvider || paymentMethod),
      paymentMethodId: payload.paymentMethodId || null,
      paymentStatus: payload.paymentStatus === "paid" ? "paid" : "unpaid",
      loyaltyPoints: normalizeLoyaltyPoints(payload.loyaltyPoints),
      storeCreditAmount: normalizeStoreCreditAmount(payload.storeCreditAmount),
      voucherCode: normalizeOptionalString(payload.voucherCode),
      note: normalizeOptionalString(payload.note)
    };
  }

  async buildBuyNowItems(items, connection) {
    if (!Array.isArray(items) || items.length < 1 || items.length > 12) {
      throw new AppError("Buy now checkout requires between 1 and 12 items.", 422, "BUY_NOW_ITEMS_REQUIRED");
    }

    const selectedItems = [];
    const lockOrderedItems = items.map((rawItem, index) => ({ rawItem, index })).sort((left, right) => (
      Number(left.rawItem?.productId ?? left.rawItem?.product_id ?? 0) - Number(right.rawItem?.productId ?? right.rawItem?.product_id ?? 0)
      || Number(left.rawItem?.variantId ?? left.rawItem?.variant_id ?? 0) - Number(right.rawItem?.variantId ?? right.rawItem?.variant_id ?? 0)
    ));
    for (const { rawItem, index } of lockOrderedItems) {
      const payload = this.normalizeAddItemPayload(rawItem || {});
      const product = await this.repository.findProductForUpdate(payload.productId, connection);
      let variant = null;

      if (payload.variantId) {
        variant = await this.getCurrentVariant(payload.variantId, connection, true);
        if (!variant || Number(variant.productId) !== Number(product?.id)) {
          throw new AppError("Product variant is not available.", 409, "VARIANT_NOT_AVAILABLE");
        }
        if (payload.size && payload.size !== variant.size) {
          throw new AppError("Product variant is not available.", 409, "VARIANT_NOT_AVAILABLE");
        }
        if (payload.color && payload.color !== variant.color) {
          throw new AppError("Product variant is not available.", 409, "VARIANT_NOT_AVAILABLE");
        }
        this.ensureVariantCanBeAdded(variant, payload.quantity);
      } else {
        const variantCount = product ? await this.repository.countActiveVariantsForProduct(product.id, connection) : 0;
        if (variantCount > 0) {
          throw new AppError("Please select size and color.", 422, "CART_VARIANT_REQUIRED");
        }
        this.ensureProductCanBeAdded(product, payload.quantity);
      }

      const requestedImage = rawItem?.selectedImageUrl ?? rawItem?.selected_image_url
        ?? rawItem?.productImageUrl ?? rawItem?.product_image_url;
      const productImageUrl = this.resolveProductImage(product, requestedImage);
      const unitPrice = variant
        ? Number(variant.salePrice ?? variant.price ?? product.salePrice ?? product.price)
        : Number(product.salePrice ?? product.price);

      selectedItems[index] = {
        id: null,
        productId: product.id,
        variantId: variant?.id || null,
        size: variant?.size || null,
        color: variant?.color || null,
        productName: product.name,
        productSku: variant?.sku || product.sku,
        productImageUrl,
        unitPrice,
        quantity: payload.quantity,
        totalPrice: unitPrice * payload.quantity,
        isSelected: true,
        _product: product,
        _variant: variant
      };
    }

    return selectedItems;
  }

  async getOwnedItem(userId, itemId) {
    const normalizedItemId = Number(itemId);

    if (!Number.isInteger(normalizedItemId) || normalizedItemId < 1) {
      throw new AppError("Cart item was not found.", 404, "CART_ITEM_NOT_FOUND");
    }

    const item = await this.repository.findItemByIdForUser(userId, normalizedItemId);

    if (!item) {
      throw new AppError("Cart item was not found.", 404, "CART_ITEM_NOT_FOUND");
    }

    return item;
  }

  normalizeAddItemPayload(payload = {}) {
    const productId = Number(payload.productId ?? payload.product_id);
    const quantity = Number(payload.quantity || 1);
    const size = normalizeOptionalString(payload.size);
    const color = normalizeOptionalString(payload.color);
    const variantId = normalizeOptionalString(payload.variantId ?? payload.variant_id);
    const selectedImageUrl = normalizeOptionalString(payload.selectedImageUrl ?? payload.selected_image_url);

    if (!Number.isInteger(productId) || productId < 1) {
      throw new AppError("Product is required.", 422, "CART_PRODUCT_REQUIRED");
    }

    this.normalizeQuantity(quantity);

    return {
      productId,
      quantity,
      size,
      color,
      variantId,
      selectedImageUrl
    };
  }

  resolveProductImage(product, selectedImageUrl) {
    const fallback = product?.thumbnailUrl || null;
    if (!selectedImageUrl) return fallback;
    const allowedImages = [fallback, ...(Array.isArray(product?.galleryUrls) ? product.galleryUrls : [])].filter(Boolean);
    const selected = allowedImages.find((imageUrl) => isSameProductImage(imageUrl, selectedImageUrl));
    if (!selected) {
      throw new AppError("Selected product image is invalid.", 422, "CART_SELECTED_IMAGE_INVALID");
    }
    return selected;
  }

  normalizeQuantity(quantity) {
    const normalizedQuantity = Number(quantity);

    if (!Number.isInteger(normalizedQuantity) || normalizedQuantity < 1) {
      throw new AppError("Quantity must be a positive integer.", 422, "INVALID_CART_QUANTITY");
    }

    if (normalizedQuantity > 99) {
      throw new AppError("Quantity is too large.", 422, "CART_QUANTITY_TOO_LARGE");
    }

    return normalizedQuantity;
  }

  ensureProductCanBeAdded(product, requestedQuantity) {
    if (!product || product.status !== "active") {
      throw new AppError("Product is not available.", 404, "PRODUCT_NOT_AVAILABLE");
    }

    if (Number(product.stock || 0) <= 0) {
      throw new AppError("Product is out of stock.", 409, "PRODUCT_OUT_OF_STOCK");
    }

    if (requestedQuantity > Number(product.stock || 0)) {
      throw new AppError("Requested quantity exceeds available stock.", 422, "CART_STOCK_EXCEEDED", {
        productId: Number(product.id || 0),
        productName: product.name || "",
        stock: Number(product.stock || 0),
        availableStock: Number(product.stock || 0),
        requestedQuantity
      });
    }
  }

  resolveVariant(variants, payload, product) {
    if (!product || product.status !== "active") throw new AppError("Product is not available.", 404, "PRODUCT_NOT_AVAILABLE");
    if (!variants.length) return null;
    if (!payload.variantId || !payload.size || !payload.color) throw new AppError("Please select size and color.", 422, "CART_VARIANT_REQUIRED");
    const variant = variants.find((item) => String(item.id) === String(payload.variantId));
    if (!variant || variant.status !== "active" || variant.size !== payload.size || variant.color !== payload.color) throw new AppError("Product variant is not available.", 409, "VARIANT_NOT_AVAILABLE");
    return variant;
  }

  ensureVariantCanBeAdded(variant, requestedQuantity) {
    if (!variant || variant.status !== "active") throw new AppError("Product variant is not available.", 409, "VARIANT_NOT_AVAILABLE");
    if (Number(variant.stock) <= 0) throw new AppError("Product variant is out of stock.", 409, "VARIANT_OUT_OF_STOCK");
    if (requestedQuantity > Number(variant.stock)) throw new AppError("Requested quantity exceeds variant stock.", 422, "CART_VARIANT_STOCK_EXCEEDED", {
      productId: Number(variant.productId || 0),
      variantId: Number(variant.id || 0),
      variantSku: variant.sku || "",
      size: variant.size || "",
      color: variant.color || "",
      stock: Number(variant.stock || 0),
      availableStock: Number(variant.stock || 0),
      requestedQuantity
    });
  }

  async getCurrentVariant(variantId, connection = null, forUpdate = false) {
    const id = Number(variantId);
    if (!Number.isInteger(id) || id < 1) return null;
    return this.variantRepository.findById(id, { connection, forUpdate });
  }
}


export function calculateCheckoutTotals({ subtotal = 0, discountTotal = 0, shippingDiscountPercent = 0 } = {}) {
  const normalizedSubtotal = Math.max(Math.round(Number(subtotal || 0)), 0);
  const normalizedDiscount = Math.min(Math.max(Math.round(Number(discountTotal || 0)), 0), normalizedSubtotal);
  const eligibleAmount = Math.max(normalizedSubtotal - normalizedDiscount, 0);
  const taxTotal = Math.round(eligibleAmount - eligibleAmount / 1.1);
  const baseShippingFee = eligibleAmount > 0 && eligibleAmount >= 500000 ? 0 : eligibleAmount > 0 ? 30000 : 0;
  const shippingRate = Number.isFinite(Number(shippingDiscountPercent)) ? Math.min(100, Math.max(0, Number(shippingDiscountPercent))) : 0;
  const shippingFee = Math.max(0, baseShippingFee - Math.round(baseShippingFee * shippingRate / 100));
  const grandTotal = eligibleAmount + shippingFee;

  return {
    subtotal: normalizedSubtotal,
    discountTotal: normalizedDiscount,
    eligibleAmount,
    taxTotal,
    shippingFee,
    grandTotal
  };
}
function uniquePositiveIds(ids) {
  return [...new Set(ids
    .map((id) => Number(id))
    .filter((id) => Number.isInteger(id) && id > 0))];
}
async function recordMixMatchCartEvent(sourceLook, productIds, connection) {
  const contentKey = String(sourceLook?.contentKey || "").trim().toLowerCase();
  const lookKey = String(sourceLook?.lookKey || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{1,119}$/.test(contentKey) || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(lookKey)) return;
  try {
    const [rows] = await connection.execute(
      `SELECT content_json AS content FROM cms_contents
       WHERE content_key = ? AND content_type = 'mix_match_collection' AND status = 'published'
         AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW())
       LIMIT 1`,
      [contentKey]
    );
    if (!rows[0]) return;
    let content = rows[0].content || {};
    if (typeof content === "string") {
      try { content = JSON.parse(content) || {}; } catch { return; }
    }
    const looks = Array.isArray(content.looks) ? content.looks : [{ key: "main", productIds: content.productIds || [] }];
    const selected = looks.find((look, index) => String(look?.key || look?.slug || (index === 0 ? "main" : `look-${index + 1}`)).toLowerCase() === lookKey);
    if (!selected) return;
    const configuredIds = Array.isArray(selected.productIds)
      ? selected.productIds
      : Array.isArray(selected.items)
        ? selected.items.map((item) => typeof item === "number" ? item : item?.productId ?? item?.product_id)
        : [];
    const expected = uniquePositiveIds(configuredIds.map(Number));
    const actual = uniquePositiveIds(productIds.map(Number));
    if (!expected.length || expected.length !== actual.length || expected.some((id) => !actual.includes(id))) return;
    await auditLogRepository.recordEvent({
      actorRole: "CUSTOMER",
      module: "mix_match",
      action: "mix_match.add_cart",
      entityType: "lookbook",
      entityLabel: `${contentKey}:${lookKey}`,
      summary: "Khách đã thêm đủ sản phẩm của bộ phối vào giỏ."
    }, connection);
  } catch {
    // Analytics must not fail a valid cart update.
  }
}
function normalizeLoyaltyPoints(value) {
  if (value === undefined || value === null || value === "") return 0;
  const points = Number(value);
  if (!Number.isSafeInteger(points) || points < 0 || points > 1000000000) {
    throw new AppError("Số điểm sử dụng phải là số nguyên không âm.", 422, "REWARDS_POINTS_INVALID");
  }
  return points;
}

function normalizeStoreCreditAmount(value) {
  if (value === undefined || value === null || value === "") return 0;
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 100000000000) {
    throw new AppError("Số dư N&L cần dùng phải là số tiền nguyên không âm.", 422, "STORE_CREDIT_AMOUNT_INVALID");
  }
  return amount;
}

function normalizeRequiredString(value, message, code) {
  const normalizedValue = String(value || "").trim();

  if (!normalizedValue) {
    throw new AppError(message, 422, code);
  }

  return normalizedValue;
}

export function createVariantKey(payload) {
  if (!payload.variantId) return `${payload.productId}|base`;
  return [
    payload.productId,
    payload.variantId,
    payload.size.toLowerCase(),
    payload.color.toLowerCase()
  ].join("|");
}

function isSameProductImage(allowedImageUrl, selectedImageUrl) {
  const allowed = String(allowedImageUrl || "").trim();
  const selected = String(selectedImageUrl || "").trim();
  if (!allowed || !selected) return false;
  if (allowed === selected) return true;
  try {
    const base = "http://local.invalid";
    const allowedUrl = new URL(allowed, base);
    const selectedUrl = new URL(selected, base);
    if (allowedUrl.origin !== base && allowedUrl.origin !== selectedUrl.origin) return false;
    return decodeURIComponent(allowedUrl.pathname) === decodeURIComponent(selectedUrl.pathname)
      && allowedUrl.search === selectedUrl.search;
  } catch {
    return false;
  }
}

async function createCheckoutPaymentGuide({ method, orderId, orderCode, amount, transactionCode }) {
  const adapter = createPaymentProviderAdapter(method);
  if (!adapter) {
    return {
      provider: String(method || "cod").toUpperCase(),
      available: true,
      status: "PENDING",
      transactionId: transactionCode,
      orderId,
      orderCode,
      amount: Number(amount || 0),
      currency: "VND",
      message: "Don hang da duoc tao va dang cho xu ly."
    };
  }

  return adapter.createPaymentSession({ orderId, orderCode, amount, transactionCode });
}

function sanitizePaymentGuideForMetadata(guide) {
  if (!guide) return null;
  const { rawAccountNumber, ...safeGuide } = guide;
  return safeGuide;
}

function sanitizePaymentGuideForClient(guide, paymentTransactionId = null) {
  if (!guide) return null;
  const safeGuide = sanitizePaymentGuideForMetadata(guide);
  return {
    ...safeGuide,
    paymentTransactionId,
    payment_transaction_id: paymentTransactionId,
    transaction_id: paymentTransactionId,
    order_id: safeGuide.orderId || null,
    order_code: safeGuide.orderCode || null,
    qr_code_content: safeGuide.qrCodeUrl && !/^(data:image\/|blob:|https?:\/\/)/i.test(String(safeGuide.qrCodeUrl)) ? safeGuide.qrCodeUrl : "",
    qr_image: safeGuide.qrCodeUrl && /^(data:image\/|blob:|https?:\/\/)/i.test(String(safeGuide.qrCodeUrl)) ? safeGuide.qrCodeUrl : "",
    pay_url: safeGuide.payUrl || "",
    expires_at: safeGuide.expiresAt || null,
    status: String(safeGuide.status || "PENDING").toLowerCase()
  };
}

function createTransferContent(orderCode) {
  const cleanCode = String(orderCode || "ORDER").replace(/[^a-zA-Z0-9]/g, "").slice(-18).toUpperCase();
  return `NL ${cleanCode}`;
}

function normalizePaymentMethodCode(value) {
  const method = String(value || "").trim().toLowerCase();
  return method === "credit_card" ? "CREDIT_CARD" : method;
}

function createOrderCode() {
  return `ORD-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

function createPaymentTransactionCode() {
  return `PAY-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

function createOrderItemName(item) {
  const variantLabel = [item.color, item.size].filter(Boolean).join(" / ");
  return variantLabel ? `${item.productName} (${variantLabel})` : item.productName;
}

function parseStoredIdempotencyResult(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
