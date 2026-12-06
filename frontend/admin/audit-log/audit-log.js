import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { notifyError } from "../../assets/js/notify.js";

const state = { rows: [], pagination: null, query: { page: 1, limit: 20, search: "", module: "all", action: "all", severity: "all", outcome: "all", actorId: "", dateFrom: "", dateTo: "" }, timer: null, root: null };
const MODULES = [["all", "Tất cả phân hệ"], ["auth", "Đăng nhập"], ["product", "Sản phẩm"], ["inventory", "Kho hàng"], ["order", "Đơn hàng"], ["shipping", "Vận chuyển"], ["payment", "Thanh toán"], ["returns", "Đổi trả"], ["promotion", "Khuyến mãi"], ["user", "Tài khoản & quyền"], ["settings", "Cấu hình"], ["supplier", "Nhà cung cấp"], ["system", "Hệ thống"]];
const ACTIONS = ["login.success", "login.failure", "logout", "product.create", "product.update", "product.delete", "inventory.adjust", "order.status_change", "order.cancel", "shipping.assign", "shipping.status_change", "payment.cod_collection", "payment.cod_reconcile", "payment.status_change", "refund.complete", "promotion.change", "user.permission_change", "settings.change"];
const LABEL = Object.freeze({ success: "Thành công", failure: "Thất bại", info: "Thông tin", warning: "Cảnh báo", critical: "Nghiêm trọng" });

