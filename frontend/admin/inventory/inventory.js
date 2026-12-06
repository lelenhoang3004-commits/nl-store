import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { hasPermission } from "../permissions/access-control.js";
import { PERMISSIONS } from "../permissions/permissions.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const INITIAL = Object.freeze({ page: 1, limit: 20, search: "", status: "all" });
const state = { tab: "items", query: { ...INITIAL }, dashboard: null, items: [], movements: [], itemPagination: null, movementPagination: null, movementQuery: { ...INITIAL }, busy: false };
const canManage = () => hasPermission(PERMISSIONS.INVENTORY_MANAGE);

export async function createInventoryPage() { return loadTemplate(new URL("./index.html", import.meta.url)); }

export function initInventoryPage(root) {
  state.query = { ...INITIAL }; state.movementQuery = { ...INITIAL }; state.tab = "items";
  bindInventoryEvents(root);
  renderInventoryRows(root);
  void loadDashboard(root);
  void loadItems(root);
  return () => closeMovementModal(root);
}

function bindInventoryEvents(root) {
  root.querySelector("[data-inventory-filters]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = state.tab === "items" ? state.query : state.movementQuery;
    Object.assign(query, { page: 1, search: String(form.get("search") || "").trim(), status: state.tab === "items" ? String(form.get("status") || "all") : undefined });
    if (state.tab === "items") void loadItems(root); else void loadMovements(root);
  });
  root.querySelectorAll("[data-inventory-tab]").forEach((tab) => tab.addEventListener("click", () => setTab(root, tab.dataset.inventoryTab)));
  root.querySelector("[data-inventory-new]")?.addEventListener("click", () => canManage() ? openMovementModal(root) : notifyError("Bạn chưa có quyền cập nhật kho."));
  root.querySelector("[data-inventory-export]")?.addEventListener("click", () => void exportCurrentReport());
  root.querySelector("[data-chart-days]")?.addEventListener("change", () => void loadDashboard(root));
  root.querySelector("[data-inventory-items]")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-inventory-move]");
    if (!button) return;
    const item = state.items.find((entry) => itemKey(entry) === button.dataset.inventoryMove);
    if (item && canManage()) openMovementModal(root, item);
  });
  root.querySelector("[data-inventory-pagination]")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-page]"); if (!button || button.disabled) return;
    const query = state.tab === "items" ? state.query : state.movementQuery;
    query.page = Number(button.dataset.page);
    if (state.tab === "items") void loadItems(root); else void loadMovements(root);
  });
  root.addEventListener("click", (event) => { if (event.target.closest("[data-retry-inventory]")) void loadItems(root); });
}

async function loadDashboard(root) {
  try {
    const days = Number(root.querySelector("[data-chart-days]")?.value || 14);
    const result = await apiClient.get("/admin/inventory/dashboard", { params: { days }, showLoading: false, showErrorToast: false });
    if (!root.isConnected) return;
    state.dashboard = result.data || {};
    renderDashboard(root);
  } catch (error) { if (root.isConnected) renderDashboardError(root, error); }
}

async function loadItems(root) {
  if (state.busy) return; state.busy = true;
  try {
    const result = await apiClient.get("/admin/inventory/items", { params: state.query, showLoading: false, showErrorToast: false });
    if (!root.isConnected) return;
    state.items = result.data?.items || [];
    state.itemPagination = result.data?.pagination || result.meta?.pagination || null;
    renderInventoryRows(root);
    if (state.tab === "items") renderPagination(root);
  } catch (error) { if (root.isConnected) root.querySelector("[data-inventory-items]").innerHTML = `<tr><td colspan="7" class="inventory-empty is-error">${escapeHtml(error.message || "Không thể tải tồn kho.")} <button type="button" data-retry-inventory>Thử lại</button></td></tr>`; }
  finally { state.busy = false; }
}

