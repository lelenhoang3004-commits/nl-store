import { apiClient } from "../services/api/index.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const query = { page: 1, limit: 15, productId: "", rating: "", status: "", search: "", kind: "rating" };
let rows = []; let pagination = null; let filterTimer = null;

export async function createReviewsPage() {
  return `<section class="admin-reviews-page"><header class="admin-reviews-header"><div><p class="admin-reviews-eyebrow">TRẢI NGHIỆM KHÁCH HÀNG</p><h1>Quản lý đánh giá</h1><p>Quản lý riêng lượt chấm sao và nội dung nhận xét của khách hàng.</p></div><button type="button" data-reviews-refresh>↻ Làm mới</button></header>
    <div class="admin-review-stats" data-review-stats><div>Đang tải thống kê…</div></div>
    <div class="admin-review-tabs" role="tablist" aria-label="Loại nội dung cần quản lý"><button type="button" role="tab" data-review-kind="rating" aria-selected="true">Lượt chấm sao</button><button type="button" role="tab" data-review-kind="review" aria-selected="false">Nhận xét</button></div>
    <form class="admin-review-filters" data-review-filters><label>Tìm kiếm<input name="search" placeholder="Sản phẩm, khách hàng, nội dung"></label><label>Sản phẩm<input name="productId" inputmode="numeric" placeholder="ID sản phẩm"></label><label>Số sao<select name="rating"><option value="">Tất cả số sao</option>${[5,4,3,2,1].map((n)=>`<option value="${n}">${n} sao</option>`).join("")}</select></label><label>Kiểm duyệt<select name="status"><option value="">Tất cả</option><option value="published">Đang hiển thị</option><option value="hidden">Đã ẩn</option></select></label><button type="submit">Lọc</button></form>
    <div class="admin-review-list" data-review-list><div class="admin-review-loading">Đang tải dữ liệu…</div></div><nav class="admin-review-pagination" data-review-pagination></nav>
    <dialog class="admin-review-viewer" data-admin-review-viewer><button type="button" data-admin-viewer-close aria-label="Đóng">×</button><div data-admin-viewer-content></div></dialog>
  </section>`;
}

export async function initReviewsPage(root = document) {
  root.querySelector("[data-review-filters]")?.addEventListener("submit", (event) => { event.preventDefault(); applyFilters(root); });
  root.querySelector("[data-review-filters]")?.addEventListener("input", (event) => { if (event.target.name === "search" || event.target.name === "productId") { clearTimeout(filterTimer); filterTimer = setTimeout(() => applyFilters(root), 300); } });
  root.addEventListener("click", async (event) => {
    const kind = event.target.closest("[data-review-kind]");
    if (kind) { query.kind = kind.dataset.reviewKind; query.page = 1; root.querySelectorAll("[data-review-kind]").forEach((tab) => tab.setAttribute("aria-selected", String(tab === kind))); await reload(root); return; }
    if (event.target.closest("[data-reviews-refresh]")) { await Promise.all([reload(root), loadStats(root)]); return; }
    const page = event.target.closest("[data-review-page]"); if (page) { query.page = Number(page.dataset.reviewPage) || 1; await reload(root); return; }
    const media = event.target.closest("[data-admin-review-media]"); if (media) { showMedia(root, media.dataset.adminReviewMedia, media.dataset.mediaType); return; }
    const replyButton = event.target.closest("[data-review-reply]"); if (replyButton) await saveReply(root, replyButton.dataset.reviewReply);
    const moderate = event.target.closest("[data-review-moderate]"); if (moderate) await moderateReview(root, moderate.dataset.reviewModerate, moderate.dataset.status, moderate.dataset.kind);
  });
  root.querySelector("[data-admin-viewer-close]")?.addEventListener("click", () => closeViewer(root));
  root.querySelector("[data-admin-review-viewer]")?.addEventListener("close", () => root.querySelector("[data-admin-viewer-content]")?.replaceChildren());
  await Promise.all([reload(root), loadStats(root)]);
  return () => clearTimeout(filterTimer);
}

async function applyFilters(root) {
  const form = new FormData(root.querySelector("[data-review-filters]"));
  Object.assign(query, { search: String(form.get("search") || "").trim(), productId: String(form.get("productId") || "").trim(), rating: String(form.get("rating") || ""), status: String(form.get("status") || ""), page: 1 });
  await reload(root);
}

