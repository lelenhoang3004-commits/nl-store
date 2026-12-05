import { apiClient } from "../services/api/index.js";
import { uploadService } from "../services/upload.service.js";
import { loadTemplate } from "../router/template-cache.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const state = { root: null, items: [], page: 1, limit: 15, total: 0, search: "", status: "", editing: null, timer: 0, request: 0, tryOnTimer: 0, tryOnProduct: null, tryOnProductCache: new Map() };
const FITTING_MODEL_URL = new URL("../../assets/images/mix-match-models-v2.png", import.meta.url).href;
export async function createCmsPage() { return loadTemplate(new URL("./index.html?v=20261206-tryon-v1", import.meta.url)); }
export function initCmsPage(root = document) { state.root = root; bind(root); void load(root); void loadMixMatchStats(root); return () => { clearTimeout(state.timer); state.request++; state.root = null; }; }
function bind(root) {
  root.querySelector("[data-cms-new]")?.addEventListener("click", () => edit(root));
  root.querySelectorAll("[data-cms-close]").forEach((button) => button.addEventListener("click", () => close(root)));
  root.querySelector("[data-cms-search]")?.addEventListener("input", (event) => { state.search = event.target.value.trim(); state.page = 1; clearTimeout(state.timer); state.timer = setTimeout(() => void load(root), 250); });
  root.querySelector("[data-cms-status]")?.addEventListener("change", (event) => { state.status = event.target.value; state.page = 1; void load(root); });
  root.querySelector("[data-cms-form]")?.addEventListener("submit", (event) => { event.preventDefault(); void save(root); });
  root.querySelector('[name="type"]')?.addEventListener("change", () => updateMixMatchHelp(root));
  root.querySelector("[data-tryon-product-search]")?.addEventListener("input", (event) => {
    const search = event.target.value.trim(); clearTimeout(state.tryOnTimer);
    state.tryOnTimer = setTimeout(() => void searchTryOnProducts(root, search), 240);
  });
  root.querySelector("[data-tryon-products]")?.addEventListener("click", (event) => {
    const option = event.target.closest("[data-tryon-product-option]");
    if (option) void selectTryOnProduct(root, Number(option.dataset.tryonProductOption));
  });
  root.querySelector("[data-tryon-defaults]")?.addEventListener("click", () => applyTryOnDefaults(root));
  root.querySelector("[data-tryon-variant]")?.addEventListener("change", () => { updateTryOnKey(root); updateTryOnPreview(root); });
  root.querySelector('[name="tryOnGender"]')?.addEventListener("change", () => { updateTryOnKey(root); updateTryOnPreview(root); });
  root.querySelector('[name="tryOnZone"]')?.addEventListener("change", () => { applyTryOnDefaults(root); updateTryOnPreview(root); });
  root.querySelector("[data-tryon-coordinates]")?.addEventListener("input", () => updateTryOnPreview(root));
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
    if (root.querySelector('[name="type"]')?.value === "mix_match_tryon") { updateTryOnPreview(root); return; }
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
  state.tryOnProduct = null;
  root.querySelector("[data-cms-editor-title]").textContent = item ? "Chỉnh sửa nội dung" : "Tạo nội dung mới";
  if (item) for (const key of ["contentKey", "type", "title", "subtitle", "body", "imageUrl", "linkUrl", "status", "sortOrder"]) form.elements[key].value = item[key] ?? "";
  if (item) { form.elements.startsAt.value = toLocalDate(item.startsAt); form.elements.endsAt.value = toLocalDate(item.endsAt); form.elements.content.value = item.content ? JSON.stringify(item.content, null, 2) : ""; }
  updateMixMatchHelp(root); root.querySelector("[data-cms-error]").hidden = true; root.querySelector("[data-cms-editor]").hidden = false;
  if (item?.type === "mix_match_tryon") {
    const content = item.content || {};
    for (const [field, key] of [["tryOnGender", "gender"], ["tryOnZone", "zone"], ["tryOnX", "x"], ["tryOnY", "y"], ["tryOnWidth", "width"], ["tryOnHeight", "height"], ["tryOnRotation", "rotation"], ["tryOnZIndex", "zIndex"]]) if (content[key] != null) form.elements[field].value = content[key];
    void selectTryOnProduct(root, Number(content.productId), content.variantId);
  }
  updateMixMatchHelp(root); form.elements.title.focus({ preventScroll: true }); root.querySelector("[data-cms-editor]").scrollIntoView({ behavior: "smooth", block: "start" });
}
function close(root) { clearTimeout(state.tryOnTimer); root.querySelector("[data-cms-editor]").hidden = true; state.editing = null; state.tryOnProduct = null; render(root); }
function formData(root) {
  const form = root.querySelector("[data-cms-form]"); const data = Object.fromEntries(new FormData(form)); data.sortOrder = Number(data.sortOrder || 0); data.startsAt = data.startsAt ? new Date(data.startsAt).toISOString() : null; data.endsAt = data.endsAt ? new Date(data.endsAt).toISOString() : null;
  if (data.type === "mix_match_tryon") {
    const productId = Number(data.tryOnProductId); const variantId = data.tryOnVariantId ? Number(data.tryOnVariantId) : null;
    if (!Number.isSafeInteger(productId) || productId < 1) throw new Error("Hãy chọn một sản phẩm từ danh sách.");
    if (state.tryOnProduct?.variants?.length && !variantId) throw new Error("Hãy chọn chính xác size và màu của biến thể cần thử đồ.");
    if (!data.imageUrl) throw new Error("Hãy tải ảnh PNG/WebP nền trong suốt lên trước khi lưu.");
    data.content = { productId, variantId, gender: data.tryOnGender, zone: data.tryOnZone, x: Number(data.tryOnX), y: Number(data.tryOnY), width: Number(data.tryOnWidth), height: Number(data.tryOnHeight), rotation: Number(data.tryOnRotation), zIndex: Number(data.tryOnZIndex) };
    if (data.content.x < 0 || data.content.y < 0 || data.content.width <= 0 || data.content.height <= 0 || data.content.x + data.content.width > 100 || data.content.y + data.content.height > 100 || data.content.rotation < -180 || data.content.rotation > 180 || data.content.zIndex < -10 || data.content.zIndex > 100) throw new Error("Tọa độ ảnh cần nằm gọn trong khung mẫu và đúng giới hạn cho phép.");
    data.contentKey = tryOnContentKey(productId, variantId, data.tryOnGender);
    for (const key of ["tryOnProductId", "tryOnVariantId", "tryOnGender", "tryOnZone", "tryOnX", "tryOnY", "tryOnWidth", "tryOnHeight", "tryOnRotation", "tryOnZIndex"]) delete data[key];
  } else data.content = data.content ? JSON.parse(data.content) : null;
  return data;
}
async function save(root) {
  const button = root.querySelector("[data-cms-save]"); const error = root.querySelector("[data-cms-error]");
  try { const data = formData(root); button.disabled = true; error.hidden = true;
    if (state.editing) await apiClient.patch(`/admin/cms/${state.editing.id}`, data, { showLoading: false }); else await apiClient.post("/admin/cms", data, { showLoading: false });
    notifySuccess("Đã lưu nội dung website."); close(root); state.page = 1; await load(root); void loadMixMatchStats(root);
  } catch (reason) { error.textContent = reason.message || "Không thể lưu nội dung."; error.hidden = false; if (reason instanceof SyntaxError) error.textContent = "Cấu hình bổ sung cần là JSON hợp lệ."; notifyError(error.textContent); }
  finally { button.disabled = false; }
}
async function remove(root, id) { if (!window.confirm("Xóa nội dung này khỏi hệ thống?")) return; try { await apiClient.delete(`/admin/cms/${id}`, { showLoading: false }); notifySuccess("Đã xóa nội dung."); await load(root); } catch (error) { notifyError(error.message || "Không thể xóa nội dung."); } }
async function uploadImage(root, file) { if (!file) return; const status = root.querySelector("[data-cms-error]"); try {
  const tryOn = root.querySelector('[name="type"]')?.value === "mix_match_tryon";
  if (file.size > 5 * 1024 * 1024) throw new Error("Chọn ảnh dưới 5 MB.");
  if (tryOn && !["image/png", "image/webp"].includes(file.type)) throw new Error("Ảnh thử đồ chỉ nhận PNG hoặc WebP có nền trong suốt.");
  if (!tryOn && !file.type.startsWith("image/")) throw new Error("Tệp đã chọn không phải ảnh.");
  if (tryOn && !(await hasTransparentPixels(file))) throw new Error("Ảnh chưa có nền trong suốt. Hãy tải PNG/WebP đã tách nền riêng trang phục.");
  const result = await uploadService.uploadProductImage(file, { showLoading: false, showErrorToast: false }); const image = result.data?.images?.[0] || result.data?.image || result.data; if (!image?.url) throw new Error("Không nhận được URL ảnh từ R2.");
  root.querySelector("[data-cms-image-url]").value = tryOn ? image.url : image.mediumUrl || image.url; updateTryOnPreview(root); notifySuccess("Ảnh đã tải lên Cloudflare R2.");
} catch (error) { status.textContent = error.message; status.hidden = false; notifyError(error.message || "Không thể tải ảnh."); } }
function preview(root, mode) { const data = formData(root); const overlay = root.querySelector("[data-cms-preview-overlay]"); const content = root.querySelector("[data-cms-preview-content]");
  content.innerHTML = data.type === "mix_match_tryon"
    ? `<section class="cms-tryon-modal-preview"><div><span class="cms-kicker">${escape(data.title)}</span><p>Ảnh trong suốt được căn lên mẫu trước khi xuất bản.</p></div><div class="cms-tryon-preview-grid">${(data.content.gender === "both" ? ["male", "female"] : [data.content.gender]).map((gender) => tryOnModelPreview({ imageUrl: data.imageUrl, gender, ...data.content }, gender)).join("")}</div></section>`
    : previewMarkup(data, true);
  overlay.classList.toggle("is-mobile", mode === "mobile"); overlay.hidden = false; root.querySelector("[data-cms-preview-label]").textContent = mode === "mobile" ? "Xem trước · mobile" : "Xem trước · desktop";
}
function previewMarkup(item, standalone) { return `<div class="cms-preview-card ${standalone ? "" : "is-inline"}">${item.imageUrl ? `<img src="${escape(item.imageUrl)}" alt="">` : ""}<div><small>${escape(typeName(item.type))}</small><h2>${escape(item.title || "Tiêu đề nội dung")}</h2><p>${escape(item.subtitle || item.body || "Nội dung xem trước")}</p>${item.linkUrl ? `<a href="${escape(item.linkUrl)}">${escape(item.content?.buttonLabel || "Khám phá")}</a>` : ""}</div></div>`; }
function typeName(type) { return ({ hero: "Banner trang chủ", ad: "Quảng cáo", category_banner: "Banner danh mục", notice: "Thông báo", product_section: "Khu vực sản phẩm", about: "Giới thiệu", policy_delivery: "Giao hàng", policy_return: "Đổi trả", policy_privacy: "Bảo mật", contact: "Liên hệ", footer: "Footer", mix_match_collection: "Bộ sưu tập phối đồ", mix_match_tryon: "Ảnh thử đồ" })[type] || type; }
function statusName(value) { return ({ draft: "Bản nháp", published: "Đã xuất bản", archived: "Lưu trữ" })[value] || value; }
function toLocalDate(value) { if (!value) return ""; const d = new Date(value); return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16); }
function date(value) { return value ? new Date(value).toLocaleDateString("vi-VN") : "chưa xuất bản"; }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" }[c])); }