async function loadMovements(root) {
  root.querySelector("[data-inventory-movements]").innerHTML = '<tr><td colspan="7" class="inventory-empty">Đang tải lịch sử…</td></tr>';
  try {
    const result = await apiClient.get("/admin/inventory/movements", { params: state.movementQuery, showLoading: false, showErrorToast: false });
    if (!root.isConnected) return;
    state.movements = result.data?.items || [];
    state.movementPagination = result.data?.pagination || result.meta?.pagination || null;
    renderMovements(root); renderPagination(root);
  } catch (error) { if (root.isConnected) root.querySelector("[data-inventory-movements]").innerHTML = `<tr><td colspan="7" class="inventory-empty is-error">${escapeHtml(error.message || "Không thể tải lịch sử kho.")}</td></tr>`; }
}

function renderDashboard(root) {
  const summary = state.dashboard?.summary || {};
  for (const [key, value] of Object.entries({ totalProducts: summary.totalProducts, totalStock: summary.totalStock, lowStock: summary.lowStock, outOfStock: summary.outOfStock })) root.querySelector(`[data-stat="${key}"]`).textContent = formatNumber(value || 0);
  const chart = root.querySelector("[data-inventory-chart]");
  const rows = state.dashboard?.chart || [];
  const max = Math.max(1, ...rows.flatMap((row) => [Number(row.inbound || 0), Number(row.outbound || 0)]));
  chart.innerHTML = rows.map((row) => `<div class="inventory-chart-day" title="${escapeHtml(row.date)} · Nhập ${formatNumber(row.inbound)} · Xuất ${formatNumber(row.outbound)}"><div class="inventory-chart-bars"><i class="is-in" style="height:${Math.max(3, Number(row.inbound || 0) / max * 100)}%"></i><i class="is-out" style="height:${Math.max(3, Number(row.outbound || 0) / max * 100)}%"></i></div><small>${escapeHtml(chartDateLabel(row.date))}</small></div>`).join("") || '<p class="inventory-chart-empty">Chưa có biến động kho trong khoảng thời gian này.</p>';
  const alerts = state.dashboard?.alerts || [];
  root.querySelector("[data-alert-count]").textContent = String(alerts.length);
  root.querySelector("[data-inventory-alerts]").innerHTML = alerts.length ? alerts.map((item) => `<button type="button" data-alert-item="${escapeHtml(itemKey(item))}" class="inventory-alert-row ${item.stock <= 0 ? "is-out" : "is-low"}"><span><i class="fa-solid ${item.stock <= 0 ? "fa-circle-xmark" : "fa-triangle-exclamation"}"></i></span><span><strong>${escapeHtml(item.productName)}</strong><small>${escapeHtml(item.sku)}${item.size || item.color ? ` · ${escapeHtml([item.size, item.color].filter(Boolean).join(" / "))}` : ""}</small></span><b>${item.stock <= 0 ? "Hết hàng" : `Còn ${formatNumber(item.stock)}`}</b></button>`).join("") : '<div class="inventory-alert-empty"><i class="fa-solid fa-circle-check"></i><strong>Kho đang ổn định</strong><span>Không có SKU nào sắp hết.</span></div>';
  root.querySelectorAll("[data-alert-item]").forEach((button) => button.addEventListener("click", () => { const entry = alerts.find((item) => itemKey(item) === button.dataset.alertItem); if (entry && canManage()) openMovementModal(root, entry); }));
}

function renderDashboardError(root, error) {
  root.querySelectorAll("[data-inventory-stats] strong").forEach((node) => { node.textContent = "—"; });
  root.querySelector("[data-inventory-alerts]").innerHTML = `<p class="inventory-empty is-error">${escapeHtml(error.message || "Không thể tải thống kê.")}</p>`;
}

