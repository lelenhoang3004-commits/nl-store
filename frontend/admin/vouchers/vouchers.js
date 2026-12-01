import { notifyError, notifySuccess } from "../../assets/js/notify.js";
import { loadTemplate } from "../router/template-cache.js";
import { voucherService } from "../services/voucher.service.js";
import { formatVoucherStatus } from "../utils/payment-formatters.js";

const DEFAULT_QUERY = Object.freeze({ page: 1, limit: 10, sortBy: "createdAt", sortOrder: "desc" });
let state = { vouchers: [], pagination: null, query: { ...DEFAULT_QUERY }, busy: false, error: null };
let filterTimer = null;

export async function createVouchersPage() {
  return loadTemplate(new URL("./index.html", import.meta.url));
}

export async function initVouchersPage(root = document) {
  bindEvents(root);
  await reload(root);
  return () => window.clearTimeout(filterTimer);
}

function bindEvents(root) {
  root.querySelector("[data-voucher-filters]")?.addEventListener("input", () => scheduleFilter(root));
  root.querySelector("[data-voucher-filters]")?.addEventListener("change", () => applyFilters(root));
  root.addEventListener("click", async (event) => {
    if (event.target.closest("[data-voucher-refresh]")) { await reload(root); return; }
    if (event.target.closest("[data-voucher-create]")) { openVoucherModal(root); return; }
    const pageButton = event.target.closest("[data-vouchers-page]");
    if (pageButton) { state.query = { ...state.query, page: Number(pageButton.dataset.vouchersPage) || 1 }; await reload(root); return; }
    const action = event.target.closest("[data-voucher-action]");
    if (!action) return;
    const voucher = state.vouchers.find((item) => String(item.id) === String(action.dataset.voucherId));
    if (!voucher) return;
    if (action.dataset.voucherAction === "edit") await openVoucherModal(root, voucher);
    if (action.dataset.voucherAction === "toggle") await toggleVoucher(root, voucher);
    if (action.dataset.voucherAction === "delete") await deleteVoucher(root, voucher);
  });
}

function scheduleFilter(root) { window.clearTimeout(filterTimer); filterTimer = window.setTimeout(() => applyFilters(root), 250); }
async function applyFilters(root) {
  const data = new FormData(root.querySelector("[data-voucher-filters]"));
  state.query = { ...state.query, search: String(data.get("search") || "").trim(), status: String(data.get("status") || ""), page: 1 };
  await reload(root);
}

async function reload(root) {
  state.busy = true; renderTable(root);
  try {
    const response = await voucherService.getAll(state.query, silent());
    state.vouchers = (response.data?.vouchers || []).map(normalizeVoucher);
    state.pagination = response.meta?.pagination || null;
    state.error = null;
  } catch (error) { if (error?.isCanceled || error?.code === "NAVIGATION_ABORT") return; state.vouchers = []; state.error = error; notifyError(message(error)); }
  finally { state.busy = false; renderVoucherSummary(root); renderTable(root); renderPagination(root); }
}

function normalizeVoucher(voucher = {}) {
  const discountType = normalizeDiscountType(voucher.discountType ?? voucher.discount_type);
  return {
    id: voucher.id,
    code: voucher.code || "",
    name: voucher.name || "",
    description: voucher.description || "",
    discountType,
    discountValue: Number(voucher.discountValue ?? voucher.discount_value ?? 0),
    minOrderAmount: Number(voucher.minOrderAmount ?? voucher.min_order_amount ?? 0),
    maxDiscountAmount: voucher.maxDiscountAmount ?? voucher.max_discount_amount ?? null,
    quantity: voucher.quantity ?? voucher.usageLimit ?? voucher.usage_limit ?? null,
    usedQuantity: Number(voucher.usedQuantity ?? voucher.used_quantity ?? voucher.usedCount ?? voucher.used_count ?? 0),
    startsAt: voucher.startsAt ?? voucher.starts_at ?? voucher.startDate ?? voucher.start_date ?? null,
    expiresAt: voucher.expiresAt ?? voucher.expires_at ?? voucher.endDate ?? voucher.end_date ?? null,
    status: voucher.status || "inactive",
    conditions: voucher.conditions ?? null
  };
}

