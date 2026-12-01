import assert from "node:assert/strict";
import test from "node:test";
import {
  SUPPORTED_CHECKOUT_PAYMENT_METHODS,
  formatOrderStatus,
  formatPaymentMethod,
  formatPaymentProvider,
  formatPaymentStatus,
  formatProductStatus,
  formatRole,
  formatUserStatus
} from "../admin/utils/payment-formatters.js";

test("payment method labels are localized while checkout API values remain unchanged", () => {
  assert.equal(formatPaymentMethod("cod"), "Thanh toán khi nhận hàng (COD)");
  assert.equal(formatPaymentMethod("bank_transfer"), "Chuyển khoản ngân hàng");
  assert.equal(formatPaymentMethod("momo"), "Ví điện tử MoMo");
  assert.equal(formatPaymentMethod("CREDIT_CARD_DEMO"), "Thẻ tín dụng (mô phỏng)");
  assert.equal(formatPaymentMethod("vnpay"), "Thanh toán qua VNPAY");
  assert.equal(formatPaymentMethod("zalopay"), "Phương thức khác");
  assert.equal(formatPaymentMethod(null), "Chưa cập nhật");
  assert.deepEqual(SUPPORTED_CHECKOUT_PAYMENT_METHODS.map(({ code }) => code), ["cod", "bank_transfer", "momo", "CREDIT_CARD"]);
});

test("order and payment pending states stay distinct and unknown values do not leak", () => {
  assert.equal(formatOrderStatus("pending"), "Chờ xác nhận");
  assert.equal(formatPaymentStatus("pending"), "Chờ thanh toán");
  assert.equal(formatOrderStatus("shipping"), "Đang giao hàng");
  assert.equal(formatPaymentStatus("paid"), "Đã thanh toán");
  assert.equal(formatOrderStatus("internal_status_42"), "Chưa cập nhật");
  assert.equal(formatPaymentStatus(undefined), "Chưa cập nhật");
});

test("user, product, and provider enum labels are localized safely", () => {
  assert.equal(formatRole("admin"), "Quản trị viên");
  assert.equal(formatRole("customer"), "Khách hàng");
  assert.equal(formatUserStatus("inactive"), "Ngừng hoạt động");
  assert.equal(formatUserStatus("locked"), "Đã khóa");
  assert.equal(formatProductStatus("in_stock"), "Còn hàng");
  assert.equal(formatProductStatus("out_of_stock"), "Hết hàng");
  assert.equal(formatProductStatus(null), "Chưa cập nhật");
  assert.equal(formatPaymentProvider("MOMO_PERSONAL_QR"), "Ví điện tử MoMo");
  assert.equal(formatPaymentProvider("private_provider_code"), "Đơn vị thanh toán khác");
  assert.equal(formatPaymentProvider(undefined), "Chưa cập nhật");
});