function updateMixMatchHelp(root) {
  const type = root.querySelector('[name="type"]')?.value;
  const isMixMatch = type === "mix_match_collection";
  const isTryOn = type === "mix_match_tryon";
  const help = root.querySelector("[data-mix-match-help]");
  const field = root.querySelector('[name="content"]');
  if (help) help.hidden = !isMixMatch;
  if (field) field.placeholder = isMixMatch
    ? '{"style":"minimalist","featured":true,"looks":[{"key":"minimal-daily","name":"Tối giản mỗi ngày","productIds":[101,202]}]}'
    : '{"buttonLabel":"Khám phá","mobileImageUrl":"https://..."}';
  root.querySelector("[data-cms-content-field]")?.classList.toggle("is-hidden", isTryOn);
  root.querySelector("[data-cms-tryon-fields]")?.toggleAttribute("hidden", !isTryOn);
  root.querySelector("[data-cms-image-label]").textContent = isTryOn ? "Ảnh thử đồ PNG/WebP *" : "Ảnh minh họa";
  root.querySelector("[data-cms-image-help]").textContent = isTryOn
    ? "Bắt buộc có alpha trong suốt; ảnh gốc được giữ nguyên trên R2 để không đổi màu."
    : "Ảnh được tối ưu WebP và lưu trên Cloudflare R2.";
  root.querySelector("[data-cms-image-file]").accept = isTryOn ? "image/png,image/webp" : "image/*";
  updateTryOnPreview(root);
}

