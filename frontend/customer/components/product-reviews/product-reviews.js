import { customerApi } from "../../assets/js/customer-auth.js?v=20261202-csrf-v5";

const API_BASE = globalThis.FASHION_API_BASE_URL || "https://nl-store.onrender.com/api/v1";
let modalNode = null;

export function createProductReviewsSection(productId) {
  return `<section class="customer-product-reviews" data-product-reviews data-product-id="${escapeAttr(productId)}" aria-labelledby="product-reviews-title">
    <div class="customer-product-reviews-heading"><div><span class="customer-reviews-eyebrow">ĐÁNH GIÁ TỪ KHÁCH HÀNG</span><h2 id="product-reviews-title">Đánh giá sản phẩm</h2></div><div class="customer-review-summary" data-review-summary>Đang tải đánh giá…</div></div>
    <div class="customer-review-write" data-review-write hidden></div>
    <div class="customer-review-dashboard" data-review-dashboard></div>
    <div class="customer-review-filters" role="group" aria-label="Lọc đánh giá" data-review-filters></div>
    <div class="customer-review-list" data-review-list aria-live="polite"><p class="customer-review-empty">Đang tải đánh giá…</p></div>
    <div class="customer-review-pagination" data-review-pagination></div>
    <dialog class="customer-review-media-viewer" data-review-viewer aria-label="Xem media đánh giá"><button type="button" data-viewer-close aria-label="Đóng">×</button><div data-viewer-content></div></dialog>
  </section>`;
}

export async function initProductReviews(root, productId) {
  const section = root.matches?.("[data-product-reviews]") ? root : root.querySelector("[data-product-reviews]");
  if (!section || section.dataset.initialized === "true") return;
  section.dataset.initialized = "true";
  const state = { page: 1, stars: "", media: "" };
  section.addEventListener("click", (event) => {
    const filter = event.target.closest("[data-review-filter]");
    if (filter) { state.page = 1; const value = filter.dataset.reviewFilter; state.stars = /^[1-5]$/.test(value) ? value : ""; state.media = value === "image" || value === "video" ? value : ""; load(); }
    const page = event.target.closest("[data-review-page]");
    if (page) { state.page = Number(page.dataset.reviewPage); load(); }
    const reviewButton = event.target.closest("[data-review-edit]");
    if (reviewButton) openProductReviewDialog({ orderDetailId: reviewButton.dataset.orderDetailId, reviewId: reviewButton.dataset.reviewId || null, rating: reviewButton.dataset.rating, comment: reviewButton.dataset.comment || "", productName: reviewButton.dataset.productName, onSaved: () => { load(); loadEligible(); } }).catch((error) => { const target = section.querySelector("[data-review-write]"); target.hidden = false; target.textContent = error.message || "Không mở được biểu mẫu đánh giá."; });
    const media = event.target.closest("[data-review-media]");
    if (media) openMediaViewer(section, media.dataset.reviewMedia, media.dataset.mediaType);
  });
  await Promise.all([load(), loadEligible()]);

  async function load() {
    const params = new URLSearchParams({ page: String(state.page), limit: "10" });
    if (state.stars) params.set("stars", state.stars);
    if (state.media) params.set("media", state.media);
    const list = section.querySelector("[data-review-list]");
    try {
      const response = await fetch(`${API_BASE}/reviews/products/${encodeURIComponent(productId)}?${params}`);
      if (!response.ok) throw new Error("Không tải được đánh giá.");
      const payload = await response.json(); const data = payload.data || {};
      renderSummary(section, data.summary || { ratingAverage: null, reviewCount: 0, distribution: {} });
      list.innerHTML = (data.reviews || []).length ? data.reviews.map(createReviewCard).join("") : `<div class="customer-review-empty"><strong>Chưa có đánh giá</strong><span>Hãy là người đầu tiên chia sẻ cảm nhận về sản phẩm này.</span></div>`;
      renderFilters(section, state, data.summary?.reviewCount || 0);
      renderPagination(section, data.pagination || { page: 1, pages: 1 });
    } catch { list.innerHTML = `<div class="customer-review-empty">Chưa tải được đánh giá. Vui lòng thử lại sau.</div>`; }
  }

  async function loadEligible() {
    const target = section.querySelector("[data-review-write]");
    try {
      const response = await customerApi(`/reviews/eligible-products/${encodeURIComponent(productId)}`);
      const lines = response?.data?.items || [];
      if (!lines.length) { target.hidden = true; return; }
      target.hidden = false;
      target.innerHTML = `<strong>Bạn đã mua sản phẩm này?</strong><div class="customer-review-purchase-list">${lines.map((line) => `<button type="button" class="customer-review-write-button" data-review-edit data-order-detail-id="${line.orderDetailId}" data-review-id="${line.reviewId || ""}" data-rating="${line.rating || 5}" data-comment="${escapeAttr(line.comment || "")}" data-product-name="${escapeAttr(line.productName)}">${line.eligible ? "★ Đánh giá sản phẩm" : "✓ Đã đánh giá · Chỉnh sửa"}${line.size || line.color ? `<small>${escapeHtml([line.size, line.color].filter(Boolean).join(" · "))}</small>` : ""}</button>`).join("")}</div>`;
    } catch { target.hidden = true; }
  }
}