function renderInventoryRows(root) {
  const target = root.querySelector("[data-inventory-items]");
  if (!state.items.length) { target.innerHTML = '<tr><td colspan="7" class="inventory-empty">Không tìm thấy SKU phù hợp với bộ lọc.</td></tr>'; return; }
  target.innerHTML = state.items.map((item) => `<tr><td><div class="inventory-product-cell">${item.imageUrl ? `<img src="${escapeHtml(globalThis.normalizeImageUrl?.(item.imageUrl) || item.imageUrl)}" alt="" loading="lazy">` : '<span class="inventory-product-placeholder"><i class="fa-solid fa-shirt"></i></span>'}<span><strong>${escapeHtml(item.productName)}</strong><small>${escapeHtml(item.sku)}</small></span></div></td><td>${item.variantId ? `<span class="inventory-variant-chip">${escapeHtml([item.color, item.size].filter(Boolean).join(" · ") || "SKU biến thể")}</span>` : '<span class="inventory-variant-chip is-base">Sản phẩm đơn</span>'}</td><td>${escapeHtml(item.categoryName || "Chưa phân loại")}</td><td><span class="inventory-stock-value ${item.stockStatus === "out" ? "is-out" : item.stockStatus === "low" ? "is-low" : ""}">${formatNumber(item.stock)}</span></td><td>${formatNumber(item.sold)}</td><td>${formatDate(item.updatedAt)}</td><td>${canManage() ? `<button class="inventory-row-action" type="button" data-inventory-move="${escapeHtml(itemKey(item))}" aria-label="Tạo phiếu cho ${escapeHtml(item.productName)}"><i class="fa-solid fa-arrow-right-arrow-left"></i><span>Cập nhật</span></button>` : ""}</td></tr>`).join("");
}

function renderMovements(root) {
  const target = root.querySelector("[data-inventory-movements]");
  if (!state.movements.length) {
    target.innerHTML = '<tr><td colspan="7" class="inventory-empty"><i class="fa-solid fa-clock-rotate-left"></i><strong>Chưa có lịch sử kho</strong><span>Các biến động sẽ được ghi từ thời điểm hệ thống được bật.</span></td></tr>';
    root.querySelector("[data-history-note]").hidden = false; return;
  }
  root.querySelector("[data-history-note]").hidden = false;
  target.innerHTML = state.movements.map((item) => `<tr><td>${formatDate(item.createdAt, true)}</td><td><strong>${escapeHtml(item.product_name || "Sản phẩm đã xóa")}</strong><small class="inventory-cell-sub">${escapeHtml(item.sku || "—")}${item.color || item.size ? ` · ${escapeHtml([item.color, item.size].filter(Boolean).join(" / "))}` : ""}</small>${item.order_code ? `<a class="inventory-order-link" href="#orders/${escapeHtml(item.order_id)}" data-page="orders/${escapeHtml(item.order_id)}">${escapeHtml(item.order_code)}</a>` : ""}</td><td>${movementLabel(item.movement_type)}</td><td class="${item.quantityDelta >= 0 ? "is-positive" : "is-negative"}">${item.quantityDelta > 0 ? "+" : ""}${formatNumber(item.quantityDelta)}</td><td>${formatNumber(item.stockBefore)} <i class="fa-solid fa-arrow-right"></i> ${formatNumber(item.stockAfter)}</td><td>${escapeHtml(item.reason || "—")}</td><td>${escapeHtml(item.actor_name || "Hệ thống")}</td></tr>`).join("");
}

function renderPagination(root) {
  const pagination = state.tab === "items" ? state.itemPagination : state.movementPagination;
  const host = root.querySelector("[data-inventory-pagination]");
  if (!pagination || pagination.totalPages <= 1) { host.innerHTML = pagination ? `<span>${formatNumber(pagination.totalItems)} kết quả</span>` : ""; return; }
  host.innerHTML = `<span>${formatNumber(pagination.totalItems)} kết quả</span><div><button type="button" data-page="${pagination.page - 1}" ${pagination.page <= 1 ? "disabled" : ""}>Trước</button><strong>${pagination.page} / ${pagination.totalPages}</strong><button type="button" data-page="${pagination.page + 1}" ${pagination.page >= pagination.totalPages ? "disabled" : ""}>Sau</button></div>`;
}