function renderVoucherSummary(root) {
  const summary = state.vouchers.reduce((acc, voucher) => {
    const displayStatus = getDisplayStatus(voucher);
    acc.total += 1;
    acc.usage += Number(voucher.usedQuantity || 0);
    if (displayStatus.key === "active") acc.active += 1;
    if (displayStatus.key === "expired") acc.expired += 1;
    return acc;
  }, { total: 0, active: 0, expired: 0, usage: 0 });

  setVoucherSummaryValue(root, "total", summary.total);
  setVoucherSummaryValue(root, "active", summary.active);
  setVoucherSummaryValue(root, "expired", summary.expired);
  setVoucherSummaryValue(root, "usage", summary.usage);
}

function setVoucherSummaryValue(root, key, value) {
  const target = root.querySelector(`[data-voucher-summary="${key}"]`);
  if (target) target.textContent = formatNumber(value);
}

function renderTable(root) {
  const body = root.querySelector("[data-vouchers-body]");
  if (!body) return;
  if (state.busy) { body.innerHTML = `<tr><td colspan="11" class="admin-voucher-empty">Đang tải mã giảm giá...</td></tr>`; return; }
  if (state.error) { body.innerHTML = `<tr><td colspan="11"><div class="admin-voucher-error"><span>${escapeHtml(message(state.error))}</span><button type="button" data-voucher-refresh>Thử lại</button></div></td></tr>`; return; }
  body.innerHTML = state.vouchers.length ? state.vouchers.map(renderRow).join("") : `<tr><td colspan="11" class="admin-voucher-empty">Chưa có mã giảm giá nào.</td></tr>`;
}

function renderRow(voucher) {
  const displayStatus = getDisplayStatus(voucher);
  const description = voucher.description ? `<small>${escapeHtml(voucher.description)}</small>` : "";
  const typeLabel = voucher.discountType === "percentage" ? "Ph&#7847;n tr&#259;m" : "Ti&#7873;n c&#7889; &#273;&#7883;nh";
  const discountValue = voucher.discountType === "percentage" ? `${escapeHtml(voucher.discountValue)}%` : formatCurrency(voucher.discountValue);
  const toggleIcon = voucher.status === "active" ? "fa-toggle-on" : "fa-toggle-off";

  return `<tr>
    <td class="admin-voucher-id">#${escapeHtml(voucher.id)}</td>
    <td><strong class="admin-voucher-code" title="${escapeHtml(voucher.code)}">${escapeHtml(voucher.code)}</strong></td>
    <td class="admin-voucher-name" title="${escapeHtml(voucher.name)}"><strong>${escapeHtml(voucher.name)}</strong>${description}</td>
    <td class="admin-voucher-type">${typeLabel}</td>
    <td class="admin-voucher-value">${discountValue}</td>
    <td class="admin-voucher-money">${formatCurrency(voucher.minOrderAmount)}</td>
    <td class="admin-voucher-money">${voucher.maxDiscountAmount == null ? "-" : formatCurrency(voucher.maxDiscountAmount)}</td>
    <td>${usageCell(voucher)}</td>
    <td class="admin-voucher-period" title="${escapeHtml(`${formatDate(voucher.startsAt)} -> ${formatDate(voucher.expiresAt)}`)}">${formatPeriod(voucher.startsAt, voucher.expiresAt)}</td>
    <td><span class="admin-voucher-status is-${escapeHtml(displayStatus.key)}">${escapeHtml(displayStatus.label)}</span></td>
    <td><div class="admin-voucher-actions">
      <button class="is-edit" data-voucher-action="edit" data-voucher-id="${escapeHtml(voucher.id)}" title="S&#7917;a" aria-label="S&#7917;a m&#227; gi&#7843;m gi&#225;"><i class="fa-solid fa-pen" aria-hidden="true"></i><span>S&#7917;a</span></button>
      <details class="admin-voucher-action-menu">
        <summary title="T&#225;c v&#7909; kh&#225;c" aria-label="T&#225;c v&#7909; kh&#225;c"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></summary>
        <div class="admin-voucher-action-panel">
          <button type="button" data-voucher-action="toggle" data-voucher-id="${escapeHtml(voucher.id)}"><i class="fa-solid ${toggleIcon}" aria-hidden="true"></i><span>B&#7853;t/T&#7855;t</span></button>
          <button type="button" class="is-danger" data-voucher-action="delete" data-voucher-id="${escapeHtml(voucher.id)}"><i class="fa-solid fa-trash" aria-hidden="true"></i><span>X&#243;a</span></button>
        </div>
      </details>
    </div></td>
  </tr>`;
}