async function reload(root) {
  const target = root.querySelector("[data-review-list]"); if (!target) return;
  target.innerHTML = `<div class="admin-review-loading">Đang tải ${query.kind === "rating" ? "lượt chấm sao" : "nhận xét"}…</div>`;
  try {
    const response = await apiClient.get("/reviews/admin", { params: query, showLoading: false, showErrorToast: false });
    rows = response.data?.reviews || []; pagination = response.data?.pagination || null; renderRows(target); renderPagination(root);
  } catch (error) { rows = []; target.innerHTML = `<div class="admin-review-empty">Không tải được danh sách: ${escapeHtml(error.message)}</div>`; notifyError(error.message || "Không tải được đánh giá."); }
}

async function loadStats(root) {
  try {
    const response = await apiClient.get("/reviews/admin/stats", { showLoading: false, showErrorToast: false });
    const stats = response.data?.stats || {}; const ratings = stats.ratings || {}; const reviews = stats.reviews || {};
    const ratingTotal = Number(ratings.published || 0); const happy = Number(ratings.distribution?.[4] || 0) + Number(ratings.distribution?.[5] || 0);
    root.querySelector("[data-review-stats]").innerHTML = `<article><span>Điểm sao trung bình</span><strong>${ratings.ratingAverage == null ? "—" : Number(ratings.ratingAverage).toFixed(2)} <small>/ 5</small></strong></article><article><span>Lượt chấm đang hiển thị</span><strong>${ratingTotal.toLocaleString("vi-VN")}</strong></article><article><span>Nhận xét đang hiển thị</span><strong>${Number(reviews.published || 0).toLocaleString("vi-VN")}</strong></article><article><span>Nhận xét đã ẩn</span><strong>${Number(reviews.hidden || 0).toLocaleString("vi-VN")}</strong></article>`;
    const satisfaction = document.createElement("small"); satisfaction.className = "admin-review-satisfaction"; satisfaction.textContent = ratingTotal ? `${Math.round(happy / ratingTotal * 100)}% lượt chấm ở mức 4–5 sao` : "Chưa có lượt chấm sao thực tế"; root.querySelector("[data-review-stats]").append(satisfaction);
  } catch { root.querySelector("[data-review-stats]").innerHTML = `<div class="admin-review-empty">Chưa tải được thống kê.</div>`; }
}

function renderRows(target) {
  target.innerHTML = rows.length ? rows.map((item) => query.kind === "rating" ? renderRatingRow(item) : renderReviewRow(item)).join("") : `<div class="admin-review-empty">Không có ${query.kind === "rating" ? "lượt chấm sao" : "nhận xét"} phù hợp bộ lọc.</div>`;
}

function renderRatingRow(item) {
  const status = item.ratingStatus || item.status;
  return `<article class="admin-review-card admin-rating-card" data-review-card="${item.id}"><header>${renderPerson(item)}<span class="admin-review-status is-${status}">${status === "published" ? "Đang tính điểm" : "Đã loại khỏi điểm"}</span></header><div class="admin-review-rating">${"★".repeat(item.rating || 0)}${"☆".repeat(5-(item.rating || 0))} <small>${item.rating} sao · ${escapeHtml(formatDate(item.createdAt))}</small></div>${item.comment || item.media?.length ? `<small class="admin-review-linked-note">Đơn hàng này có nhận xét riêng; nội dung được quản lý ở tab Nhận xét.</small>` : `<small class="admin-review-linked-note">Lượt chấm sao độc lập</small>`}<div class="admin-review-actions"><button type="button" class="${status === "published" ? "is-danger" : ""}" data-review-moderate="${item.id}" data-kind="rating" data-status="${status === "published" ? "hidden" : "published"}">${status === "published" ? "Ẩn khỏi xếp hạng" : "Tính lại điểm"}</button></div></article>`;
}