function setTab(root, tab) {
  if (!["items", "movements"].includes(tab)) return;
  state.tab = tab;
  root.querySelectorAll("[data-inventory-tab]").forEach((button) => { const active = button.dataset.inventoryTab === tab; button.classList.toggle("is-active", active); button.setAttribute("aria-selected", String(active)); });
  root.querySelector("[data-inventory-items-panel]").hidden = tab !== "items";
  root.querySelector("[data-inventory-movements-panel]").hidden = tab !== "movements";
  root.querySelector("[data-list-title]").textContent = tab === "items" ? "Tồn kho theo SKU" : "Lịch sử nhập xuất";
  root.querySelector("[data-list-subtitle]").textContent = tab === "items" ? "Tra cứu nhanh, nhập hàng, xuất hàng và kiểm kê." : "Mỗi biến động có số trước/sau, lý do, thời gian và người thực hiện.";
  root.querySelector("[data-inventory-new]").hidden = !canManage() || tab === "movements";
  root.querySelector("[data-inventory-filters] select").hidden = tab !== "items";
  root.querySelector("[data-inventory-filters] select").parentElement.hidden = tab !== "items";
  root.querySelector("[data-inventory-export]").innerHTML = `<i class="fa-regular fa-file-excel"></i> Xuất Excel`;
  if (tab === "items") { state.query.page = 1; void loadItems(root); } else { state.movementQuery.page = 1; void loadMovements(root); }
}

function openMovementModal(root, item) {
  const host = root.querySelector("[data-inventory-modal-host]");
  const isVariant = Boolean(item?.variantId);
  host.innerHTML = `<div class="inventory-modal-backdrop" data-modal-backdrop><section class="inventory-modal" role="dialog" aria-modal="true" aria-labelledby="inventory-modal-title"><header><span class="inventory-modal-icon"><i class="fa-solid fa-boxes-stacked"></i></span><div><p class="inventory-eyebrow">STOCK CONTROL</p><h2 id="inventory-modal-title">Tạo phiếu kho</h2><small>${escapeHtml(item ? `${item.productName} · ${item.sku}${item.color || item.size ? ` · ${[item.color, item.size].filter(Boolean).join(" / ")}` : ""}` : "Chọn SKU ở bảng tồn kho để tiếp tục")}</small></div><button type="button" data-modal-close aria-label="Đóng">×</button></header>${item ? `<div class="inventory-modal-balance"><span>Tồn hiện tại</span><strong>${formatNumber(item.stock)}</strong></div><form data-movement-form><input type="hidden" name="productId" value="${item.productId}"><input type="hidden" name="variantId" value="${item.variantId || ""}"><div class="inventory-movement-types"><label><input type="radio" name="type" value="inbound" checked><span><i class="fa-solid fa-arrow-down"></i> Nhập hàng</span></label><label><input type="radio" name="type" value="outbound"><span><i class="fa-solid fa-arrow-up"></i> Xuất hàng</span></label><label><input type="radio" name="type" value="stocktake"><span><i class="fa-solid fa-clipboard-check"></i> Kiểm kê</span></label></div><label class="inventory-modal-field"><span data-quantity-label>Số lượng nhập</span><input type="number" name="quantity" min="1" step="1" required inputmode="numeric" placeholder="Nhập số lượng"></label><label class="inventory-modal-field"><span>Lý do / ghi chú</span><textarea name="reason" rows="3" minlength="3" maxlength="500" required placeholder="Ví dụ: Nhập hàng từ nhà cung cấp"></textarea></label><p class="inventory-modal-error" data-modal-error></p><footer><button type="button" class="inventory-secondary" data-modal-close>Hủy</button><button class="inventory-primary" type="submit">Lưu phiếu</button></footer></form>` : '<div class="inventory-empty">Hãy chọn một SKU trong bảng tồn kho để nhập, xuất hoặc kiểm kê.</div>'}</section></div>`;
  host.querySelectorAll("[data-modal-close], [data-modal-backdrop]").forEach((node) => node.addEventListener("click", (event) => { if (event.target === node || node.hasAttribute("data-modal-close")) closeMovementModal(root); }));
  const form = host.querySelector("[data-movement-form]");
  form?.querySelectorAll('[name="type"]').forEach((radio) => radio.addEventListener("change", () => {
    const selected = form.querySelector('[name="type"]:checked').value;
    form.querySelector("[data-quantity-label]").textContent = selected === "stocktake" ? "Số lượng thực tế sau kiểm kê" : selected === "outbound" ? "Số lượng xuất" : "Số lượng nhập";
    form.elements.quantity.min = selected === "stocktake" ? "0" : "1";
    form.elements.quantity.placeholder = selected === "stocktake" ? `Tồn hệ thống: ${item.stock}` : "Nhập số lượng";
  }));
  form?.addEventListener("submit", (event) => void submitMovement(root, event));
}

