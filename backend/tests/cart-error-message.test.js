import test from "node:test";
import assert from "node:assert/strict";
import { getCartErrorMessage } from "../../frontend/customer/assets/js/cart-error-message.js";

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
