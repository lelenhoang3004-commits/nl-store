import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const state = { root: null, rows: [], page: 1, limit: 12, totalItems: 0, search: "", status: "all", editingId: null, timer: null, requestId: 0 };
export async function createBrandsPage() { return loadTemplate(new URL("./index.html?v=20261206-brand-management-v1", import.meta.url)); }
export function initBrandsPage(root = document) {
  state.root = root; state.page = 1; state.search = ""; state.status = "all"; state.editingId = null;
  bind(root); void load(root); return () => { clearTimeout(state.timer); state.requestId += 1; state.root = null; };
}
function bind(root) {
  root.querySelector("[data-brand-create]")?.addEventListener("click", () => openForm(root));
  root.querySelectorAll("[data-brand-close]").forEach((button) => button.addEventListener("click", () => closeForm(root)));
  root.querySelector("[data-brand-search]")?.addEventListener("input", (event) => { state.search = event.currentTarget.value.trim(); state.page = 1; clearTimeout(state.timer); state.timer = setTimeout(() => void load(root), 250); });
  root.querySelector("[data-brand-status]")?.addEventListener("change", (event) => { state.status = event.currentTarget.value; state.page = 1; void load(root); });
  root.querySelector("[data-brand-form]")?.addEventListener("submit", (event) => { event.preventDefault(); void save(root); });
  root.querySelector("[data-brand-grid]")?.addEventListener("click", (event) => {
    const edit = event.target.closest("[data-brand-edit]"); const toggle = event.target.closest("[data-brand-toggle]");
    if (edit) { const brand = state.rows.find((item) => item.id === Number(edit.dataset.brandEdit)); if (brand) openForm(root, brand); }
    if (toggle) void toggleStatus(root, Number(toggle.dataset.brandToggle));
  });
  root.querySelector("[data-brand-pagination]")?.addEventListener("click", (event) => { const button = event.target.closest("[data-page]"); if (!button || button.disabled) return; state.page = Number(button.dataset.page); void load(root); });
}
async function load(root) {
  const id = ++state.requestId; const grid = root.querySelector("[data-brand-grid]");
  if (!state.rows.length) grid.innerHTML = '<div class="brands-loading"><i class="fa-solid fa-circle-notch fa-spin"></i> Đang tải thương hiệu…</div>';
  try {
    const result = await apiClient.get("/admin/brands", { params: { page: state.page, limit: state.limit, search: state.search, status: state.status }, showLoading: false, showErrorToast: false });
    if (!root.isConnected || id !== state.requestId) return;
    state.rows = result.data?.items || []; state.totalItems = Number(result.data?.pagination?.totalItems || 0);
    render(root); renderPagination(root);
  } catch (error) { if (id === state.requestId) { grid.innerHTML = `<div class="brands-empty"><strong>Không thể tải thương hiệu</strong><span>${escape(error.message || "Vui lòng thử lại.")}</span><button type="button" data-brand-retry>Thử lại</button></div>`; grid.querySelector("[data-brand-retry]")?.addEventListener("click", () => void load(root)); } }
}
function render(root) {
  const active = state.rows.filter((row) => row.status === "active").length;
  const products = state.rows.reduce((sum, row) => sum + Number(row.productCount || 0), 0);
  const revenue = state.rows.reduce((sum, row) => sum + Number(row.revenue || 0), 0);
  root.querySelector("[data-brand-stats]").innerHTML = `<article><span class="brands-stat-icon is-blue"><i class="fa-solid fa-copyright"></i></span><div><small>Tổng thương hiệu</small><strong>${number(state.totalItems)}</strong></div></article><article><span class="brands-stat-icon is-green"><i class="fa-solid fa-eye"></i></span><div><small>Đang hiển thị</small><strong>${number(active)}<em>trong trang hiện tại</em></strong></div></article><article><span class="brands-stat-icon is-violet"><i class="fa-solid fa-boxes-stacked"></i></span><div><small>Sản phẩm đã liên kết</small><strong>${number(products)}<em>trong trang hiện tại</em></strong></div></article><article><span class="brands-stat-icon is-orange"><i class="fa-solid fa-chart-line"></i></span><div><small>Doanh thu ghi nhận</small><strong>${currency(revenue)}<em>đơn đã hoàn tất và thanh toán</em></strong></div></article>`;
  const grid = root.querySelector("[data-brand-grid]");
  if (!state.rows.length) { grid.innerHTML = '<div class="brands-empty"><i class="fa-regular fa-building"></i><strong>Chưa có thương hiệu phù hợp</strong><span>Thêm thương hiệu mới hoặc đổi bộ lọc để xem dữ liệu.</span></div>'; return; }
  grid.innerHTML = state.rows.map((brand) => `<article class="brand-admin-card ${brand.status === "inactive" ? "is-inactive" : ""}"><div class="brand-admin-card-top"><div class="brand-admin-logo">${brand.logoUrl ? `<img src="${escape(brand.logoUrl)}" alt="Logo ${escape(brand.name)}" loading="lazy" referrerpolicy="no-referrer">` : `<span>${escape(initials(brand.name))}</span>`}</div><span class="brand-admin-state is-${brand.status}"><i></i>${brand.status === "active" ? "Đang hiển thị" : "Đã ẩn"}</span></div><div class="brand-admin-identity"><h2>${escape(brand.name)}</h2><span>/${escape(brand.slug)}</span></div><p class="brand-admin-description">${escape(brand.description || "Chưa có mô tả thương hiệu.")}</p><div class="brand-admin-meta"><span><i class="fa-solid fa-location-dot"></i>${escape(brand.origin || "Chưa cập nhật xuất xứ")}</span><span><i class="fa-solid fa-box"></i>${number(brand.productCount)} sản phẩm</span></div><div class="brand-admin-performance"><div><span>Đã bán</span><strong>${number(brand.unitsSold)}</strong></div><div><span>Doanh thu</span><strong>${currency(brand.revenue)}</strong></div></div><footer><button type="button" class="brands-secondary" data-brand-edit="${brand.id}"><i class="fa-solid fa-pen"></i> Chỉnh sửa</button><button type="button" class="brand-toggle" data-brand-toggle="${brand.id}" data-next-status="${brand.status === "active" ? "inactive" : "active"}">${brand.status === "active" ? "Ẩn thương hiệu" : "Hiển thị"}</button></footer></article>`).join("");
}
function openForm(root, brand = null) {
  state.editingId = brand?.id ?? null; const card = root.querySelector("[data-brand-form-card]"); const form = root.querySelector("[data-brand-form]");
  root.querySelector("[data-brand-form-title]").textContent = brand ? "Cập nhật thương hiệu" : "Thêm thương hiệu";
  root.querySelector("[data-brand-form-error]").hidden = true; form.reset();
  if (brand) for (const key of ["name", "slug", "logoUrl", "origin", "website", "description", "sortOrder"]) form.elements[key].value = brand[key] ?? "";
  form.elements.isFeatured.checked = Boolean(brand?.isFeatured); card.hidden = false; card.scrollIntoView({ behavior: "smooth", block: "nearest" }); form.elements.name.focus({ preventScroll: true });
}
function closeForm(root) { root.querySelector("[data-brand-form-card]").hidden = true; state.editingId = null; }
async function save(root) {
  const isEdit = Boolean(state.editingId);
  const form = root.querySelector("[data-brand-form]"); const data = Object.fromEntries(new FormData(form)); data.isFeatured = form.elements.isFeatured.checked; data.sortOrder = Number(data.sortOrder || 0);
  const button = root.querySelector("[data-brand-save]"); button.disabled = true;
  try {
    if (state.editingId) await apiClient.patch(`/admin/brands/${state.editingId}`, data, { showLoading: false }); else await apiClient.post("/admin/brands", data, { showLoading: false });
    closeForm(root); notifySuccess(isEdit ? "Đã cập nhật thương hiệu." : "Đã thêm thương hiệu."); state.page = 1; await load(root);
  } catch (error) { const target = root.querySelector("[data-brand-form-error]"); target.textContent = error.message || "Không thể lưu thương hiệu."; target.hidden = false; }
  finally { button.disabled = false; }
}
async function toggleStatus(root, id) { const button = root.querySelector(`[data-brand-toggle="${id}"]`); const status = button?.dataset.nextStatus; if (!status) return; button.disabled = true; try { await apiClient.patch(`/admin/brands/${id}/status`, { status }, { showLoading: false }); notifySuccess(status === "active" ? "Đã hiển thị thương hiệu." : "Đã ngừng hiển thị thương hiệu."); await load(root); } catch (error) { notifyError(error.message || "Không thể cập nhật trạng thái."); button.disabled = false; } }
function renderPagination(root) { const totalPages = Math.ceil(state.totalItems / state.limit); const target = root.querySelector("[data-brand-pagination]"); target.innerHTML = totalPages > 1 ? `<button type="button" data-page="${state.page - 1}" ${state.page <= 1 ? "disabled" : ""}>Trước</button><span>Trang ${state.page} / ${totalPages}</span><button type="button" data-page="${state.page + 1}" ${state.page >= totalPages ? "disabled" : ""}>Tiếp</button>` : `<span>${number(state.totalItems)} thương hiệu</span>`; }
function initials(name) { return String(name || "NL").split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase(); }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function currency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char])); }