async function submitMovement(root, event) {
  event.preventDefault();
  const form = event.currentTarget; const button = form.querySelector('[type="submit"]');
  const payload = Object.fromEntries(new FormData(form)); payload.productId = Number(payload.productId); payload.variantId = payload.variantId ? Number(payload.variantId) : null; payload.quantity = Number(payload.quantity); payload.requestKey = createRequestKey();
  button.disabled = true; button.textContent = "Đang lưu…";
  try {
    await apiClient.post("/admin/inventory/movements", payload, { showLoading: false, showErrorToast: false });
    closeMovementModal(root); notifySuccess("Đã cập nhật tồn kho và ghi lịch sử giao dịch.");
    await Promise.all([loadDashboard(root), loadItems(root)]);
    if (state.tab === "movements") void loadMovements(root);
  } catch (error) { form.querySelector("[data-modal-error]").textContent = error.message || "Không thể lưu phiếu kho."; button.disabled = false; button.textContent = "Lưu phiếu"; }
}

async function exportCurrentReport() {
  const isItems = state.tab === "items";
  const query = isItems ? state.query : state.movementQuery;
  try {
    const result = await apiClient.download(`/admin/inventory/${isItems ? "items" : "movements"}/export`, { params: query, showLoading: false, showErrorToast: false });
    const url = URL.createObjectURL(result.blob); const link = document.createElement("a"); link.href = url; link.download = result.fileName || (isItems ? "inventory-items.csv" : "inventory-movements.csv"); link.click(); URL.revokeObjectURL(url);
  } catch (error) { notifyError(error.message || "Không thể xuất báo cáo kho."); }
}

function closeMovementModal(root) { const host = root?.querySelector("[data-inventory-modal-host]"); if (host) host.innerHTML = ""; }
function itemKey(item) { return `${item.productId}:${item.variantId || 0}`; }
function movementLabel(type) { const labels = { inbound: "Nhập kho", outbound: "Xuất kho", stocktake: "Kiểm kê", sale: "Đơn hàng", cancellation: "Hủy đơn", opening: "Tồn đầu kỳ", return: "Nhận hàng hoàn", exchange: "Hàng đổi" }; return `<span class="inventory-movement-badge is-${escapeHtml(type)}">${labels[type] || escapeHtml(type)}</span>`; }
function formatNumber(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function chartDateLabel(value) { const match = String(value || "").match(/^\d{4}-(\d{2})-(\d{2})/); if (match) return `${match[1]}-${match[2]}`; const date = new Date(value); return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("vi-VN", { month: "2-digit", day: "2-digit" }).format(date); }
function formatDate(value, time = false) { const date = new Date(value); if (Number.isNaN(date.getTime())) return "—"; return new Intl.DateTimeFormat("vi-VN", time ? { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "short", year: "numeric" }).format(date); }
function createRequestKey() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 15)}`; }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