function renderPagination(root) {
  const target = root.querySelector("[data-vouchers-pagination]");
  if (!target || !state.pagination) { if (target) target.innerHTML = ""; return; }
  const { page, totalPages, totalItems, hasPreviousPage, hasNextPage } = state.pagination;
  target.innerHTML = `<span>${state.vouchers.length} / ${totalItems} mã</span><div><button data-vouchers-page="${page - 1}" ${hasPreviousPage ? "" : "disabled"}>Trước</button><strong>Trang ${page}/${totalPages || 1}</strong><button data-vouchers-page="${page + 1}" ${hasNextPage ? "" : "disabled"}>Sau</button></div>`;
}

function usageCell(voucher) {
  const total = voucher.quantity == null ? "\u221e" : String(voucher.quantity);
  const percent = voucher.quantity ? Math.min(100, Math.max(0, Number(voucher.usedQuantity || 0) / Number(voucher.quantity) * 100)) : 0;
  return `<div class="admin-voucher-usage"><span>${escapeHtml(voucher.usedQuantity)} / ${escapeHtml(total)}</span><i><b style="width:${percent}%"></b></i></div>`;
}
function formatPeriod(start, end) {
  return `<div class="admin-voucher-date-range"><span>${formatDateParts(start)}</span><em aria-hidden="true">&#8594;</em><span>${formatDateParts(end)}</span></div>`;
}
function formatDateParts(value) {
  if (!value) return `<strong>-</strong>`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return `<strong>-</strong>`;
  return `<strong>${escapeHtml(date.toLocaleDateString("vi-VN"))}</strong><small>${escapeHtml(date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }))}</small>`;
}
async function openVoucherModal(root, voucherSummary = null) {
  const editing = Boolean(voucherSummary?.id);
  let voucher = voucherSummary ? normalizeVoucher(voucherSummary) : createEmptyVoucher();
  if (editing) {
    try {
      const response = await voucherService.getById(voucherSummary.id, silent());
      voucher = normalizeVoucher(response.data?.voucher || voucherSummary);
    } catch (error) {
      notifyError(message(error));
      return;
    }
  }

  const overlay = document.createElement("div");
  overlay.className = "admin-voucher-modal";
  overlay.innerHTML = `<section class="admin-voucher-dialog"><header><div><p>Voucher</p><h2>${editing ? "Sửa mã giảm giá" : "Thêm mã giảm giá"}</h2></div><button type="button" data-modal-close aria-label="Đóng">×</button></header><div class="admin-voucher-modal-body">${formHtml(voucher, editing)}</div><footer><button type="button" data-modal-close>Hủy</button><button class="is-primary" type="button" data-modal-save>${editing ? "Lưu thay đổi" : "Tạo mã"}</button></footer></section>`;
  document.body.appendChild(overlay); document.body.classList.add("modal-open"); requestAnimationFrame(() => overlay.classList.add("is-open"));
  bindModalForm(overlay);
  overlay.addEventListener("click", async (event) => {
    if (event.target === overlay || event.target.closest("[data-modal-close]")) return closeModal(overlay);
    const saveButton = event.target.closest("[data-modal-save]");
    if (!saveButton) return;
    const form = overlay.querySelector("[data-voucher-form]");
    const errorTarget = overlay.querySelector("[data-voucher-form-error]");
    if (errorTarget) errorTarget.textContent = "";
    saveButton.disabled = true;
    try {
      const payload = readForm(form, voucher, editing);
      if (editing) await voucherService.patch(voucher.id, payload, silent());
      else await voucherService.create(payload, silent());
      notifySuccess(editing ? "Đã cập nhật mã giảm giá." : "Đã thêm mã giảm giá.");
      form.reset();
      closeModal(overlay);
      await reload(root);
    } catch (error) {
      if (errorTarget) errorTarget.textContent = message(error);
      notifyError(message(error));
    } finally {
      saveButton.disabled = false;
    }
  });
}

function createEmptyVoucher() {
  return { code: "", name: "", description: "", discountType: "percentage", discountValue: "", minOrderAmount: 0, maxDiscountAmount: "", quantity: "", usedQuantity: 0, startsAt: "", expiresAt: "", status: "active", conditions: null };
}

