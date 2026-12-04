import { apiClient } from "../services/api/index.js";
import { uploadService } from "../services/upload.service.js";
import { loadTemplate } from "../router/template-cache.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const state = { root: null, items: [], page: 1, limit: 15, total: 0, search: "", status: "", editing: null, timer: 0, request: 0 };
export async function createCmsPage() { return loadTemplate(new URL("./index.html?v=20261206-mix-match-v1", import.meta.url)); }
export function initCmsPage(root = document) { state.root = root; bind(root); void load(root); void loadMixMatchStats(root); return () => { clearTimeout(state.timer); state.request++; state.root = null; }; }
function bind(root) {
  root.querySelector("[data-cms-new]")?.addEventListener("click", () => edit(root));
  root.querySelectorAll("[data-cms-close]").forEach((button) => button.addEventListener("click", () => close(root)));
  root.querySelector("[data-cms-search]")?.addEventListener("input", (event) => { state.search = event.target.value.trim(); state.page = 1; clearTimeout(state.timer); state.timer = setTimeout(() => void load(root), 250); });
  root.querySelector("[data-cms-status]")?.addEventListener("change", (event) => { state.status = event.target.value; state.page = 1; void load(root); });
  root.querySelector("[data-cms-form]")?.addEventListener("submit", (event) => { event.preventDefault(); void save(root); });
  root.querySelector('[name="type"]')?.addEventListener("change", () => updateMixMatchHelp(root));
  root.querySelector("[data-cms-items]")?.addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-cms-edit]"); const deleteButton = event.target.closest("[data-cms-delete]");
    if (editButton) edit(root, state.items.find((item) => item.id === Number(editButton.dataset.cmsEdit)));
    if (deleteButton) void remove(root, Number(deleteButton.dataset.cmsDelete));
  });
  root.querySelector("[data-cms-pages]")?.addEventListener("click", (event) => { const button = event.target.closest("[data-page]"); if (button && !button.disabled) { state.page = Number(button.dataset.page); void load(root); } });
  root.querySelector("[data-cms-image-file]")?.addEventListener("change", (event) => void uploadImage(root, event.target.files?.[0]));
  root.querySelectorAll("[data-cms-preview]").forEach((button) => button.addEventListener("click", () => preview(root, button.dataset.cmsPreview)));
  root.querySelector("[data-cms-preview-close]")?.addEventListener("click", () => { root.querySelector("[data-cms-preview-overlay]").hidden = true; });
  root.querySelector("[data-cms-form]")?.addEventListener("input", () => {
    const frame = root.querySelector("[data-cms-preview-content]");
    if (!frame || root.querySelector("[data-cms-preview-overlay]").hidden) return;
    try { frame.innerHTML = previewMarkup(formData(root), false); } catch { /* Keep the last valid preview while JSON is being edited. */ }
  });
}
async function load(root) {
  const request = ++state.request; const target = root.querySelector("[data-cms-items]");
  if (!state.items.length) target.innerHTML = '<div class="cms-loading">Đang tải nội dung…</div>';
  try {
    const result = await apiClient.get("/admin/cms", { params: { page: state.page, limit: state.limit, search: state.search, status: state.status }, showLoading: false, showErrorToast: false });
    if (!root.isConnected || request !== state.request) return;
    state.items = result.data?.items || []; state.total = Number(result.data?.pagination?.totalItems || 0); render(root);
  } catch (error) { if (request === state.request) { target.innerHTML = `<div class="cms-empty"><strong>Không thể tải nội dung</strong><span>${escape(error.message || "Vui lòng thử lại")}</span><button data-cms-retry>Thử lại</button></div>`; target.querySelector("[data-cms-retry]")?.addEventListener("click", () => void load(root)); } }
}
function render(root) {
  const active = state.items.filter((item) => item.status === "published").length;
  root.querySelector("[data-cms-stats]").innerHTML = `<article><span>Khối nội dung</span><strong>${number(state.total)}</strong></article><article><span>Đang xuất bản</span><strong>${number(active)}</strong><small>trong trang hiện tại</small></article><article><span>Đang chỉnh sửa</span><strong>${state.editing ? "1" : "0"}</strong><small>bản nháp được lưu an toàn</small></article>`;
  const target = root.querySelector("[data-cms-items]");
  target.innerHTML = state.items.length ? state.items.map((item) => `<article class="cms-item"><div class="cms-item-image">${item.imageUrl ? `<img src="${escape(item.imageUrl)}" alt="" loading="lazy">` : `<i class="fa-regular fa-images"></i>`}</div><div class="cms-item-main"><div class="cms-item-label"><span>${escape(typeName(item.type))}</span><b class="is-${escape(item.status)}">${escape(statusName(item.status))}</b></div><h2>${escape(item.title)}</h2><p>${escape(item.subtitle || item.body || item.contentKey)}</p><small>${escape(item.contentKey)} · cập nhật ${escape(date(item.updatedAt))}</small></div><div class="cms-item-actions"><button type="button" data-cms-edit="${item.id}">Chỉnh sửa</button><button type="button" data-cms-delete="${item.id}" aria-label="Xóa nội dung"><i class="fa-regular fa-trash-can"></i></button></div></article>`).join("") : '<div class="cms-empty"><strong>Chưa có nội dung nào</strong><span>Tạo khối đầu tiên để quản lý nội dung website.</span></div>';
  const pages = Math.ceil(state.total / state.limit); root.querySelector("[data-cms-pages]").innerHTML = pages > 1 ? `<button data-page="${state.page - 1}" ${state.page <= 1 ? "disabled" : ""}>Trước</button><span>${state.page} / ${pages}</span><button data-page="${state.page + 1}" ${state.page >= pages ? "disabled" : ""}>Tiếp</button>` : `${number(state.total)} nội dung`;
}
function edit(root, item = null) {
  state.editing = item || null; const form = root.querySelector("[data-cms-form]"); form.reset();
  root.querySelector("[data-cms-editor-title]").textContent = item ? "Chỉnh sửa nội dung" : "Tạo nội dung mới";
  if (item) for (const key of ["contentKey", "type", "title", "subtitle", "body", "imageUrl", "linkUrl", "status", "sortOrder"]) form.elements[key].value = item[key] ?? "";
  if (item) { form.elements.startsAt.value = toLocalDate(item.startsAt); form.elements.endsAt.value = toLocalDate(item.endsAt); form.elements.content.value = item.content ? JSON.stringify(item.content, null, 2) : ""; }
  updateMixMatchHelp(root); root.querySelector("[data-cms-error]").hidden = true; root.querySelector("[data-cms-editor]").hidden = false; form.elements.title.focus({ preventScroll: true }); root.querySelector("[data-cms-editor]").scrollIntoView({ behavior: "smooth", block: "start" });
}
function close(root) { root.querySelector("[data-cms-editor]").hidden = true; state.editing = null; render(root); }
function formData(root) { const form = root.querySelector("[data-cms-form]"); const data = Object.fromEntries(new FormData(form)); data.sortOrder = Number(data.sortOrder || 0); data.startsAt = data.startsAt ? new Date(data.startsAt).toISOString() : null; data.endsAt = data.endsAt ? new Date(data.endsAt).toISOString() : null; data.content = data.content ? JSON.parse(data.content) : null; return data; }
async function save(root) {
  const button = root.querySelector("[data-cms-save]"); const error = root.querySelector("[data-cms-error]");
  try { const data = formData(root); button.disabled = true; error.hidden = true;
    if (state.editing) await apiClient.patch(`/admin/cms/${state.editing.id}`, data, { showLoading: false }); else await apiClient.post("/admin/cms", data, { showLoading: false });
    notifySuccess("Đã lưu nội dung website."); close(root); state.page = 1; await load(root); void loadMixMatchStats(root);
  } catch (reason) { error.textContent = reason.message || "Không thể lưu nội dung."; error.hidden = false; if (reason instanceof SyntaxError) error.textContent = "Cấu hình bổ sung cần là JSON hợp lệ."; notifyError(error.textContent); }
  finally { button.disabled = false; }
}
async function remove(root, id) { if (!window.confirm("Xóa nội dung này khỏi hệ thống?")) return; try { await apiClient.delete(`/admin/cms/${id}`, { showLoading: false }); notifySuccess("Đã xóa nội dung."); await load(root); } catch (error) { notifyError(error.message || "Không thể xóa nội dung."); } }
async function uploadImage(root, file) { if (!file) return; const status = root.querySelector("[data-cms-error]"); try { if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) throw new Error("Chọn ảnh dưới 5 MB."); const result = await uploadService.uploadProductImage(file, { showLoading: false, showErrorToast: false }); const image = result.data?.images?.[0] || result.data?.image || result.data; if (!image?.url) throw new Error("Không nhận được URL ảnh từ R2."); root.querySelector("[data-cms-image-url]").value = image.mediumUrl || image.url; notifySuccess("Ảnh đã tải lên Cloudflare R2."); } catch (error) { status.textContent = error.message; status.hidden = false; notifyError(error.message || "Không thể tải ảnh."); } }
function preview(root, mode) { const data = formData(root); const overlay = root.querySelector("[data-cms-preview-overlay]"); const content = root.querySelector("[data-cms-preview-content]"); content.innerHTML = previewMarkup(data, true); overlay.classList.toggle("is-mobile", mode === "mobile"); overlay.hidden = false; root.querySelector("[data-cms-preview-label]").textContent = mode === "mobile" ? "Xem trước · mobile" : "Xem trước · desktop"; }
function previewMarkup(item, standalone) { return `<div class="cms-preview-card ${standalone ? "" : "is-inline"}">${item.imageUrl ? `<img src="${escape(item.imageUrl)}" alt="">` : ""}<div><small>${escape(typeName(item.type))}</small><h2>${escape(item.title || "Tiêu đề nội dung")}</h2><p>${escape(item.subtitle || item.body || "Nội dung xem trước")}</p>${item.linkUrl ? `<a href="${escape(item.linkUrl)}">${escape(item.content?.buttonLabel || "Khám phá")}</a>` : ""}</div></div>`; }
function typeName(type) { return ({ hero: "Banner trang chủ", ad: "Quảng cáo", category_banner: "Banner danh mục", notice: "Thông báo", product_section: "Khu vực sản phẩm", about: "Giới thiệu", policy_delivery: "Giao hàng", policy_return: "Đổi trả", policy_privacy: "Bảo mật", contact: "Liên hệ", footer: "Footer", mix_match_collection: "Bộ sưu tập phối đồ" })[type] || type; }
function statusName(value) { return ({ draft: "Bản nháp", published: "Đã xuất bản", archived: "Lưu trữ" })[value] || value; }
function toLocalDate(value) { if (!value) return ""; const d = new Date(value); return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16); }
function date(value) { return value ? new Date(value).toLocaleDateString("vi-VN") : "chưa xuất bản"; }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" }[c])); }

