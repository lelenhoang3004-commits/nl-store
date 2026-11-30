import assert from "node:assert/strict";
import { test } from "node:test";
import { updateCustomerCartBadge } from "../customer/assets/js/cart-badge.js";

test("optimistic cart update changes only the existing badge and normalizes quantity", () => {
  const badge = {
    textContent: "0",
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; }
  };
  let queriedSelector = "";
  const header = { querySelector(selector) { queriedSelector = selector; return badge; } };

  updateCustomerCartBadge(header, 2.9);

  assert.equal(queriedSelector, "[data-cart-badge]");
  assert.equal(badge.textContent, "2");
  assert.equal(badge.attributes["aria-label"], "2 sản phẩm trong giỏ hàng");
  updateCustomerCartBadge(header, -3);
  assert.equal(badge.textContent, "0");
});

test("cart badge update safely handles a missing header or badge", () => {
  assert.doesNotThrow(() => updateCustomerCartBadge(null, 1));
  assert.doesNotThrow(() => updateCustomerCartBadge({ querySelector: () => null }, 1));
});
