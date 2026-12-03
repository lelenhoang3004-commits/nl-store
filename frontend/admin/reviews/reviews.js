import { apiClient } from "../services/api/index.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";
import { formatRating } from "../../assets/js/rating-format.js?v=20261203-rating-format-v1";

const query = { page: 1, limit: 15, productId: "", rating: "", status: "", search: "", kind: "rating" };
let rows = []; let pagination = null; let filterTimer = null;

export async function createReviewsPage() {
  return `<section class="admin-reviews-page">
    <header class="admin-reviews-header">
      <div class="admin-reviews-hero-copy">
        <span class="admin-reviews-symbol" aria-hidden="true"><i class="fa-solid fa-star-half-stroke"></i></span>
        <div><p class="admin-reviews-eyebrow">TRẢI NGHIỆM KHÁCH HÀNG <span><i class="fa-solid fa-circle-check"></i> Đơn hàng đã hoàn tất</span></p><h1>Quản lý đánh giá</h1><p>Theo dõi điểm sao, nhận xét và phản hồi của cửa hàng trong cùng một nơi.</p></div>
      </div>
      <button type="button" class="admin-review-refresh" data-reviews-refresh><i class="fa-solid fa-rotate-right" aria-hidden="true"></i><span>Làm mới dữ liệu</span></button>
    </header>
    <div class="admin-review-stats" data-review-stats><div class="admin-review-loading">Đang tải thống kê…</div></div>
    <section class="admin-review-insights" data-review-insights aria-label="Phân bố điểm sao"><div class="admin-review-loading">Đang tải phân bố sao…</div></section>
    <div class="admin-review-tabs" role="tablist" aria-label="Loại nội dung cần quản lý">
      <button type="button" role="tab" data-review-kind="rating" aria-selected="true"><i class="fa-solid fa-star" aria-hidden="true"></i><span>Lượt chấm sao</span><b data-review-tab-count="rating">—</b></button>
      <button type="button" role="tab" data-review-kind="review" aria-selected="false"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i><span>Nhận xét</span><b data-review-tab-count="review">—</b></button>
    </div>
    <form class="admin-review-filters" data-review-filters>
      <div class="admin-review-filter-heading"><div><strong>Lọc danh sách</strong><span>Tìm đúng nội dung cần xem hoặc kiểm duyệt.</span></div><div class="admin-review-filter-actions"><button type="button" class="admin-review-clear" data-review-clear><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Xóa lọc</button><button type="submit" class="admin-review-filter-submit"><i class="fa-solid fa-sliders" aria-hidden="true"></i> Áp dụng lọc</button></div></div>
      <div class="admin-review-filter-fields">
        <label class="admin-review-field is-search"><span><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i> Tìm kiếm</span><input name="search" type="search" placeholder="Sản phẩm, khách hàng, nội dung"></label>
        <label class="admin-review-field"><span><i class="fa-solid fa-box" aria-hidden="true"></i> Mã sản phẩm</span><input name="productId" inputmode="numeric" placeholder="Nhập ID sản phẩm"></label>
        <label class="admin-review-field"><span><i class="fa-solid fa-star" aria-hidden="true"></i> Số sao</span><select name="rating"><option value="">Tất cả số sao</option>${[5,4,3,2,1].map((n)=>`<option value="${n}">${n} sao</option>`).join("")}</select></label>
        <label class="admin-review-field"><span><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> Kiểm duyệt</span><select name="status"><option value="">Tất cả trạng thái</option><option value="published">Đang hiển thị</option><option value="hidden">Đã ẩn</option></select></label>
      </div>
    </form>
    <div class="admin-review-list" data-review-list aria-live="polite"><div class="admin-review-loading">Đang tải dữ liệu…</div></div>
    <nav class="admin-review-pagination" data-review-pagination aria-label="Phân trang đánh giá"></nav>
    <dialog class="admin-review-viewer" data-admin-review-viewer aria-label="Xem ảnh hoặc video đánh giá"><button type="button" class="admin-review-viewer-close" data-admin-viewer-close aria-label="Đóng"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button><div data-admin-viewer-content></div></dialog>
  </section>`;
}

