import { AppError } from "../utils/app-error.util.js";

export function requireCustomerSession(request, _response, next) {
  if (String(request.user?.role || "").toUpperCase() !== "CUSTOMER" || request.user?.sessionAudience !== "customer") {
    return next(new AppError("Chức năng này chỉ dành cho phiên đăng nhập khách hàng.", 403, "CUSTOMER_SESSION_REQUIRED"));
  }
  return next();
}