async function searchTryOnProducts(root, search) {
  const target = root.querySelector("[data-tryon-products]");
  if (!target || root.querySelector('[name="type"]')?.value !== "mix_match_tryon") return;
  if (search.length < 2) { target.hidden = true; target.innerHTML = ""; return; }
  target.hidden = false; target.innerHTML = '<div class="cms-tryon-search-state">Đang tìm sản phẩm…</div>';
  try {
    const result = await apiClient.get("/products", { params: { search, page: 1, limit: 8 }, showLoading: false, showErrorToast: false });
    if (!root.isConnected || root.querySelector('[name="type"]')?.value !== "mix_match_tryon") return;
    const products = result.data?.products || result.data?.items || result.data?.data?.products || [];
    target.innerHTML = products.length ? products.slice(0, 8).map((product) => `<button type="button" role="option" data-tryon-product-option="${Number(product.id)}"><strong>${escape(product.name)}</strong><small>${escape(product.sku || `Mã ${product.id}`)} · ${escape(product.categoryName || product.category_name || "Sản phẩm")}</small></button>`).join("") : '<div class="cms-tryon-search-state">Không tìm thấy sản phẩm đang hiển thị.</div>';
  } catch (error) { target.innerHTML = `<div class="cms-tryon-search-state">Không thể tìm sản phẩm: ${escape(error.message || "Thử lại sau.")}</div>`; }
}