export async function createAuditLogPage() { return loadTemplate(new URL("./index.html?v=20261206-audit-ux-v3", import.meta.url)); }
export function initAuditLogPage(root = document) {
  state.root = root; state.query = { page: 1, limit: 20, search: "", module: "all", action: "all", severity: "all", outcome: "all", actorId: "", dateFrom: "", dateTo: "" };
  fillFilters(root); bindEvents(root); renderRows(root); void loadAudit(root); void loadSummary(root);
  return () => { clearTimeout(state.timer); state.root = null; };
}
function fillFilters(root) {
  const options = {
    module: MODULES,
    action: [["all", "Tất cả hành động"], ...ACTIONS.map((action) => [action, actionLabel(action)])],
    severity: [["all", "Tất cả mức độ"], ["info", "Thông tin"], ["success", "Thành công"], ["warning", "Cảnh báo"], ["critical", "Nghiêm trọng"]],
    outcome: [["all", "Tất cả kết quả"], ["success", "Thành công"], ["failure", "Thất bại"]]
  };
  for (const select of root.querySelectorAll("select[data-audit-filter]")) select.innerHTML = (options[select.dataset.auditFilter] || []).map(([value, label]) => `<option value="${escape(value)}">${escape(label)}</option>`).join("");
}
function bindEvents(root) {
  root.querySelector("[data-audit-search]")?.addEventListener("input", (event) => { state.query.search = event.currentTarget.value.trim(); scheduleLoad(root); });
  root.querySelectorAll("[data-audit-filter]").forEach((input) => input.addEventListener("change", () => { state.query[input.dataset.auditFilter] = input.value; state.query.page = 1; void loadAudit(root); void loadSummary(root); }));
  root.querySelector("[data-audit-export]")?.addEventListener("click", () => void exportAudit());
  root.querySelector("[data-audit-reset]")?.addEventListener("click", () => resetFilters(root));
  root.querySelector("[data-audit-pagination]")?.addEventListener("click", (event) => { const button = event.target.closest("[data-page]"); if (!button || button.disabled) return; state.query.page = Number(button.dataset.page); void loadAudit(root); });
  root.addEventListener("click", (event) => { if (event.target.closest("[data-audit-retry]")) void loadAudit(root); });
}
function resetFilters(root) {
  clearTimeout(state.timer);
  state.query = { ...state.query, page: 1, search: "", module: "all", action: "all", severity: "all", outcome: "all", actorId: "", dateFrom: "", dateTo: "" };
  const search = root.querySelector("[data-audit-search]"); if (search) search.value = "";
  root.querySelectorAll("[data-audit-filter]").forEach((input) => { input.value = input.tagName === "SELECT" ? "all" : ""; });
  void loadAudit(root); void loadSummary(root);
}
function scheduleLoad(root) { clearTimeout(state.timer); state.query.page = 1; state.timer = setTimeout(() => { void loadAudit(root); void loadSummary(root); }, 250); }
async function loadSummary(root) {
  try { const result = await apiClient.get("/admin/audit-logs/summary", { ...silent(), params: { dateFrom: state.query.dateFrom, dateTo: state.query.dateTo } }); if (!root.isConnected) return; renderStats(root, result.data || {}); }
  catch (error) { if (root.isConnected) notifyError(error.message || "Không thể tải tổng quan nhật ký."); }
}
async function loadAudit(root) {
  const timeline = root.querySelector("[data-audit-timeline]"); if (!state.rows.length) timeline.innerHTML = '<div class="audit-log-loading">Đang tải nhật ký hoạt động…</div>';
  try {
    const result = await apiClient.get("/admin/audit-logs", { ...silent(), params: state.query }); if (!root.isConnected) return;
    state.rows = result.data?.items || []; state.pagination = result.data?.pagination || result.meta?.pagination || null;
    renderRows(root); renderPagination(root);
  } catch (error) {
    if (!root.isConnected) return;
    timeline.innerHTML = `<div class="audit-log-empty is-visible"><i class="fa-solid fa-triangle-exclamation"></i><strong>${escape(error.message || "Không thể tải nhật ký.")}</strong><button type="button" data-audit-retry>Thử lại</button></div>`;
  }
}
function renderStats(root, stats) {
  const values = { total: [stats.total, "Tổng sự kiện", "fa-list-check"], security: [stats.security, "Bảo mật", "fa-shield-halved"], commerce: [stats.commerce, "Nghiệp vụ", "fa-receipt"], danger: [stats.alerts, "Cảnh báo", "fa-triangle-exclamation"] };
  for (const [key, [value, label, icon]] of Object.entries(values)) { const card = root.querySelector(`[data-audit-stat="${key}"]`); if (card) card.innerHTML = `<span><i class="fa-solid ${icon}" aria-hidden="true"></i></span><div><strong>${number(value)}</strong><small>${label}</small></div>`; }
}
function renderRows(root) {
  const timeline = root.querySelector("[data-audit-timeline]"); const empty = root.querySelector("[data-audit-empty]");
  const summary = root.querySelector("[data-audit-summary]"); summary.textContent = `${number(state.pagination?.totalItems || 0)} sự kiện phù hợp · dữ liệu thật từ nhật ký hệ thống.`;
  empty.classList.toggle("is-visible", state.rows.length === 0); timeline.innerHTML = state.rows.map(createTimelineItem).join("");
  if (!state.rows.length) timeline.innerHTML = "";
}
function renderPagination(root) {
  const host = root.querySelector("[data-audit-pagination]"); const meta = state.pagination; if (!meta) { host.innerHTML = ""; return; }
  const page = Number(meta.page || 1), pages = Number(meta.totalPages || 0);
  host.innerHTML = pages > 1 ? `<button type="button" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>Trước</button><span>${page} / ${pages}</span><button type="button" data-page="${page + 1}" ${page >= pages ? "disabled" : ""}>Sau</button>` : "";
}
function createTimelineItem(log) {
  const severityCode = LABEL[log.severity] ? log.severity : "info";
  const tone = log.outcome === "failure" ? "critical" : severityCode;
  const severity = LABEL[severityCode];
  const outcome = LABEL[log.outcome] || escape(log.outcome || "Thông tin");
  return `<article class="audit-timeline-item audit-${escape(tone)}"><div class="audit-timeline-marker"><i class="fa-solid ${iconFor(log.module)}" aria-hidden="true"></i></div><div class="audit-timeline-card"><header><div class="audit-event-title"><span class="audit-event-classification is-${escape(tone)}"><i class="fa-solid ${iconFor(log.module)}" aria-hidden="true"></i>${escape(moduleLabel(log.module))}</span><strong>${escape(actionLabel(log.action))}</strong><span>${escape(log.entityLabel || log.entityId || log.entityType || "Hệ thống")}</span></div><time datetime="${escape(log.createdAt)}"><i class="fa-regular fa-clock" aria-hidden="true"></i>${formatDate(log.createdAt)}</time></header><p>${escape(log.summary || actionLabel(log.action))}</p>${Object.keys(log.changes || {}).length ? `<small class="audit-change-keys"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> Trường đã thay đổi: ${escape(Object.keys(log.changes).join(", "))}</small>` : ""}<footer><span><i class="fa-regular fa-user"></i>${escape(log.actorName || "Hệ thống")}${log.actorId ? ` · #${log.actorId}` : ""}</span><span><i class="fa-solid fa-user-shield"></i>${escape(log.actorRole || "SYSTEM")}</span>${log.ipAddress ? `<span><i class="fa-solid fa-network-wired"></i>${escape(log.ipAddress)}</span>` : ""}<span class="audit-severity is-${escape(severityCode)}"><i class="fa-solid fa-signal" aria-hidden="true"></i>${escape(severity)}</span><span class="audit-outcome is-${escape(log.outcome)}">${escape(outcome)}</span></footer></div></article>`;
}
async function exportAudit() {
  try { const result = await apiClient.download("/admin/audit-logs/export", { ...silent(), params: state.query }); const url = URL.createObjectURL(result.blob); const link = document.createElement("a"); link.href = url; link.download = result.fileName || "system-audit-log.csv"; link.click(); URL.revokeObjectURL(url); }
  catch (error) { notifyError(error.message || "Không thể xuất nhật ký."); }
}
function moduleLabel(module) { return MODULES.find(([key]) => key === module)?.[1] || module; }
function actionLabel(action) { return ({ "login.success": "Đăng nhập thành công", "login.failure": "Đăng nhập thất bại", logout: "Đăng xuất", "product.create": "Thêm sản phẩm", "product.update": "Cập nhật sản phẩm", "product.delete": "Ngừng sản phẩm", "inventory.adjust": "Điều chỉnh tồn kho", "order.status_change": "Cập nhật đơn hàng", "order.cancel": "Hủy đơn hàng", "shipping.assign": "Phân công giao hàng", "shipping.status_change": "Cập nhật vận chuyển", "payment.cod_collection": "Shipper ghi nhận thu COD", "payment.cod_reconcile": "Đối soát COD", "payment.status_change": "Cập nhật thanh toán", "refund.complete": "Xác nhận hoàn tiền", "promotion.change": "Thay đổi khuyến mãi", "user.permission_change": "Thay đổi quyền", "settings.change": "Thay đổi cấu hình" })[action] || String(action || "Hoạt động").replaceAll(".", " · "); }
function iconFor(module) { return ({ auth: "fa-shield-halved", product: "fa-shirt", inventory: "fa-warehouse", order: "fa-box", shipping: "fa-truck-fast", payment: "fa-credit-card", returns: "fa-arrow-rotate-left", user: "fa-users", system: "fa-gear" })[module] || "fa-clock-rotate-left"; }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(date); }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character])); }
function silent() { return { showLoading: false, showErrorToast: false }; }
