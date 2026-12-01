import { customerApi, customerAuth } from "./customer-auth.js";
import { getCartErrorMessage } from "./cart-error-message.js";

let cachedCart = null;
let cachedAccountId = null;
let cartAddRevision = 0;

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
}

window.addEventListener("fashion-customer-auth-changed", (event) => {
  const reason = String(event?.detail?.reason || "");
  const accountId = getAccountId();
  if (["logout", "refresh-failed", "restore-session-failed", "guest", "storage-sync"].includes(reason)
    || (cachedAccountId && accountId && cachedAccountId !== accountId)) {
    clearCachedCart();
  }
});

export const customerCart = {
  getCachedCart() {
    if (!customerAuth.isAuthenticated() || cachedAccountId !== getAccountId()) return null;
    return cachedCart;
  },

  clearCachedCart,

  async load(options = {}) {
    if (!customerAuth.isAuthenticated()) {
      clearCachedCart();
      return createEmptyCart();
    }

    const requestedAccountId = getAccountId();
    const requestedRevision = cartAddRevision;
    const response = await customerApi("/cart", options);
    if (requestedRevision !== cartAddRevision
      && requestedAccountId === getAccountId()
      && cachedAccountId === requestedAccountId
      && cachedCart) {
      return cachedCart;
    }
    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async addItem(payload) {
    const requestedAccountId = getAccountId();
    const response = await customerApi("/cart/items", {
      method: "POST",
      body: payload
    });

    cartAddRevision += 1;
    return rememberCartAfterAdd(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async updateQuantity(itemId, quantity) {
    const requestedAccountId = getAccountId();
    const response = await customerApi(`/cart/items/${itemId}`, {
      method: "PATCH",
      body: { quantity }
    });

    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async removeItem(itemId) {
    const requestedAccountId = getAccountId();
    const response = await customerApi(`/cart/items/${itemId}`, {
      method: "DELETE"
    });

    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async removeItems(itemIds) {
    const requestedAccountId = getAccountId();
    const response = await customerApi("/cart/items", {
      method: "DELETE",
      body: { itemIds }
    });

    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async selectItem(itemId, isSelected) {
    const requestedAccountId = getAccountId();
    const response = await customerApi(`/cart/items/${itemId}/select`, {
      method: "PATCH",
      body: { isSelected }
    });

    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async selectAll(isSelected) {
    const requestedAccountId = getAccountId();
    const response = await customerApi("/cart/items/select-all", {
      method: "PATCH",
      body: { isSelected }
    });

    return rememberCart(response.data.cart || createEmptyCart(), requestedAccountId);
  },

  async checkout(payload, idempotencyKey) {
    const response = await customerApi("/cart/checkout", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: payload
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