async function selectTryOnProduct(root, productId, preferredVariantId = null) {
  if (!Number.isSafeInteger(productId) || productId < 1) return;
  const form = root.querySelector("[data-cms-form]");
  const error = root.querySelector("[data-cms-error]");
  try {
    let product = state.tryOnProductCache.get(productId);
    if (!product) {
      const result = await apiClient.get(`/products/${productId}`, { showLoading: false, showErrorToast: false });
      product = result.data?.product || result.data?.item || result.data;
      if (!product?.id) throw new Error("Không tải được thông tin sản phẩm.");
      state.tryOnProductCache.set(productId, product);
    }
    state.tryOnProduct = product;
    form.elements.tryOnProductId.value = String(productId);
    root.querySelector("[data-tryon-product-search]").value = product.name || `Sản phẩm #${productId}`;
    root.querySelector("[data-tryon-product-label]").textContent = `${product.name || "Sản phẩm"} · mã ${productId}`;
    root.querySelector("[data-tryon-products]").hidden = true;
    const variants = Array.isArray(product.variants) ? product.variants : [];
    const selector = root.querySelector("[data-tryon-variant]");
    selector.innerHTML = `<option value="">${variants.length ? "Chọn biến thể" : "Sản phẩm không có biến thể"}</option>` + variants.map((variant) => `<option value="${Number(variant.id)}">${escape([variant.size, variant.color, variant.sku].filter(Boolean).join(" · ") || `Biến thể ${variant.id}`)}</option>`).join("");
    selector.required = variants.length > 0;
    if (preferredVariantId) selector.value = String(preferredVariantId);
    if (variants.length && !selector.value) throw new Error("Sản phẩm có biến thể. Hãy chọn đúng màu/size trước khi lưu ảnh thử đồ.");
    error.hidden = true;
    updateTryOnKey(root); updateTryOnPreview(root);
  } catch (reason) {
    error.textContent = reason.message || "Không thể tải sản phẩm."; error.hidden = false;
  }
}

function tryOnContentKey(productId, variantId, gender) { return `tryon-p${productId}-${variantId || "base"}-${gender}`; }

