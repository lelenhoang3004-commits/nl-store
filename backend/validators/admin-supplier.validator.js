import { createValidationError, createValidationResult } from "./base.validator.js";

export function validateSupplierList({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 150) errors.push(error("search", "Nội dung tìm kiếm quá dài.", "query"));
  if (query.status && !["all", "active", "inactive"].includes(String(query.status))) errors.push(error("status", "Trạng thái không hợp lệ.", "query"));
  return createValidationResult(errors);
}
export function validateReceiptList({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 150) errors.push(error("search", "Nội dung tìm kiếm quá dài.", "query"));
  if (query.status && !["all", "draft", "confirmed", "cancelled"].includes(String(query.status))) errors.push(error("status", "Trạng thái phiếu không hợp lệ.", "query"));
  if (query.supplierId && !positiveId(query.supplierId)) errors.push(error("supplierId", "Nhà cung cấp không hợp lệ.", "query"));
  return createValidationResult(errors);
}
export function validateSupplierPayload({ body = {} }) {
  const errors = [];
  if (String(body.code || "").trim().length < 2 || String(body.code || "").length > 40) errors.push(error("code", "Mã nhà cung cấp cần từ 2 đến 40 ký tự."));
  if (String(body.name || "").trim().length < 2 || String(body.name || "").length > 180) errors.push(error("name", "Tên nhà cung cấp cần từ 2 đến 180 ký tự."));
  for (const [field, max] of [["contactName",150],["phone",30],["email",180],["address",500],["notes",1000]]) if (body[field] && String(body[field]).length > max) errors.push(error(field, `Trường này tối đa ${max} ký tự.`));
  return createValidationResult(errors);
}
export function validateSupplierStatus({ body = {} }) { return createValidationResult(["active", "inactive"].includes(String(body.status || "")) ? [] : [error("status", "Trạng thái không hợp lệ.")]); }
export function validateCatalogPayload({ body = {} }) {
  const errors = [];
  if (!positiveId(body.productId)) errors.push(error("productId", "Sản phẩm không hợp lệ."));
  if (body.variantId != null && body.variantId !== "" && !positiveId(body.variantId)) errors.push(error("variantId", "Biến thể không hợp lệ."));
  if (!Number.isFinite(Number(body.unitCost)) || Number(body.unitCost) < 0) errors.push(error("unitCost", "Giá nhập không hợp lệ."));
  return createValidationResult(errors);
}
export function validateReceiptPayload({ body = {} }) {
  const errors = [];
  if (!positiveId(body.supplierId)) errors.push(error("supplierId", "Nhà cung cấp không hợp lệ."));
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 200) errors.push(error("items", "Phiếu nhập cần từ 1 đến 200 dòng."));
  if (!/^[\w-]{16,80}$/.test(String(body.idempotencyKey || ""))) errors.push(error("idempotencyKey", "Mã yêu cầu phiếu nhập không hợp lệ."));
  return createValidationResult(errors);
}
export function validatePaymentPayload({ body = {} }) {
  const errors = [];
  if (!Number.isFinite(Number(body.amount)) || Number(body.amount) <= 0) errors.push(error("amount", "Số tiền thanh toán phải lớn hơn 0."));
  if (!/^[\w-]{16,80}$/.test(String(body.idempotencyKey || ""))) errors.push(error("idempotencyKey", "Mã yêu cầu thanh toán không hợp lệ."));
  return createValidationResult(errors);
}
function positiveId(value) { return Number.isSafeInteger(Number(value)) && Number(value) > 0; }
function error(field, message, location = "body") { return createValidationError(field, message, location, "INVALID_SUPPLIER_REQUEST"); }