export async function openProductReviewDialog({ orderDetailId, reviewId = null, rating = 5, comment = "", productName = "Sản phẩm", onSaved = null }) {
  const eligibility = await customerApi(`/reviews/order-items/${encodeURIComponent(orderDetailId)}`);
  const item = eligibility?.data?.item;
  if (!item) throw new Error("Không xác minh được sản phẩm trong đơn hàng.");
  reviewId ||= item.reviewId;
  if (!reviewId && !item.eligible) throw new Error("Đơn hàng chưa đủ điều kiện đánh giá.");
  if (reviewId) { rating = item.rating || rating; comment = item.comment ?? comment; }
  removeModal();
  const dialog = document.createElement("dialog"); dialog.className = "customer-review-editor"; dialog.setAttribute("aria-labelledby", "review-editor-title");
  dialog.innerHTML = `<form method="dialog" data-review-form><header><div><span class="customer-reviews-eyebrow">CHIA SẺ TRẢI NGHIỆM</span><h2 id="review-editor-title">${reviewId ? "Chỉnh sửa đánh giá" : "Đánh giá sản phẩm"}</h2><p>${escapeHtml(productName || item.productName)}</p></div><button type="button" class="customer-review-close" data-review-close aria-label="Đóng">×</button></header>
    <label class="customer-review-field-label">Mức độ hài lòng</label><div class="customer-review-star-picker" role="radiogroup" aria-label="Chọn số sao">${[1,2,3,4,5].map((n) => `<button type="button" role="radio" aria-checked="${Number(rating) === n}" aria-label="${n} sao" data-rating-choice="${n}">★</button>`).join("")}<span data-rating-label>${Number(rating)} / 5 sao</span></div>
    <label class="customer-review-field-label" for="review-comment">Nhận xét <span>(không bắt buộc)</span></label><textarea id="review-comment" name="comment" maxlength="3000" rows="5" placeholder="Chất liệu, kích cỡ, trải nghiệm sử dụng…">${escapeHtml(comment)}</textarea>
    <label class="customer-review-field-label" for="review-media">Ảnh hoặc video thực tế <span>(tối đa 5 ảnh và 1 video)</span></label><input id="review-media" name="media" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple><div class="customer-review-preview" data-review-preview></div><p class="customer-review-editor-note">Ảnh tối đa 5 MB mỗi tấm; video MP4/WebM tối đa 20 MB. Khi chọn media mới, media cũ sẽ được thay thế. Video không tự phát.</p><p class="customer-review-editor-error" data-review-error role="alert"></p>
    <footer>${reviewId ? `<button type="button" class="customer-review-delete" data-review-delete>Xóa đánh giá</button>` : ""}<button type="button" class="customer-review-cancel" data-review-close>Hủy</button><button type="submit" class="customer-review-submit">${reviewId ? "Lưu thay đổi" : "Gửi đánh giá"}</button></footer></form>`;
  document.body.append(dialog); modalNode = dialog; dialog.showModal();
  let selectedRating = Number(rating) || 5; let previewUrls = [];
  const updateStars = () => dialog.querySelectorAll("[data-rating-choice]").forEach((button) => { const active = Number(button.dataset.ratingChoice) <= selectedRating; button.setAttribute("aria-checked", String(Number(button.dataset.ratingChoice) === selectedRating)); button.classList.toggle("is-active", active); });
  updateStars();
  dialog.querySelectorAll("[data-rating-choice]").forEach((button) => button.addEventListener("click", () => { selectedRating = Number(button.dataset.ratingChoice); dialog.querySelector("[data-rating-label]").textContent = `${selectedRating} / 5 sao`; updateStars(); }));
  dialog.querySelectorAll("[data-review-close]").forEach((button) => button.addEventListener("click", removeModal));
  dialog.querySelector("#review-media").addEventListener("change", (event) => {
    previewUrls.forEach(URL.revokeObjectURL); previewUrls = [];
    const files = [...event.target.files]; const images = files.filter((file) => file.type.startsWith("image/")); const videos = files.filter((file) => file.type.startsWith("video/"));
    if (files.length > 6 || images.length > 5 || videos.length > 1) { dialog.querySelector("[data-review-error]").textContent = "Chọn tối đa 5 ảnh và 1 video."; event.target.value = ""; return; }
    dialog.querySelector("[data-review-error]").textContent = "";
    dialog.querySelector("[data-review-preview]").innerHTML = files.map((file) => { const url = URL.createObjectURL(file); previewUrls.push(url); return file.type.startsWith("video/") ? `<video src="${url}" controls preload="metadata"></video>` : `<img src="${url}" alt="Xem trước ảnh">`; }).join("");
  });
  dialog.querySelector("[data-review-form]").addEventListener("submit", async (event) => {
    event.preventDefault(); const submit = dialog.querySelector("[type=submit]"); submit.disabled = true; submit.textContent = "Đang gửi…";
    try {
      const files = [...dialog.querySelector("[name=media]").files]; const form = new FormData(); form.set("rating", String(selectedRating)); form.set("comment", dialog.querySelector("[name=comment]").value.trim());
      if (!reviewId) form.set("orderDetailId", String(orderDetailId)); files.forEach((file) => form.append("media", file));
      await customerApi(reviewId ? `/reviews/${encodeURIComponent(reviewId)}` : "/reviews", { method: reviewId ? "PUT" : "POST", body: form });
      removeModal(); await onSaved?.(); window.dispatchEvent(new CustomEvent("customer:review-saved", { detail: { orderDetailId, reviewId } }));
    } catch (error) { dialog.querySelector("[data-review-error]").textContent = error.message || "Không gửi được đánh giá."; submit.disabled = false; submit.textContent = reviewId ? "Lưu thay đổi" : "Gửi đánh giá"; }
  });
  dialog.querySelector("[data-review-delete]")?.addEventListener("click", async (event) => { if (!window.confirm("Bạn có chắc muốn xóa đánh giá này?")) return; const button = event.currentTarget; button.disabled = true; try { await customerApi(`/reviews/${encodeURIComponent(reviewId)}`, { method: "DELETE" }); removeModal(); await onSaved?.(); window.dispatchEvent(new CustomEvent("customer:review-deleted", { detail: { orderDetailId, reviewId } })); } catch (error) { dialog.querySelector("[data-review-error]").textContent = error.message || "Không xóa được đánh giá."; button.disabled = false; } });
  dialog.addEventListener("click", (event) => { if (event.target === dialog) removeModal(); });
  dialog.addEventListener("close", removeModal, { once: true });
}

