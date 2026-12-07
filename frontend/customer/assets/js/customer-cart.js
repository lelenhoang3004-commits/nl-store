import { customerApi, customerAuth } from "./customer-auth.js?v=20261207-customer-session-v1";
import { getCartErrorMessage } from "./cart-error-message.js";

let cachedCart = null;
let cachedAccountId = null;
let cachedCartUpdatedAt = 0;
let cartMutationRevision = 0;
let optimisticAddSequence = 0;
const optimisticAdds = new Map();
const cartAddQueues = new Map();

function getAccountId() {
  const user = customerAuth.getUser();
  const id = user?.id ?? user?.userId ?? user?.user_id;
  return id == null ? null : String(id);
}

function rememberCart(cart, requestedAccountId = getAccountId()) {
  const accountId = getAccountId();
  if (!customerAuth.isAuthenticated() || accountId == null) {
    clearCachedCart();
    return cart || createEmptyCart();
  }
  if (requestedAccountId !== accountId) {
    return createEmptyCart();
  }
  cachedAccountId = accountId;
  cachedCart = cart || createEmptyCart();
  cachedCartUpdatedAt = Date.now();
  return cachedCart;
}

function rememberCartAfterAdd(cart, requestedAccountId = getAccountId()) {
  const accountId = getAccountId();
  if (!customerAuth.isAuthenticated() || accountId == null) {
    clearCachedCart();
    return createEmptyCart();
  }
  if (requestedAccountId !== accountId) return createEmptyCart();

  if (cachedAccountId === accountId && getCartTotalQuantity(cachedCart) > getCartTotalQuantity(cart)) {
    return cachedCart;
  }
  return rememberCart(cart, requestedAccountId);
}

function getCartTotalQuantity(cart = {}) {
  const totalQuantity = Number(cart.totalQuantity ?? cart.total_quantity);
  if (Number.isFinite(totalQuantity)) return Math.max(0, totalQuantity);
  return (Array.isArray(cart.items) ? cart.items : []).reduce((total, item) => total + Number(item.quantity || 0), 0);
}

function clearCachedCart() {
  cachedAccountId = null;
  cachedCart = null;
  cachedCartUpdatedAt = 0;
  optimisticAdds.clear();
  cartMutationRevision += 1;
}

function getCartLineKey(item = {}) {
  const productId = String(item.productId ?? item.product_id ?? item.id ?? "");
  const variantId = item.variantId ?? item.variant_id ?? item.variantKey ?? item.variant_key;
  const size = String(item.size || "");
  const color = String(item.color || "");
  const optionKey = variantId != null && variantId !== ""
    ? `variant:${variantId}`
    : size || color
      ? `options:${size}|${color}`
      : "base";
  return `${productId}|${optionKey}`;
}

function getPendingAddGroups(accountId = getAccountId()) {
  const groups = new Map();
  if (!accountId) return groups;

  for (const operation of optimisticAdds.values()) {
    if (operation.accountId !== accountId) continue;
    const existing = groups.get(operation.lineKey);
    if (existing) {
      existing.quantity += operation.quantity;
    } else {
      groups.set(operation.lineKey, {
        ...operation.item,
        lineKey: operation.lineKey,
        quantity: operation.quantity
      });
    }
  }
  return groups;
}

function mergePendingAdds(cart, accountId = getAccountId()) {
  const groups = getPendingAddGroups(accountId);
  if (!groups.size) return cart;

  const base = cart || createEmptyCart();
  const baseQuantity = getCartTotalQuantity(base);
  const optimisticItems = [...groups.values()].map((item) => ({
    ...item,
    id: `optimistic-${item.lineKey}`,
    quantity: item.quantity,
    totalPrice: Number(item.unitPrice || 0) * item.quantity,
    isSelected: false,
    isOptimistic: true,
    syncStatus: "pending"
  }));
  const pendingQuantity = optimisticItems.reduce((total, item) => total + item.quantity, 0);

  return {
    ...base,
    items: [...(Array.isArray(base.items) ? base.items : []), ...optimisticItems],
    totalQuantity: baseQuantity + pendingQuantity,
    hasPendingAdds: true
  };
}

function getCachedCartView() {
  if (!customerAuth.isAuthenticated()) return null;
  const accountId = getAccountId();
  const accountCart = cachedAccountId === accountId ? cachedCart : null;
  if (!accountCart && !getPendingAddGroups(accountId).size) return null;
  return mergePendingAdds(accountCart || createEmptyCart(), accountId);
}

