export const PAYMENT_METHOD_LABELS = Object.freeze({
  cod: "Thanh toán khi nhận hàng (COD)",
  bank_transfer: "Chuyển khoản ngân hàng",
  bank_personal_qr: "Chuyển khoản ngân hàng",
  bank_qr: "Chuyển khoản ngân hàng",
  bank: "Chuyển khoản ngân hàng",
  banking: "Chuyển khoản ngân hàng",
  bank_transfer_qr: "Chuyển khoản ngân hàng",
  momo: "Ví điện tử MoMo",
  momo_personal_qr: "Ví điện tử MoMo",
  credit_card: "Thẻ tín dụng",
  credit_card_demo: "Thẻ tín dụng (mô phỏng)",
  store_credit: "Số dư N&L Store",
  vnpay: "Thanh toán qua VNPAY"
});

export const SUPPORTED_CHECKOUT_PAYMENT_METHODS = Object.freeze([
  { code: "cod", label: PAYMENT_METHOD_LABELS.cod, footerLabel: "Thanh toán khi nhận hàng" },
  { code: "bank_transfer", label: PAYMENT_METHOD_LABELS.bank_transfer, footerLabel: "Chuyển khoản ngân hàng" },
  { code: "momo", label: PAYMENT_METHOD_LABELS.momo, footerLabel: "Ví điện tử MoMo" },
  { code: "CREDIT_CARD", label: PAYMENT_METHOD_LABELS.credit_card, footerLabel: "Thẻ tín dụng" }
]);

const ORDER_STATUS_LABELS = Object.freeze({
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  processing: "Đang xử lý",
  shipping: "Đang giao hàng",
  shipped: "Đang giao hàng",
  delivered: "Đã giao hàng",
  completed: "Hoàn tất",
  cancelled: "Đã hủy",
  canceled: "Đã hủy",
  refunded: "Đã hoàn tiền"
});

const PAYMENT_STATUS_LABELS = Object.freeze({
  pending: "Chờ thanh toán",
  unpaid: "Chờ thanh toán",
  customer_reported: "Khách đã báo thanh toán",
  waiting_confirmation: "Chờ cửa hàng xác nhận",
  processing: "Đang xử lý thanh toán",
  paid: "Đã thanh toán",
  success: "Đã thanh toán",
  completed: "Đã thanh toán",
  succeeded: "Đã thanh toán",
  failed: "Thanh toán thất bại",
  cancelled: "Đã hủy",
  canceled: "Đã hủy",
  expired: "Đã hết hạn",
  refunded: "Đã hoàn tiền",
  partial: "Đã thanh toán một phần"
});

const ROLE_LABELS = Object.freeze({
  admin: "Quản trị viên",
  staff: "Nhân viên",
  customer: "Khách hàng",
  user: "Người dùng"
});

const USER_STATUS_LABELS = Object.freeze({
  active: "Đang hoạt động",
  inactive: "Ngừng hoạt động",
  locked: "Đã khóa",
  pending: "Chờ xác nhận"
});

const PRODUCT_STATUS_LABELS = Object.freeze({
  active: "Đang bán",
  inactive: "Tạm ngừng bán",
  draft: "Bản nháp",
  archived: "Đã lưu trữ",
  deleted: "Đã xóa",
  in_stock: "Còn hàng",
  out_of_stock: "Hết hàng"
});

const VOUCHER_STATUS_LABELS = Object.freeze({
  active: "Đang hoạt động",
  inactive: "Tạm khóa",
  scheduled: "Chưa bắt đầu",
  expired: "Hết hạn",
  soldout: "Hết lượt",
  used_up: "Hết lượt"
});

const PAYMENT_PROVIDER_LABELS = Object.freeze({
  cod: "Thanh toán khi nhận hàng (COD)",
  manual: "Thanh toán thủ công",
  bank: "Ngân hàng",
  bank_transfer: "Chuyển khoản ngân hàng",
  banking: "Chuyển khoản ngân hàng",
  bank_transfer_qr: "Ngân hàng",
  bank_personal_qr: "Ngân hàng",
  bank_qr: "Ngân hàng",
  momo: "Ví điện tử MoMo",
  momo_personal_qr: "Ví điện tử MoMo",
  credit_card: "Thẻ tín dụng",
  store_credit: "Số dư N&L Store",
  vnpay: "VNPAY",
  paypal: "PayPal",
  stripe: "Stripe"
});

export function formatOrderStatus(status = "") {
  return ORDER_STATUS_LABELS[normalizeCode(status)] || "Chưa cập nhật";
}

export function formatPaymentMethod(method = "") {
  const raw = String(method ?? "").trim();
  if (!raw) return "Chưa cập nhật";
  const key = normalizeCode(raw);
  return PAYMENT_METHOD_LABELS[key] || "Phương thức khác";
}

export function formatPaymentStatus(status = "") {
  return PAYMENT_STATUS_LABELS[normalizeCode(status)] || "Chưa cập nhật";
}

export function formatPaymentProvider(provider = "") {
  const raw = String(provider ?? "").trim();
  if (!raw) return "Chưa cập nhật";
  return PAYMENT_PROVIDER_LABELS[normalizeCode(raw)] || "Đơn vị thanh toán khác";
}

export function normalizePaymentStatus(status = "") {
  const key = normalizeCode(status);
  if (key === "success" || key === "completed" || key === "succeeded") return "paid";
  if (key === "canceled") return "cancelled";
  if (key === "waiting_confirmation" || key === "customer_reported") return "processing";
  if (key === "unpaid") return "pending";
  return key;
}

export function normalizeOrderStatus(status = "") {
  const key = normalizeCode(status);
  if (key === "canceled") return "cancelled";
  return key;
}

export function formatRole(role = "") {
  return ROLE_LABELS[normalizeCode(role)] || "Người dùng";
}

export function formatUserRole(role = "") {
  return formatRole(role);
}

export function formatUserStatus(status = "") {
  return USER_STATUS_LABELS[normalizeCode(status)] || "Chưa cập nhật";
}

export function formatProductStatus(status = "") {
  return PRODUCT_STATUS_LABELS[normalizeCode(status)] || "Chưa cập nhật";
}

export function formatVariantStatus(status = "") {
  return formatProductStatus(status);
}

export function formatVoucherStatus(status = "") {
  return VOUCHER_STATUS_LABELS[normalizeCode(status)] || "Chưa cập nhật";
}

function normalizeCode(value = "") {
  return String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}