function formHtml(voucher, editing) {
  const safeVoucher = voucher || createEmptyVoucher();
  return `<form class="admin-voucher-form" data-voucher-form>
    <label><span>Mã giảm giá</span><input name="code" value="${escapeHtml(safeVoucher.code)}" required ${editing && safeVoucher.usedQuantity > 0 ? "readonly" : ""}></label>
    <label><span>Tên chương trình</span><input name="name" value="${escapeHtml(safeVoucher.name)}" required></label>
    <label><span>Loại giảm</span><select name="discountType" data-discount-type><option value="percentage" ${safeVoucher.discountType === "percentage" ? "selected" : ""}>percentage</option><option value="fixed_amount" ${safeVoucher.discountType === "fixed_amount" ? "selected" : ""}>fixed_amount</option></select></label>
    <label><span>Giá trị giảm</span><input type="number" name="discountValue" value="${escapeHtml(safeVoucher.discountValue ?? "")}" min="1" step="1" required></label>
    <label><span>Đơn hàng tối thiểu</span><input type="number" name="minOrderAmount" value="${escapeHtml(safeVoucher.minOrderAmount ?? 0)}" min="0" step="1"></label>
    <label data-max-discount><span>Giảm tối đa</span><input type="number" name="maxDiscountAmount" value="${escapeHtml(safeVoucher.maxDiscountAmount ?? "")}" min="0" step="1"></label>
    <label><span>Tổng lượt sử dụng</span><input type="number" name="quantity" value="${escapeHtml(safeVoucher.quantity ?? "")}" min="1" step="1" required></label>
    ${editing ? `<label><span>Đã sử dụng</span><input name="usedQuantity" value="${escapeHtml(safeVoucher.usedQuantity)}" readonly></label>` : ""}
    <label><span>Ngày giờ bắt đầu</span><input type="datetime-local" name="startsAt" value="${toInputDate(safeVoucher.startsAt)}"></label>
    <label><span>Ngày giờ kết thúc</span><input type="datetime-local" name="expiresAt" value="${toInputDate(safeVoucher.expiresAt)}"></label>
    <label><span>Trạng thái</span><select name="status"><option value="active" ${safeVoucher.status === "active" ? "selected" : ""}>${formatVoucherStatus("active")}</option><option value="inactive" ${safeVoucher.status === "inactive" ? "selected" : ""}>${formatVoucherStatus("inactive")}</option></select></label>
    <label><span>Điều kiện áp dụng</span><select name="conditionScope" data-condition-scope><option value="all">Tất cả sản phẩm</option><option value="json">JSON tùy chỉnh</option></select></label>
    <label class="is-full" data-conditions-json hidden><span>Điều kiện JSON</span><textarea name="conditions" spellcheck="false">${escapeHtml(formatConditions(safeVoucher.conditions))}</textarea></label>
    <label class="is-full"><span>Mô tả</span><textarea name="description">${escapeHtml(safeVoucher.description || "")}</textarea></label>
    <div class="admin-voucher-form-error is-full" data-voucher-form-error></div>
  </form>`;
}

function bindModalForm(overlay) {
  const form = overlay.querySelector("[data-voucher-form]");
  const updateVisibility = () => {
    const type = normalizeDiscountType(form.discountType.value);
    const maxRow = form.querySelector("[data-max-discount]");
    if (maxRow) maxRow.hidden = type !== "percentage";
    const conditionsRow = form.querySelector("[data-conditions-json]");
    if (conditionsRow) conditionsRow.hidden = form.conditionScope.value !== "json";
  };
  form.discountType.addEventListener("change", updateVisibility);
  form.conditionScope.addEventListener("change", updateVisibility);
  if (formatConditions(form.conditions?.value || "")) form.conditionScope.value = "json";
  updateVisibility();
}

function readForm(form, currentVoucher, editing) {
  const data = new FormData(form);
  const discountType = normalizeDiscountType(data.get("discountType"));
  const payload = {
    code: String(data.get("code") || "").trim().toUpperCase(),
    name: String(data.get("name") || "").trim(),
    description: String(data.get("description") || "").trim(),
    discountType,
    discountValue: readInteger(data.get("discountValue"), "Giá trị giảm"),
    minOrderAmount: readInteger(data.get("minOrderAmount") || 0, "Đơn hàng tối thiểu"),
    maxDiscountAmount: discountType === "percentage" && String(data.get("maxDiscountAmount") || "") !== "" ? readInteger(data.get("maxDiscountAmount"), "Giảm tối đa") : null,
    quantity: readInteger(data.get("quantity"), "Tổng lượt sử dụng"),
    startsAt: String(data.get("startsAt") || ""),
    expiresAt: String(data.get("expiresAt") || ""),
    status: String(data.get("status") || "active"),
    conditions: form.conditionScope.value === "json" ? String(data.get("conditions") || "").trim() || null : null
  };
  validatePayload(payload, currentVoucher, editing);
  return payload;
}

