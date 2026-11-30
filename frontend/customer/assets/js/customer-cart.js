import { customerApi, customerAuth } from "./customer-auth.js";
import { getCartErrorMessage } from "./cart-error-message.js";

export const customerCart = {
  async load(options = {}) {
    if (!customerAuth.isAuthenticated()) {
      return createEmptyCart();
    }

    const response = await customerApi("/cart", options);
    return response.data.cart || createEmptyCart();
  },

  async addItem(payload) {
    const response = await customerApi("/cart/items", {
      method: "POST",
      body: payload
    });

    return response.data.cart || createEmptyCart();
  },

  async updateQuantity(itemId, quantity) {
    const response = await customerApi(`/cart/items/${itemId}`, {
      method: "PATCH",
      body: { quantity }
    });

    return response.data.cart || createEmptyCart();
  },

  async removeItem(itemId) {
    const response = await customerApi(`/cart/items/${itemId}`, {
      method: "DELETE"
    });

    return response.data.cart || createEmptyCart();
  },

  async removeItems(itemIds) {
    const response = await customerApi("/cart/items", {
      method: "DELETE",
      body: { itemIds }
    });

    return response.data.cart || createEmptyCart();
  },

  async selectItem(itemId, isSelected) {
    const response = await customerApi(`/cart/items/${itemId}/select`, {
      method: "PATCH",
      body: { isSelected }
    });

    return response.data.cart || createEmptyCart();
  },

  async selectAll(isSelected) {
    const response = await customerApi("/cart/items/select-all", {
      method: "PATCH",
      body: { isSelected }
    });

    return response.data.cart || createEmptyCart();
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

