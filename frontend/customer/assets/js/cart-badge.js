export function updateCustomerCartBadge(root, quantity) {
  const badge = root?.querySelector?.("[data-cart-badge]");
  if (!badge) return;

  const normalizedQuantity = Math.max(0, Math.floor(Number(quantity) || 0));
  badge.textContent = String(normalizedQuantity);
  badge.setAttribute("aria-label", `${normalizedQuantity} sản phẩm trong giỏ hàng`);
}
