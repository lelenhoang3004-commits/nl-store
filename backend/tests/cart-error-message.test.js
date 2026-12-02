import test from "node:test";
import assert from "node:assert/strict";
import { getCartErrorMessage, getCheckoutErrorMessage } from "../../frontend/customer/assets/js/cart-error-message.js";

test("cart validation details are translated to a field-specific Vietnamese message", () => {
  assert.equal(
    getCartErrorMessage({
      status: 422,
      code: "VALIDATION_ERROR",
      message: "Validation failed.",
      details: [{ field: "quantity", code: "INVALID_CART_QUANTITY" }]
    }),
    "Số lượng phải là số nguyên từ 1 đến 99."
  );
});

test("cart payload errors do not expose the generic English validation message", () => {
  assert.equal(
    getCartErrorMessage({ status: 422, code: "VALIDATION_ERROR", message: "Validation failed.", details: [] }),
    "Thông tin sản phẩm chưa hợp lệ. Hãy tải lại trang rồi thử lại."
  );
});

test("checkout stock errors identify the product and explain how to resolve the quantity", () => {
  assert.equal(
    getCheckoutErrorMessage({
      code: "CART_STOCK_EXCEEDED",
      message: "Requested quantity exceeds available product stock.",
      details: { productName: "Dây chuyền", availableStock: 4, requestedQuantity: 5 }
    }),
    "Dây chuyền hiện còn 4 sản phẩm, nhưng giỏ hàng đang yêu cầu 5. Hãy giảm số lượng rồi đặt hàng lại."
  );
});

test("variant checkout stock errors include size and color while hiding English API text", () => {
  const message = getCheckoutErrorMessage({
    code: "CART_VARIANT_STOCK_EXCEEDED",
    message: "Requested quantity exceeds variant stock.",
    details: { productName: "Áo thun", size: "M", color: "Đen", stock: 2, requestedQuantity: 3 }
  });

  assert.match(message, /Áo thun \(size M, màu Đen\)/);
  assert.match(message, /còn 2 sản phẩm.*yêu cầu 3/);
  assert.doesNotMatch(message, /Requested quantity/);
});
