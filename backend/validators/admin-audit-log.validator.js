import { createValidationError, createValidationResult } from "./base.validator.js";
export function validateAuditQuery({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 150) errors.push(error("search", "Từ khóa tối đa 150 ký tự."));
  for (const field of ["dateFrom", "dateTo"]) if (query[field] && !/^\d{4}-\d{2}-\d{2}$/.test(String(query[field]))) errors.push(error(field, "Ngày cần theo định dạng YYYY-MM-DD."));
  if (query.actorId && (!Number.isSafeInteger(Number(query.actorId)) || Number(query.actorId) < 1)) errors.push(error("actorId", "Tài khoản lọc không hợp lệ."));
  return createValidationResult(errors);
}
function error(field, message) { return createValidationError(field, message, "query", "INVALID_AUDIT_LOG_FILTER"); }