export async function initReviewsPage(root = document) {
  root.querySelector("[data-review-filters]")?.addEventListener("submit", (event) => { event.preventDefault(); applyFilters(root); });
  root.querySelector("[data-review-filters]")?.addEventListener("input", (event) => { if (event.target.name === "search" || event.target.name === "productId") { clearTimeout(filterTimer); filterTimer = setTimeout(() => applyFilters(root), 300); } });
  root.addEventListener("click", async (event) => {
    const kind = event.target.closest("[data-review-kind]");
    if (kind) { query.kind = kind.dataset.reviewKind; query.page = 1; root.querySelectorAll("[data-review-kind]").forEach((tab) => tab.setAttribute("aria-selected", String(tab === kind))); await reload(root); return; }
    if (event.target.closest("[data-reviews-refresh]")) { await Promise.all([reload(root), loadStats(root)]); return; }
    if (event.target.closest("[data-review-clear]")) { root.querySelector("[data-review-filters]")?.reset(); Object.assign(query, { page: 1, productId: "", rating: "", status: "", search: "" }); await reload(root); return; }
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
    const satisfaction = ratingTotal ? Math.round(happy / ratingTotal * 100) : 0;
    const totalReviews = Number(reviews.published || 0); const hiddenReviews = Number(reviews.hidden || 0);
    root.querySelector("[data-review-stats]").innerHTML = `
      <article class="admin-review-stat is-average"><span class="admin-review-stat-icon"><i class="fa-solid fa-star-half-stroke" aria-hidden="true"></i></span><div><span class="admin-review-stat-label">Điểm trung bình thực tế</span><strong class="admin-review-stat-value">${ratings.ratingAverage == null ? "—" : formatRating(ratings.ratingAverage)}<small> / 5</small></strong><span class="admin-review-stat-caption">${Number(ratings.total || 0).toLocaleString("vi-VN")} lượt chấm tất cả</span></div></article>
      <article class="admin-review-stat is-ratings"><span class="admin-review-stat-icon"><i class="fa-solid fa-ranking-star" aria-hidden="true"></i></span><div><span class="admin-review-stat-label">Lượt chấm đang hiển thị</span><strong class="admin-review-stat-value">${ratingTotal.toLocaleString("vi-VN")}</strong><span class="admin-review-stat-caption">Được tính vào điểm sản phẩm</span></div></article>
      <article class="admin-review-stat is-comments"><span class="admin-review-stat-icon"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i></span><div><span class="admin-review-stat-label">Nhận xét đang hiển thị</span><strong class="admin-review-stat-value">${totalReviews.toLocaleString("vi-VN")}</strong><span class="admin-review-stat-caption">${Number(reviews.total || 0).toLocaleString("vi-VN")} nhận xét đã gửi</span></div></article>
      <article class="admin-review-stat is-hidden"><span class="admin-review-stat-icon"><i class="fa-solid fa-eye-slash" aria-hidden="true"></i></span><div><span class="admin-review-stat-label">Nhận xét đã ẩn</span><strong class="admin-review-stat-value">${hiddenReviews.toLocaleString("vi-VN")}</strong><span class="admin-review-stat-caption">Không hiển thị với khách hàng</span></div></article>`;
    const distribution = ratings.distribution || {}; const maxCount = Math.max(1, ...[1,2,3,4,5].map((star) => Number(distribution[star] || 0)));
    root.querySelector("[data-review-insights]").innerHTML = `<div class="admin-review-insight-heading"><div><span class="admin-review-insight-kicker">GÓC NHÌN ĐÁNH GIÁ</span><h2>Phân bố lượt chấm sao</h2><p>${ratingTotal ? `${ratingTotal.toLocaleString("vi-VN")} lượt chấm đã xác minh` : "Chưa có lượt chấm sao thực tế"}</p></div><div class="admin-review-satisfaction-badge"><span class="admin-review-satisfaction-ring" style="--satisfaction:${satisfaction}%"><strong>${ratingTotal ? `${satisfaction}%` : "—"}</strong></span><span><b>Hài lòng</b><small>${ratingTotal ? "Chấm 4–5 sao" : "Chưa có dữ liệu"}</small></span></div></div><div class="admin-review-distribution">${[5,4,3,2,1].map((star) => { const count = Number(distribution[star] || 0); const percent = count ? Math.max(5, count / maxCount * 100) : 0; return `<div class="admin-review-distribution-row"><span class="admin-review-distribution-label">${star} sao</span><span class="admin-review-distribution-track"><i style="width:${percent}%"></i></span><b>${count.toLocaleString("vi-VN")}</b></div>`; }).join("")}</div>`;
    root.querySelector('[data-review-tab-count="rating"]')?.replaceChildren(document.createTextNode(Number(ratings.total || 0).toLocaleString("vi-VN")));
    root.querySelector('[data-review-tab-count="review"]')?.replaceChildren(document.createTextNode(Number(reviews.total || 0).toLocaleString("vi-VN")));
  } catch { root.querySelector("[data-review-stats]").innerHTML = `<div class="admin-review-empty">Chưa tải được thống kê.</div>`; root.querySelector("[data-review-insights]").innerHTML = `<div class="admin-review-empty">Chưa tải được phân bố sao.</div>`; }
}

function renderRows(target) {
  target.innerHTML = rows.length ? rows.map((item) => query.kind === "rating" ? renderRatingRow(item) : renderReviewRow(item)).join("") : `<div class="admin-review-empty"><span class="admin-review-empty-icon"><i class="fa-solid ${query.kind === "rating" ? "fa-star" : "fa-comment-dots"}" aria-hidden="true"></i></span><strong>Chưa có ${query.kind === "rating" ? "lượt chấm sao" : "nhận xét"} phù hợp</strong><span>Thử đổi từ khóa hoặc bộ lọc để xem thêm kết quả.</span></div>`;
}

function renderRatingRow(item) {
  const status = item.ratingStatus || item.status;
  const date = formatDate(item.createdAt);
  return `<article class="admin-review-card admin-rating-card" data-review-card="${item.id}">
    <header class="admin-review-card-header">${renderPerson(item)}${renderStatus(status, status === "published" ? "Đang tính vào điểm" : "Đã ẩn khỏi điểm")}</header>
    <div class="admin-review-rating-surface"><span class="admin-review-stars" aria-label="${Number(item.rating) || 0} trên 5 sao">${"★".repeat(item.rating || 0)}${"☆".repeat(5-(item.rating || 0))}</span><div class="admin-review-rating-copy"><strong>${item.rating} sao</strong><span>Đã chấm ${escapeHtml(date)}</span></div><span class="admin-review-rating-stamp"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Đã mua hàng</span></div>
    ${item.size || item.color ? `<small class="admin-review-variant"><i class="fa-solid fa-shirt" aria-hidden="true"></i> Đã mua: ${escapeHtml([item.size,item.color].filter(Boolean).join(" / "))}</small>` : ""}
    <div class="admin-review-linked-note"><i class="fa-solid fa-link" aria-hidden="true"></i><span>${item.comment || item.media?.length ? "Đơn hàng này có nhận xét riêng; quản lý nội dung tại tab Nhận xét." : "Lượt chấm sao độc lập, không kèm nhận xét."}</span></div>
    <footer class="admin-review-actions"><span class="admin-review-action-hint">${status === "published" ? "Điểm này đang góp vào trung bình sản phẩm." : "Điểm đang tạm loại khỏi trung bình."}</span><button type="button" class="admin-review-action-button ${status === "published" ? "is-danger" : "is-primary"}" data-review-moderate="${item.id}" data-kind="rating" data-status="${status === "published" ? "hidden" : "published"}"><i class="fa-solid ${status === "published" ? "fa-eye-slash" : "fa-chart-line"}" aria-hidden="true"></i>${status === "published" ? "Ẩn khỏi xếp hạng" : "Tính lại điểm"}</button></footer>
  </article>`;
}

function renderReviewRow(item) {
  const status = item.reviewStatus || item.status;
  const media = item.media || [];
  return `<article class="admin-review-card admin-written-review-card" data-review-card="${item.id}">
    <header class="admin-review-card-header">${renderPerson(item)}${renderStatus(status, status === "published" ? "Đang hiển thị" : "Đã ẩn")}</header>
    ${item.rating == null ? `<span class="admin-review-no-rating"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i> Nhận xét không kèm chấm sao</span>` : `<div class="admin-review-rating-inline"><span class="admin-review-stars" aria-label="${Number(item.rating)} trên 5 sao">${"★".repeat(item.rating)}${"☆".repeat(5-item.rating)}</span><small>${item.rating} sao kèm theo</small></div>`}
    <div class="admin-review-content-wrap"><span class="admin-review-content-label">NỘI DUNG NHẬN XÉT</span><p class="admin-review-content">${item.comment ? escapeHtml(item.comment) : "Khách hàng chia sẻ hình ảnh hoặc video."}</p></div>
    ${item.size || item.color ? `<small class="admin-review-variant"><i class="fa-solid fa-shirt" aria-hidden="true"></i> Đã mua: ${escapeHtml([item.size,item.color].filter(Boolean).join(" / "))}</small>` : ""}
    ${media.length ? `<div class="admin-review-media-block"><div class="admin-review-media-heading"><strong>Ảnh và video đính kèm</strong><span>${media.length} tệp</span></div><div class="admin-review-media">${media.map((file) => `<button class="admin-review-media-tile ${file.type === "video" ? "is-video" : "is-image"}" type="button" data-admin-review-media="${escapeAttr(file.url)}" data-media-type="${file.type}" aria-label="${file.type === "video" ? "Phát video nhận xét" : "Phóng to ảnh nhận xét"}">${file.type === "video" ? `<span class="admin-review-video-play"><i class="fa-solid fa-play" aria-hidden="true"></i></span><span class="admin-review-video-label">VIDEO</span>` : `<img src="${escapeAttr(file.url)}" loading="lazy" alt="Ảnh nhận xét">`}</button>`).join("")}</div></div>` : ""}
    <label class="admin-review-reply-label"><span><i class="fa-solid fa-reply" aria-hidden="true"></i> Phản hồi của cửa hàng</span><textarea maxlength="2000" data-review-reply-text="${item.id}" placeholder="Viết phản hồi lịch sự, hữu ích…">${escapeHtml(item.storeReply || "")}</textarea><small>Tối đa 2.000 ký tự. Phản hồi sẽ hiển thị cùng nhận xét.</small></label>
    <footer class="admin-review-actions"><span class="admin-review-action-hint">${status === "published" ? "Nhận xét đang hiển thị công khai." : "Nhận xét hiện được ẩn khỏi trang sản phẩm."}</span><div><button type="button" class="admin-review-action-button is-primary" data-review-reply="${item.id}"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Lưu phản hồi</button><button type="button" class="admin-review-action-button ${status === "published" ? "is-danger" : "is-secondary"}" data-review-moderate="${item.id}" data-kind="review" data-status="${status === "published" ? "hidden" : "published"}"><i class="fa-solid ${status === "published" ? "fa-eye-slash" : "fa-eye"}" aria-hidden="true"></i>${status === "published" ? "Ẩn nhận xét" : "Hiển thị nhận xét"}</button></div></footer>
  </article>`;
}

function renderPerson(item) { return `<div class="admin-review-person-wrap"><div class="admin-review-avatar">${item.avatarUrl ? `<img src="${escapeAttr(item.avatarUrl)}" alt="">` : `<span>${escapeHtml(initials(item.customerName))}</span>`}</div><div class="admin-review-person"><strong>${escapeHtml(item.customerName || "Khách hàng")}</strong><span><i class="fa-solid fa-box-open" aria-hidden="true"></i> ${escapeHtml(item.productName || "Sản phẩm")}</span><small><i class="fa-solid fa-bag-shopping" aria-hidden="true"></i> Đơn hàng #${escapeHtml(item.orderId)}</small></div></div>`; }
function renderStatus(status, label) { return `<span class="admin-review-status is-${status}"><i class="fa-solid ${status === "published" ? "fa-circle-check" : "fa-eye-slash"}" aria-hidden="true"></i>${label}</span>`; }
function renderPagination(root) { const nav = root.querySelector("[data-review-pagination]"); if (!pagination || pagination.pages < 2) { nav.innerHTML = ""; return; } nav.innerHTML = `<button type="button" class="admin-review-page-button" data-review-page="${pagination.page-1}" ${pagination.page<=1?"disabled":""}><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Trước</button><span>Trang <strong>${pagination.page}</strong> / ${pagination.pages}<small>${Number(pagination.total).toLocaleString("vi-VN")} bản ghi</small></span><button type="button" class="admin-review-page-button" data-review-page="${pagination.page+1}" ${pagination.page>=pagination.pages?"disabled":""}>Tiếp <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>`; }
async function saveReply(root, id) { const value = root.querySelector(`[data-review-reply-text="${CSS.escape(id)}"]`)?.value || ""; try { await apiClient.patch(`/reviews/admin/${encodeURIComponent(id)}/reply`, { reply: value }, { showLoading: false }); notifySuccess("Đã lưu phản hồi."); await reload(root); } catch (error) { notifyError(error.message || "Không lưu được phản hồi."); } }
async function moderateReview(root, id, status, kind) { try { await apiClient.patch(`/reviews/admin/${encodeURIComponent(id)}/moderation`, { status, kind }, { showLoading: false }); notifySuccess(status === "hidden" ? "Đã ẩn nội dung." : "Đã hiển thị nội dung."); await Promise.all([reload(root), loadStats(root)]); } catch (error) { notifyError(error.message || "Không cập nhật được trạng thái."); } }
function showMedia(root, url, type) { const dialog = root.querySelector("[data-admin-review-viewer]"); dialog.querySelector("[data-admin-viewer-content]").innerHTML = type === "video" ? `<video src="${escapeAttr(url)}" controls autoplay playsinline preload="metadata"></video>` : `<img src="${escapeAttr(url)}" alt="Ảnh nhận xét phóng to">`; dialog.showModal(); }
function closeViewer(root) { const dialog = root.querySelector("[data-admin-review-viewer]"); dialog.querySelectorAll("video").forEach((video) => video.pause()); dialog.close(); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("vi-VN"); }
function initials(name) { return String(name || "").split(/\s+/).slice(-2).map((part)=>part[0]||"").join("").toUpperCase() || "KH"; }
function escapeHtml(value="") { return String(value).replace(/[&<>"']/g,(char)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]); }
function escapeAttr(value="") { return escapeHtml(value); }