function validatePayload(payload, currentVoucher, editing) {
  if (!payload.code || /\s/.test(payload.code)) throw new Error("Mã giảm giá bắt buộc, không được có khoảng trắng.");
  if (!payload.name) throw new Error("Tên chương trình bắt buộc.");
  if (payload.discountType === "percentage" && (payload.discountValue < 1 || payload.discountValue > 100)) throw new Error("Phần trăm giảm phải từ 1 đến 100.");
  if (payload.discountType === "fixed_amount" && payload.discountValue <= 0) throw new Error("Giá trị tiền cố định phải lớn hơn 0.");
  if (payload.minOrderAmount < 0 || (payload.maxDiscountAmount ?? 0) < 0) throw new Error("Số tiền không được âm.");
  if (!Number.isInteger(payload.quantity) || payload.quantity <= 0) throw new Error("Tổng lượt sử dụng phải là số nguyên lớn hơn 0.");
  if (editing && payload.quantity < Number(currentVoucher.usedQuantity || 0)) throw new Error("Tổng lượt sử dụng không được nhỏ hơn số lượt đã dùng.");
  if (payload.startsAt && payload.expiresAt && new Date(payload.expiresAt) <= new Date(payload.startsAt)) throw new Error("Ngày kết thúc phải sau ngày bắt đầu.");
  if (payload.conditions) JSON.parse(payload.conditions);
}

function readInteger(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || Number.isNaN(number)) throw new Error(`${label} phải là số nguyên VND hợp lệ.`);
  return number;
}

async function toggleVoucher(root, voucher) {
  try {
    await voucherService.updateStatus(voucher.id, voucher.status === "active" ? "inactive" : "active", silent());
    notifySuccess("Đã cập nhật trạng thái mã.");
    await reload(root);
  } catch (error) {
    notifyError(message(error));
  }
}
async function deleteVoucher(root, voucher) {
  if (!confirm(`Xóa mã ${voucher.code}? Voucher đã sử dụng sẽ được chuyển sang tạm khóa.`)) return;
  try {
    const response = await voucherService.remove(voucher.id, silent());
    notifySuccess(response.data?.voucher?.deactivated ? "Voucher đã sử dụng nên đã được tạm khóa." : "Đã xóa mã giảm giá.");
    await reload(root);
  } catch (error) {
    notifyError(message(error));
  }
}
function closeModal(overlay) { overlay.classList.remove("is-open"); setTimeout(() => { overlay.remove(); if (!document.querySelector(".admin-voucher-modal")) document.body.classList.remove("modal-open"); }, 150); }
function message(error) { if (error?.status === 401) return "Phiên đăng nhập hết hạn."; if (error?.status === 403) return "Không có quyền quản lý mã giảm giá."; if (error?.status === 404) return "Không tìm thấy mã giảm giá."; return error?.message || "Không thể xử lý yêu cầu."; }
function normalizeDiscountType(value) { return String(value || "").trim().toLowerCase() === "fixed" ? "fixed_amount" : String(value || "").trim().toLowerCase(); }
function getDisplayStatus(voucher) { const now = Date.now(); if (voucher.status !== "active") return { key: "inactive", label: "Tạm khóa" }; if (voucher.startsAt && new Date(voucher.startsAt).getTime() > now) return { key: "scheduled", label: "Chưa bắt đầu" }; if (voucher.expiresAt && new Date(voucher.expiresAt).getTime() < now) return { key: "expired", label: "Hết hạn" }; if (voucher.quantity !== null && Number(voucher.usedQuantity || 0) >= Number(voucher.quantity)) return { key: "soldout", label: "Hết lượt" }; return { key: "active", label: "Đang hoạt động" }; }
function formatConditions(value) { if (!value) return ""; if (typeof value === "string") { try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; } } return JSON.stringify(value, null, 2); }
function formatCurrency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function formatNumber(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function formatDate(value) { if (!value) return "-"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString("vi-VN"); }
function toInputDate(value) { if (!value) return ""; const date = new Date(value); if (Number.isNaN(date.getTime())) return ""; return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
function silent() { return { showErrorToast: false }; }
function escapeHtml(value) { return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;"); }