function updateMixMatchHelp(root) {
  const isMixMatch = root.querySelector('[name="type"]')?.value === "mix_match_collection";
  const help = root.querySelector("[data-mix-match-help]");
  const field = root.querySelector('[name="content"]');
  if (help) help.hidden = !isMixMatch;
  if (field) field.placeholder = isMixMatch
    ? '{"style":"minimalist","featured":true,"looks":[{"key":"minimal-daily","name":"Tối giản mỗi ngày","productIds":[101,202]}]}'
    : '{"buttonLabel":"Khám phá","mobileImageUrl":"https://..."}';
}

async function loadMixMatchStats(root) {
  const target = root.querySelector("[data-cms-mix-stats]");
  if (!target) return;
  target.innerHTML = '<div class="cms-mix-stats-loading">Đang tải hiệu quả bộ phối…</div>';
  try {
    const result = await apiClient.get("/admin/cms/mix-match/stats", { showLoading: false, showErrorToast: false });
    if (!root.isConnected || state.root !== root) return;
    const collections = result.data?.collections || [];
    const rows = collections.flatMap((collection) => (collection.looks || []).map((look) => ({ collection, look })));
    const content = rows.length
      ? `<div class="cms-mix-table-wrap"><table class="cms-mix-table"><thead><tr><th>Bộ phối</th><th>Trạng thái</th><th>Lượt xem</th><th>Thêm vào giỏ</th><th>Đơn đủ món</th></tr></thead><tbody>${rows.map(({ collection, look }) => `<tr><td><strong>${escape(look.name || collection.title)}</strong><small>${escape(collection.title)} · ${escape(look.key)}</small></td><td><span class="cms-mix-status is-${escape(collection.status)}">${escape(statusName(collection.status))}</span></td><td>${number(look.views)}</td><td>${number(look.addToCart)}</td><td>${look.purchaseCountAvailable ? number(look.ordersContainingLook) : "Chưa cấu hình sản phẩm"}</td></tr>`).join("")}</tbody></table></div>`
      : '<div class="cms-mix-stats-empty">Chưa có bộ sưu tập phối đồ. Tạo nội dung loại “Bộ sưu tập phối đồ” để bắt đầu.</div>';
    target.innerHTML = `<header class="cms-mix-stats-heading"><div><span class="cms-kicker">N&amp;L STYLE LAB</span><h2>Hiệu quả bộ phối</h2><p>Lượt xem và thêm giỏ được ghi nhận thực tế. Đơn hàng là số đơn hợp lệ có đủ sản phẩm của bộ mẫu.</p></div><span class="cms-mix-count">${number(rows.length)} bộ mẫu</span></header>${content}`;
  } catch (error) {
    if (root.isConnected) target.innerHTML = `<div class="cms-mix-stats-empty">Chưa thể tải thống kê phối đồ: ${escape(error.message || "Vui lòng thử lại.")}</div>`;
  }
}