function renderReviewRow(item) {
  const status = item.reviewStatus || item.status;
  return `<article class="admin-review-card" data-review-card="${item.id}"><header>${renderPerson(item)}<span class="admin-review-status is-${status}">${status === "published" ? "Đang hiển thị" : "Đã ẩn"}</span></header>${item.rating == null ? `<span class="admin-review-linked-note">Nhận xét không kèm chấm sao</span>` : `<div class="admin-review-rating">${"★".repeat(item.rating)}${"☆".repeat(5-item.rating)} <small>${item.rating} sao kèm theo</small></div>`}<p class="admin-review-content">${item.comment ? escapeHtml(item.comment) : "(Chia sẻ bằng hình ảnh/video)"}</p>${item.size || item.color ? `<small class="admin-review-variant">Đã mua: ${escapeHtml([item.size,item.color].filter(Boolean).join(" / "))}</small>` : ""}${item.media?.length ? `<div class="admin-review-media">${item.media.map((media) => `<button type="button" data-admin-review-media="${escapeAttr(media.url)}" data-media-type="${media.type}">${media.type === "video" ? "▶ Video" : `<img src="${escapeAttr(media.url)}" loading="lazy" alt="Ảnh nhận xét">`}</button>`).join("")}</div>` : ""}<label class="admin-review-reply-label">Phản hồi của cửa hàng<textarea maxlength="2000" data-review-reply-text="${item.id}" placeholder="Viết phản hồi lịch sự, hữu ích…">${escapeHtml(item.storeReply || "")}</textarea></label><div class="admin-review-actions"><button type="button" data-review-reply="${item.id}">Lưu phản hồi</button><button type="button" class="${status === "published" ? "is-danger" : ""}" data-review-moderate="${item.id}" data-kind="review" data-status="${status === "published" ? "hidden" : "published"}">${status === "published" ? "Ẩn nhận xét" : "Hiển thị nhận xét"}</button></div></article>`;
}

function renderPerson(item) { return `<div class="admin-review-person-wrap"><div class="admin-review-avatar">${item.avatarUrl ? `<img src="${escapeAttr(item.avatarUrl)}" alt="">` : escapeHtml(initials(item.customerName))}</div><div class="admin-review-person"><strong>${escapeHtml(item.customerName || "Khách hàng")}</strong><span>${escapeHtml(item.productName)} · Đơn #${item.orderId}</span></div></div>`; }
function renderPagination(root) { const nav = root.querySelector("[data-review-pagination]"); if (!pagination || pagination.pages < 2) { nav.innerHTML = ""; return; } nav.innerHTML = `<button type="button" data-review-page="${pagination.page-1}" ${pagination.page<=1?"disabled":""}>Trước</button><span>${pagination.page} / ${pagination.pages} · ${pagination.total} bản ghi</span><button type="button" data-review-page="${pagination.page+1}" ${pagination.page>=pagination.pages?"disabled":""}>Tiếp</button>`; }
async function saveReply(root, id) { const value = root.querySelector(`[data-review-reply-text="${CSS.escape(id)}"]`)?.value || ""; try { await apiClient.patch(`/reviews/admin/${encodeURIComponent(id)}/reply`, { reply: value }, { showLoading: false }); notifySuccess("Đã lưu phản hồi."); await reload(root); } catch (error) { notifyError(error.message || "Không lưu được phản hồi."); } }
async function moderateReview(root, id, status, kind) { try { await apiClient.patch(`/reviews/admin/${encodeURIComponent(id)}/moderation`, { status, kind }, { showLoading: false }); notifySuccess(status === "hidden" ? "Đã ẩn nội dung." : "Đã hiển thị nội dung."); await Promise.all([reload(root), loadStats(root)]); } catch (error) { notifyError(error.message || "Không cập nhật được trạng thái."); } }
function showMedia(root, url, type) { const dialog = root.querySelector("[data-admin-review-viewer]"); dialog.querySelector("[data-admin-viewer-content]").innerHTML = type === "video" ? `<video src="${escapeAttr(url)}" controls autoplay preload="metadata"></video>` : `<img src="${escapeAttr(url)}" alt="Ảnh nhận xét phóng to">`; dialog.showModal(); }
function closeViewer(root) { const dialog = root.querySelector("[data-admin-review-viewer]"); dialog.querySelectorAll("video").forEach((video) => video.pause()); dialog.close(); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("vi-VN"); }
function initials(name) { return String(name || "").split(/\s+/).slice(-2).map((part)=>part[0]||"").join("").toUpperCase() || "KH"; }
function escapeHtml(value="") { return String(value).replace(/[&<>"']/g,(char)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]); }
function escapeAttr(value="") { return escapeHtml(value); }
