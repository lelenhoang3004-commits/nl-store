const VIETNAM_PHONE_REGEX = /^(0|\+84)(3|5|7|8|9)\d{8}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateCheckoutValues(values = {}) {
  const errors = {};
  const customerName = String(values.customerName || "").trim();
  const customerPhone = String(values.customerPhone || "").trim();
  const customerEmail = String(values.customerEmail || "").trim();
  const address = String(values.line1 || "").trim();
  const provinceCode = String(values.provinceCode || "").trim();
  const wardCode = String(values.wardCode || "").trim();
  const paymentMethod = String(values.paymentMethod || "").trim();

  if (!customerName) errors.customerName = "Vui lòng nhập họ tên người nhận.";

  if (!customerPhone) {
    errors.customerPhone = "Vui lòng nhập số điện thoại.";
  } else if (!VIETNAM_PHONE_REGEX.test(customerPhone.replace(/[\s.-]/g, ""))) {
    errors.customerPhone = "Số điện thoại không hợp lệ.";
  }

  if (!customerEmail) {
    errors.customerEmail = "Vui lòng nhập địa chỉ email.";
  } else if (!EMAIL_REGEX.test(customerEmail)) {
    errors.customerEmail = "Địa chỉ email không hợp lệ.";
  }

  if (!address) errors.line1 = "Vui lòng nhập địa chỉ giao hàng.";

  if (!provinceCode || values.provinceValid === false) {
    errors.provinceCode = "Vui lòng chọn tỉnh/thành phố.";
  }

  if (!wardCode || values.wardValid === false) {
    errors.wardCode = "Vui lòng chọn phường/xã.";
  }

  if (!paymentMethod) errors.paymentMethod = "Vui lòng chọn phương thức thanh toán.";

  return { errors, isValid: Object.keys(errors).length === 0 };
}