function finishOptimisticAdd(operation) {
  if (!operation?.id || !optimisticAdds.has(operation.id)) return getCachedCartView();
  optimisticAdds.delete(operation.id);
  cartMutationRevision += 1;
  return getCachedCartView();
}

window.addEventListener("fashion-customer-auth-changed", (event) => {
  const reason = String(event?.detail?.reason || "");
  const accountId = getAccountId();
  if (["logout", "refresh-failed", "restore-session-failed", "guest", "storage-sync"].includes(reason)
    || (cachedAccountId && accountId && cachedAccountId !== accountId)) {
    clearCachedCart();
    return;
  }

  for (const [id, operation] of optimisticAdds) {
    if (operation.accountId !== accountId) optimisticAdds.delete(id);
  }
});

export const customerCart = {
  getCurrentAccountId() {
    return customerAuth.isAuthenticated() ? getAccountId() : null;
  },

  getCachedCart() {
    return getCachedCartView();
  },

  hasPendingAdds() {
    return getPendingAddGroups(getAccountId()).size > 0;
  },

  isCachedCartFresh(maxAgeMs = 15000) {
    return Boolean(customerAuth.isAuthenticated()
      && cachedAccountId === getAccountId()
      && cachedCart
      && Date.now() - cachedCartUpdatedAt < maxAgeMs);
  },

  beginOptimisticAdd(payload, product = {}) {
    if (!customerAuth.isAuthenticated()) return null;
    const productId = payload?.productId ?? payload?.product_id ?? product.productId ?? product.product_id ?? product.id;
    if (productId == null || productId === "") return null;

    const quantityValue = Number(payload?.quantity || 1);
    const quantity = Number.isInteger(quantityValue) && quantityValue > 0 ? quantityValue : 1;
    const accountId = getAccountId();
    if (!accountId) return null;

    const item = {
      productId,
      variantId: payload?.variantId ?? payload?.variant_id ?? null,
      variantKey: payload?.variantKey ?? payload?.variant_key ?? null,
      productName: product.productName || product.product_name || product.name || "Sản phẩm",
      productSku: product.productSku || product.product_sku || product.sku || null,
      productImageUrl: product.productImageUrl || product.product_image_url || product.selectedImageUrl || product.selected_image_url || product.imageUrl || product.image_url || null,
      size: payload?.size || null,
      color: payload?.color || null,
      unitPrice: Math.max(0, Number(product.unitPrice ?? product.unit_price ?? product.finalPrice ?? product.final_price ?? product.salePrice ?? product.sale_price ?? product.price ?? 0) || 0),
      productStock: Math.max(0, Number(product.productStock ?? product.product_stock ?? product.stock ?? 0) || 0)
    };
    const operation = {
      id: `cart-add-${++optimisticAddSequence}`,
      accountId,
      lineKey: getCartLineKey({ ...item, productId }),
      quantity,
      item
    };

    optimisticAdds.set(operation.id, operation);
    cartMutationRevision += 1;
    return { id: operation.id, accountId };
  },

  rollbackOptimisticAdd(operation) {
    return finishOptimisticAdd(operation);
  },

  clearCachedCart,

  setCachedCart(cart) {
    cartMutationRevision += 1;
    return mergePendingAdds(rememberCart(cart || createEmptyCart()));
  },

  async load(options = {}) {
    if (!customerAuth.isAuthenticated()) {
      clearCachedCart();
      return createEmptyCart();
    }

    const requestedAccountId = getAccountId();
    const requestedRevision = cartMutationRevision;
    const response = await customerApi("/cart", options);
    if (requestedAccountId !== getAccountId()) return createEmptyCart();
    if (getPendingAddGroups(requestedAccountId).size) {
      return this.getCachedCart() || createEmptyCart();
    }
    if (requestedRevision !== cartMutationRevision
      && cachedAccountId === requestedAccountId
      && cachedCart) {
      return this.getCachedCart() || cachedCart;
    }
    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  addItem(payload, { optimisticOperation = null } = {}) {
    const requestedAccountId = optimisticOperation?.accountId ?? getAccountId();
    const previous = cartAddQueues.get(requestedAccountId) || Promise.resolve();
    const request = previous.catch(() => {}).then(async () => {
      if (!customerAuth.isAuthenticated()
        || requestedAccountId !== getAccountId()
        || (optimisticOperation && !optimisticAdds.has(optimisticOperation.id))) {
        finishOptimisticAdd(optimisticOperation);
        const error = new Error("Tài khoản đã thay đổi. Vui lòng thử thêm sản phẩm lại.");
        error.code = "CART_ACCOUNT_CHANGED";
        throw error;
      }

      try {
        const response = await customerApi("/cart/items", {
          method: "POST",
          body: payload
        });
        cartMutationRevision += 1;
        const confirmedCart = rememberCartAfterAdd(response.data.cart || createEmptyCart(), requestedAccountId);
        finishOptimisticAdd(optimisticOperation);
        return this.getCachedCart() || confirmedCart;
      } catch (error) {
        finishOptimisticAdd(optimisticOperation);
        throw error;
      }
    });
    const queueBarrier = request.then(() => undefined, () => undefined);
    cartAddQueues.set(requestedAccountId, queueBarrier);
    queueBarrier.then(() => {
      if (cartAddQueues.get(requestedAccountId) === queueBarrier) cartAddQueues.delete(requestedAccountId);
    });
    return request;
  },

  addItems(items, sourceLook = null) {
    const requestedAccountId = getAccountId();
    const previous = cartAddQueues.get(requestedAccountId) || Promise.resolve();
    const request = previous.catch(() => {}).then(async () => {
      if (!customerAuth.isAuthenticated() || !requestedAccountId || requestedAccountId !== getAccountId()) {
        const error = new Error("Vui lòng đăng nhập lại để thêm bộ phối vào giỏ hàng.");
        error.code = "CART_ACCOUNT_CHANGED";
        throw error;
      }
      const response = await customerApi("/cart/items/bundle", {
        method: "POST",
        body: { items, ...(sourceLook ? { sourceLook } : {}) }
      });
      cartMutationRevision += 1;
      const confirmedCart = rememberCartAfterAdd(response.data.cart || createEmptyCart(), requestedAccountId);
      return this.getCachedCart() || confirmedCart;
    });
    const queueBarrier = request.then(() => undefined, () => undefined);
    cartAddQueues.set(requestedAccountId, queueBarrier);
    queueBarrier.then(() => {
      if (cartAddQueues.get(requestedAccountId) === queueBarrier) cartAddQueues.delete(requestedAccountId);
    });
    return request;
  },

  async updateQuantity(itemId, quantity) {
    const requestedAccountId = getAccountId();
    const response = await customerApi(`/cart/items/${itemId}`, {
      method: "PATCH",
      body: { quantity }
    });

    cartMutationRevision += 1;
    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async removeItem(itemId) {
    const requestedAccountId = getAccountId();
    const response = await customerApi(`/cart/items/${itemId}`, {
      method: "DELETE"
    });

    cartMutationRevision += 1;
    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async removeItems(itemIds) {
    const requestedAccountId = getAccountId();
    const response = await customerApi("/cart/items", {
      method: "DELETE",
      body: { itemIds }
    });

    cartMutationRevision += 1;
    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async selectItem(itemId, isSelected) {
    const requestedAccountId = getAccountId();
    const response = await customerApi(`/cart/items/${itemId}/select`, {
      method: "PATCH",
      body: { isSelected }
    });

    cartMutationRevision += 1;
    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async selectAll(isSelected) {
    const requestedAccountId = getAccountId();
    const response = await customerApi("/cart/items/select-all", {
      method: "PATCH",
      body: { isSelected }
    });

    cartMutationRevision += 1;
    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async checkout(payload, idempotencyKey) {
    const response = await customerApi("/cart/checkout", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: payload,
      timeout: 25000
    });

    return response.data;
  },

  async recoverCheckoutAttempt(attemptId, recoveryVersion = 1) {
    const version = Number(recoveryVersion) === 2 ? 2 : 1;
    const response = await customerApi(`/orders/my/checkout-attempts/${encodeURIComponent(attemptId)}?recoveryVersion=${version}`, {
      routeScoped: false,
      timeout: 4000
    });
    return response.data;
  }
};

export function createEmptyCart() {
  return {
    items: [],
    totalQuantity: 0,
    subtotal: 0
  };
}

export { getCartErrorMessage };