function renderSummary(section, summary) {
  const count = Number(summary.reviewCount || 0); const avg = summary.ratingAverage;
  section.querySelector("[data-review-summary]").innerHTML = count ? `<strong>${Number(avg).toFixed(2)}</strong><span class="customer-review-summary-stars">${"★".repeat(Math.round(avg))}${"☆".repeat(5 - Math.round(avg))}</span><small>${count.toLocaleString("vi-VN")} lượt đánh giá</small>` : `<strong>—</strong><small>Chưa có đánh giá</small>`;
  section.querySelector("[data-review-dashboard]").innerHTML = `<div class="customer-review-score">${count ? `<strong>${Number(avg).toFixed(2)}</strong><span>/ 5</span>` : `<strong>—</strong><span>/ 5</span>`}<small>${count ? `${count.toLocaleString("vi-VN")} đánh giá đã xác minh` : "Chưa có đánh giá"}</small></div><div class="customer-review-distribution">${[5,4,3,2,1].map((star) => { const value = Number(summary.distribution?.[star] || 0); const percent = count ? value / count * 100 : 0; return `<div><span>${star} sao</span><span class="customer-review-bar"><i style="width:${percent}%"></i></span><small>${value}</small></div>`; }).join("")}</div>`;
}
function renderFilters(section, state, count) { const filters = [{ label: `Tất cả (${count})`, value: "all" }, ...[5,4,3,2,1].map((star) => ({ label: `${star} sao`, value: String(star) })), { label: "Có hình ảnh", value: "image" }, { label: "Có video", value: "video" }]; section.querySelector("[data-review-filters]").innerHTML = filters.map((item) => `<button type="button" data-review-filter="${item.value}" class="${(item.value === "all" && !state.stars && !state.media) || item.value === state.stars || item.value === state.media ? "is-active" : ""}">${item.label}</button>`).join(""); }
function renderPagination(section, page) { section.querySelector("[data-review-pagination]").innerHTML = Number(page.pages) > 1 ? `<button type="button" data-review-page="${Number(page.page)-1}" ${Number(page.page)<=1?"disabled":""}>Trước</button><span>${page.page} / ${page.pages}</span><button type="button" data-review-page="${Number(page.page)+1}" ${Number(page.page)>=Number(page.pages)?"disabled":""}>Tiếp</button>` : ""; }
function createReviewCard(review) { const date = review.createdAt ? new Date(review.createdAt).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }) : ""; return `<article class="customer-product-review"><header><div class="customer-review-avatar">${review.avatarUrl ? `<img src="${escapeAttr(review.avatarUrl)}" alt="">` : escapeHtml(initials(review.customerName))}</div><div class="customer-review-author"><strong>${escapeHtml(review.customerName || "Khách hàng")}</strong><span>Đã mua hàng${review.size || review.color ? ` · ${escapeHtml([review.size, review.color].filter(Boolean).join(" / "))}` : ""}</span></div><time>${escapeHtml(date)}</time></header><div class="customer-review-stars">${"★".repeat(review.rating)}${"☆".repeat(5-review.rating)}</div>${review.comment ? `<p>${escapeHtml(review.comment)}</p>` : ""}${review.media?.length ? `<div class="customer-review-media">${review.media.map((media) => media.type === "video" ? `<button type="button" data-review-media="${escapeAttr(media.url)}" data-media-type="video" aria-label="Phát video đánh giá"><span>▶</span><small>Video</small></button>` : `<button type="button" data-review-media="${escapeAttr(media.url)}" data-media-type="image"><img src="${escapeAttr(media.url)}" loading="lazy" alt="Ảnh khách hàng chia sẻ"></button>`).join("")}</div>` : ""}${review.storeReply ? `<aside class="customer-review-reply"><strong>Phản hồi từ N&amp;L Store</strong><p>${escapeHtml(review.storeReply)}</p></aside>` : ""}</article>`; }
function openMediaViewer(section, url, type) { const dialog = section.querySelector("[data-review-viewer]"); const content = dialog.querySelector("[data-viewer-content]"); content.innerHTML = type === "video" ? `<video src="${escapeAttr(url)}" controls preload="metadata"></video>` : `<img src="${escapeAttr(url)}" alt="Ảnh đánh giá phóng to">`; dialog.querySelector("[data-viewer-close]").onclick = () => dialog.close(); dialog.showModal(); }
function removeModal() { if (modalNode) { modalNode.querySelectorAll("video").forEach((video) => video.pause()); modalNode.querySelectorAll("img,video").forEach((media) => { if (media.src?.startsWith("blob:")) URL.revokeObjectURL(media.src); }); modalNode.close?.(); modalNode.remove(); modalNode = null; } }
function initials(name = "") { return String(name).trim().split(/\s+/).slice(-2).map((part) => part[0] || "").join("").toUpperCase() || "KH"; }
function escapeHtml(value = "") { return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
function escapeAttr(value = "") { return escapeHtml(value); }
