import test from "node:test";
import assert from "node:assert/strict";
import { validateCheckoutValues } from "../assets/js/checkout-validation.js";

const validValues = {
  customerName: "Nguyen Van A",
  customerPhone: "0912345678",
  customerEmail: "customer@example.com",
  line1: "123 Nguyen Hue",
  provinceCode: "79",
  provinceValid: true,
  wardCode: "26734",
  wardValid: true,
  paymentMethod: "cod"
};

test("checkout rejects an empty form with a field-level error for every required value", () => {
  const result = validateCheckoutValues();
  assert.equal(result.isValid, false);
  assert.deepEqual(Object.keys(result.errors), [
    "customerName", "customerPhone", "customerEmail", "line1", "provinceCode", "wardCode", "paymentMethod"
  ]);
});

test("checkout treats whitespace-only recipient names and addresses as missing", () => {
  const result = validateCheckoutValues({ ...validValues, customerName: "   ", line1: "  " });
  assert.equal(result.errors.customerName, "Vui lòng nhập họ tên người nhận.");
  assert.equal(result.errors.line1, "Vui lòng nhập địa chỉ giao hàng.");
});

test("checkout phone validation matches supported Vietnamese mobile formats", () => {
  assert.equal(validateCheckoutValues({ ...validValues, customerPhone: "091-234-5678" }).isValid, true);
  assert.equal(validateCheckoutValues({ ...validValues, customerPhone: "123456789" }).errors.customerPhone, "Số điện thoại không hợp lệ.");
});

test("checkout email validation matches the backend email rule", () => {
  assert.equal(validateCheckoutValues({ ...validValues, customerEmail: "a@b.c" }).errors.customerEmail, "Địa chỉ email không hợp lệ.");
  assert.equal(validateCheckoutValues({ ...validValues, customerEmail: "not-an-email" }).errors.customerEmail, "Địa chỉ email không hợp lệ.");
});

test("checkout rejects a ward that is not an option for the selected province", () => {
  const result = validateCheckoutValues({ ...validValues, wardValid: false });
  assert.equal(result.errors.wardCode, "Vui lòng chọn phường/xã.");
});

test("checkout requires an explicitly selected payment method", () => {
  const result = validateCheckoutValues({ ...validValues, paymentMethod: "" });
  assert.equal(result.errors.paymentMethod, "Vui lòng chọn phương thức thanh toán.");
});

test("checkout leaves note, voucher and map coordinates optional", () => {
  assert.equal(validateCheckoutValues(validValues).isValid, true);
});
