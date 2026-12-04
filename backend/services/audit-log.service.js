import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { AppError } from "../utils/app-error.util.js";
import { createPaginationMeta, parsePagination } from "../utils/query-options.util.js";

const MODULES = new Set(["auth", "product", "inventory", "order", "shipping", "payment", "returns", "promotion", "user", "settings", "supplier", "system"]);
const OUTCOMES = new Set(["success", "failure"]);
const SEVERITIES = new Set(["info", "success", "warning", "critical"]);
const ACTIONS = new Set(["login.success", "login.failure", "logout", "product.create", "product.update", "product.delete", "inventory.adjust", "order.status_change", "order.cancel", "shipping.assign", "shipping.status_change", "payment.cod_reconcile", "payment.status_change", "refund.complete", "promotion.change", "user.permission_change", "settings.change"]);

export class AuditLogService {
  constructor(repository = auditLogRepository) { this.repository = repository; }
  getSummary(query = {}) {
    const { dateFrom, dateTo } = normalizeDateFilters(query);
    return this.repository.getSummary({ dateFrom, dateTo });
  }
  async list(query = {}) {
    const pagination = parsePagination(query);
    const options = normalizeQuery(query);
    const result = await this.repository.list({ ...pagination, ...options });
    return { items: result.items, pagination: createPaginationMeta(pagination, result.totalItems) };
  }
  async export(query = {}) {
    const result = await this.repository.list({ ...normalizeQuery(query), exportAll: true });
    return { headers: ["Thời gian", "Tài khoản", "Vai trò", "Phân hệ", "Hành động", "Đối tượng", "Kết quả", "Mức độ", "Chi tiết", "IP"], rows: result.items.map((row) => [row.createdAt, row.actorName, row.actorRole, row.module, row.action, `${row.entityType || ""} ${row.entityLabel || row.entityId || ""}`.trim(), row.outcome, row.severity, row.summary, row.ipAddress]) };
  }
}

function normalizeQuery(query) {
  const module = String(query.module || "all").toLowerCase(); const outcome = String(query.outcome || "all").toLowerCase(); const severity = String(query.severity || "all").toLowerCase();
  const action = String(query.action || "all").trim().toLowerCase();
  const actorId = query.actorId ? Number(query.actorId) : null;
  if (module !== "all" && !MODULES.has(module)) throw invalid("Phân hệ audit log không hợp lệ.");
  if (outcome !== "all" && !OUTCOMES.has(outcome)) throw invalid("Kết quả audit log không hợp lệ.");
  if (severity !== "all" && !SEVERITIES.has(severity)) throw invalid("Mức độ audit log không hợp lệ.");
  if (action !== "all" && !ACTIONS.has(action)) throw invalid("Hành động audit log không hợp lệ.");
  if (actorId != null && (!Number.isSafeInteger(actorId) || actorId < 1)) throw invalid("Tài khoản lọc không hợp lệ.");
  const { dateFrom, dateTo } = normalizeDateFilters(query);
  return { search: String(query.search || "").trim().slice(0, 150), module, action, outcome, severity, actorId, dateFrom, dateTo };
}
function normalizeDateFilters(query) {
  const dateFrom = date(query.dateFrom); const dateTo = date(query.dateTo);
  if (query.dateFrom && !dateFrom || query.dateTo && !dateTo) throw invalid("Ngày cần theo định dạng YYYY-MM-DD.");
  if (dateFrom && dateTo && dateFrom > dateTo) throw invalid("Ngày bắt đầu phải trước ngày kết thúc.");
  return { dateFrom, dateTo };
}
function date(value) {
  const text = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text ? text : null;
}
function invalid(message) { return new AppError(message, 422, "INVALID_AUDIT_LOG_FILTER"); }