function updateTryOnKey(root) {
  const productId = Number(root.querySelector("[data-tryon-product-id]")?.value);
  if (!Number.isSafeInteger(productId) || productId < 1) return;
  const variantId = root.querySelector("[data-tryon-variant]")?.value || null;
  const gender = root.querySelector('[name="tryOnGender"]')?.value || "male";
  root.querySelector('[name="contentKey"]').value = tryOnContentKey(productId, variantId, gender);
  if (state.tryOnProduct) root.querySelector('[name="title"]').value = `Ảnh thử đồ · ${state.tryOnProduct.name || `Sản phẩm ${productId}`}`;
}

const TRYON_DEFAULTS = {
  head: [28, 1, 44, 13, 60], neck: [43, 14, 14, 8, 70], top: [25, 18, 50, 25, 20], outer: [22, 16, 56, 29, 30],
  bottom: [29, 40, 42, 41, 20], dress: [23, 18, 54, 63, 20], "wrist-left": [13, 37, 8, 9, 60],
  "wrist-right": [79, 37, 8, 9, 60], shoes: [29, 83, 42, 13, 25], bag: [65, 27, 23, 48, 45], accessory: [39, 16, 22, 24, 50]
};

function applyTryOnDefaults(root) {
  const values = TRYON_DEFAULTS[root.querySelector("[data-tryon-zone]")?.value] || TRYON_DEFAULTS.accessory;
  ["tryOnX", "tryOnY", "tryOnWidth", "tryOnHeight", "tryOnZIndex"].forEach((name, index) => { root.querySelector(`[name="${name}"]`).value = values[index]; });
  updateTryOnPreview(root);
}

function updateTryOnPreview(root) {
  const target = root.querySelector("[data-tryon-preview]");
  if (!target || root.querySelector('[name="type"]')?.value !== "mix_match_tryon") return;
  let data;
  try {
    const form = root.querySelector("[data-cms-form]");
    data = { imageUrl: form.elements.imageUrl.value, gender: form.elements.tryOnGender.value, x: Number(form.elements.tryOnX.value), y: Number(form.elements.tryOnY.value), width: Number(form.elements.tryOnWidth.value), height: Number(form.elements.tryOnHeight.value), rotation: Number(form.elements.tryOnRotation.value) };
  } catch { return; }
  if (![data.x, data.y, data.width, data.height, data.rotation].every(Number.isFinite)) return;
  const people = data.gender === "both" ? ["male", "female"] : [data.gender];
  target.innerHTML = `<div class="cms-tryon-preview-heading"><strong>Xem trước trên mẫu</strong><span>Chỉnh tọa độ đến khi ảnh khớp dáng người.</span></div><div class="cms-tryon-preview-grid">${people.map((gender) => tryOnModelPreview(data, gender)).join("")}</div>`;
}

function tryOnModelPreview(data, gender) {
  const x = data.x * 3.2, y = data.y * 6.2, width = data.width * 3.2, height = data.height * 6.2;
  const cx = x + width / 2, cy = y + height / 2;
  const overlay = data.imageUrl ? `<g transform="rotate(${data.rotation} ${cx} ${cy})"><image href="${escape(data.imageUrl)}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none"/></g>` : "";
  return `<article class="cms-tryon-model"><small>${gender === "female" ? "Mẫu nữ" : "Mẫu nam"}</small><svg viewBox="0 0 320 620" role="img" aria-label="Xem trước mẫu ${gender === "female" ? "nữ" : "nam"}"><svg x="10" y="0" width="300" height="620" viewBox="${gender === "female" ? 512 : 0} 0 512 1536" preserveAspectRatio="xMidYMid meet"><image href="${escape(FITTING_MODEL_URL)}" x="0" y="0" width="1024" height="1536" preserveAspectRatio="none"/></svg>${overlay}</svg></article>`;
}

async function hasTransparentPixels(file) {
  if (!globalThis.createImageBitmap) throw new Error("Trình duyệt không hỗ trợ kiểm tra nền ảnh. Hãy dùng Chrome hoặc Edge mới.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 160 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true }); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data; let transparent = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 250) transparent++;
    return transparent / (pixels.length / 4) >= 0.005;
  } finally { bitmap.close?.(); }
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
