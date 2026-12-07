import { customerApi } from "../../assets/js/customer-auth.js?v=20261207-customer-session-v1";
import { formatRating } from "../../../assets/js/rating-format.js?v=20261203-rating-format-v1";

const API_BASE = globalThis.FASHION_API_BASE_URL || "https://nl-store.onrender.com/api/v1";
let modalNode = null;

export function createProductReviewsSection(productId) {
  return `<section class="customer-product-reviews" data-product-reviews data-product-id="${escapeAttr(productId)}" aria-labelledby="product-reviews-title">
    <header class="customer-product-reviews-heading"><div><span class="customer-reviews-eyebrow">TRẢI NGHIỆM TỪ KHÁCH HÀNG</span><h2 id="product-reviews-title">Đánh giá sản phẩm</h2></div><p>Chỉ khách đã mua và nhận hàng mới có thể chấm sao hoặc nhận xét.</p></header>
    <section class="customer-rating-panel" aria-labelledby="product-rating-title">
      <div class="customer-rating-panel-heading"><div><span class="customer-reviews-eyebrow">PHẦN 01 · XẾP HẠNG</span><h3 id="product-rating-title">Điểm xếp hạng</h3></div><div class="customer-review-summary" data-review-summary>Đang tải điểm xếp hạng…</div></div>
      <div class="customer-review-dashboard" data-review-dashboard></div>
      <div class="customer-review-write" data-review-write hidden></div>
    </section>
    <section class="customer-comment-panel" aria-labelledby="product-comment-title">
      <div class="customer-comment-panel-heading"><div><span class="customer-reviews-eyebrow">PHẦN 02 · CHIA SẺ TRẢI NGHIỆM</span><h3 id="product-comment-title">Nhận xét sản phẩm</h3></div><span data-review-count-label>Đang tải…</span></div>
      <div class="customer-review-filters" role="group" aria-label="Lọc nhận xét" data-review-filters></div>
      <div class="customer-review-list" data-review-list aria-live="polite"><p class="customer-review-empty">Đang tải nhận xét…</p></div>
      <div class="customer-review-pagination" data-review-pagination></div>
    </section>
    <dialog class="customer-review-media-viewer" data-review-viewer aria-label="Xem media nhận xét"><button type="button" data-viewer-close aria-label="Đóng">×</button><div data-viewer-content></div></dialog>
  </section>`;
}

export async function initProductReviews(root, productId) {
  const section = root.matches?.("[data-product-reviews]") ? root : root.querySelector("[data-product-reviews]");
  if (!section || section.dataset.initialized === "true") return;
  section.dataset.initialized = "true";
  const state = { page: 1, filter: "all", requestId: 0 };
  section.addEventListener("click", async (event) => {
    const filter = event.target.closest("[data-review-filter]");
    if (filter) { state.page = 1; state.filter = filter.dataset.reviewFilter; await load(); return; }
    const page = event.target.closest("[data-review-page]");
    if (page) { state.page = Number(page.dataset.reviewPage); await load(); return; }
    const star = event.target.closest("[data-rate-star]");
    if (star) { selectRating(star); return; }
    const rateButton = event.target.closest("[data-submit-rating]");
    if (rateButton) { await submitRating(section, rateButton, load, loadEligible); return; }
    const reviewButton = event.target.closest("[data-review-edit]");
    if (reviewButton) {
      try {
        await openProductReviewDialog({ orderDetailId: reviewButton.dataset.orderDetailId, reviewId: reviewButton.dataset.reviewId || null, hasReview: reviewButton.dataset.hasReview === "true", comment: reviewButton.dataset.comment || "", productName: reviewButton.dataset.productName, onSaved: () => Promise.all([load(), loadEligible()]) });
      } catch (error) { showEligibilityError(section, error); }
      return;
    }
    const media = event.target.closest("[data-review-media]");
    if (media) openMediaViewer(section, media.dataset.reviewMedia, media.dataset.mediaType);
  });
  section.querySelector("[data-viewer-close]")?.addEventListener("click", () => closeMediaViewer(section));
  await Promise.all([load(), loadEligible()]);

  async function load() {
    const requestId = ++state.requestId;
    const params = new URLSearchParams({ page: String(state.page), limit: "10", filter: state.filter });
    const list = section.querySelector("[data-review-list]");
    try {
      const response = await fetch(`${API_BASE}/reviews/products/${encodeURIComponent(productId)}?${params}`);
      if (!response.ok) throw new Error("Không tải được nhận xét sản phẩm.");
      const payload = await response.json();
      if (requestId !== state.requestId) return;
      const data = payload.data || {};
      const summary = data.summary || { ratingAverage: null, ratingCount: 0, reviewCount: 0, distribution: {} };
      renderSummary(section, summary);
      const rows = data.reviews || [];
      list.innerHTML = rows.length ? rows.map(createReviewCard).join("") : `<div class="customer-review-empty"><span class="customer-review-empty-icon">✧</span><strong>Chưa có nhận xét</strong><span>Hãy là người đầu tiên chia sẻ trải nghiệm thật về sản phẩm này.</span></div>`;
      section.querySelector("[data-review-count-label]").textContent = `${Number(summary.reviewCount || 0).toLocaleString("vi-VN")} nhận xét đã xác minh`;
      renderFilters(section, state, Number(summary.reviewCount || 0));
      renderPagination(section, data.pagination || { page: 1, pages: 1, total: 0 });
    } catch (error) {
      if (requestId !== state.requestId) return;
      list.innerHTML = `<div class="customer-review-empty">${escapeHtml(error.message || "Chưa tải được nhận xét. Vui lòng thử lại sau.")}</div>`;
    }
  }

  async function loadEligible() {
    const target = section.querySelector("[data-review-write]");
    try {
      const response = await customerApi(`/reviews/eligible-products/${encodeURIComponent(productId)}`);
      const lines = response?.data?.items || [];
      if (!lines.length) { target.hidden = true; return; }
      target.hidden = false;
      target.innerHTML = `<div class="customer-review-write-intro"><strong>Bạn đã mua sản phẩm này?</strong></div><div class="customer-review-purchase-list">${lines.map(createPurchaseRatingCard).join("")}</div>`;
    } catch { target.hidden = true; }
  }
}

export async function openProductReviewDialog({ orderDetailId, reviewId = null, hasReview = false, comment = "", productName = "Sản phẩm", onSaved = null }) {
  const eligibility = await customerApi(`/reviews/order-items/${encodeURIComponent(orderDetailId)}`);
  const item = eligibility?.data?.item;
  if (!item) throw new Error("Không xác minh được sản phẩm trong đơn hàng.");
  reviewId ||= item.reviewId;
  if (!item.canReview && !item.eligible) throw new Error("Bạn chỉ có thể nhận xét sau khi đơn hàng hoàn tất.");
  hasReview = item.hasReview ?? hasReview;
  comment = item.comment ?? comment;
  removeModal();
  const dialog = document.createElement("dialog");
  dialog.className = "customer-review-editor";
  dialog.setAttribute("aria-labelledby", "review-editor-title");
  dialog.innerHTML = `<form method="dialog" data-review-form><header><div><span class="customer-reviews-eyebrow">CHIA SẺ TRẢI NGHIỆM</span><h2 id="review-editor-title">${hasReview ? "Chỉnh sửa nhận xét" : "Viết nhận xét"}</h2><p>${escapeHtml(productName || item.productName)}</p></div><button type="button" class="customer-review-close" data-review-close aria-label="Đóng">×</button></header>
    <p class="customer-review-editor-note customer-review-independence-note">Nhận xét không bắt buộc kèm điểm sao. Bạn có thể chỉ viết, đăng ảnh hoặc video.</p>
    <label class="customer-review-field-label" for="review-comment">Nội dung nhận xét <span>(không bắt buộc nếu có media)</span></label><textarea id="review-comment" name="comment" maxlength="3000" rows="5" placeholder="Chất liệu, kích cỡ, trải nghiệm sử dụng…">${escapeHtml(comment || "")}</textarea>
    <label class="customer-review-field-label" for="review-media">Ảnh hoặc video <span>(tối đa 5 ảnh và 1 video)</span></label><input id="review-media" name="media" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple><div class="customer-review-preview" data-review-preview></div><p class="customer-review-editor-note">Ảnh tối đa 5 MB mỗi tấm; video MP4/WebM tối đa 20 MB. Khi chọn media mới, media cũ sẽ được thay thế. Video không tự phát.</p><p class="customer-review-editor-error" data-review-error role="alert"></p>
    <footer>${hasReview ? `<button type="button" class="customer-review-delete" data-review-delete>Xóa nhận xét</button>` : ""}<button type="button" class="customer-review-cancel" data-review-close>Hủy</button><button type="submit" class="customer-review-submit">${hasReview ? "Lưu nhận xét" : "Gửi nhận xét"}</button></footer></form>`;
  document.body.append(dialog); modalNode = dialog; dialog.showModal();
  let previewUrls = [];
  dialog.querySelectorAll("[data-review-close]").forEach((button) => button.addEventListener("click", removeModal));
  dialog.querySelector("#review-media").addEventListener("change", (event) => {
    previewUrls.forEach(URL.revokeObjectURL); previewUrls = [];
    const files = [...event.target.files]; const images = files.filter((file) => file.type.startsWith("image/")); const videos = files.filter((file) => file.type.startsWith("video/"));
    if (files.length > 6 || images.length > 5 || videos.length > 1) { dialog.querySelector("[data-review-error]").textContent = "Chọn tối đa 5 ảnh và 1 video."; event.target.value = ""; return; }
    dialog.querySelector("[data-review-error]").textContent = "";
    dialog.querySelector("[data-review-preview]").innerHTML = files.map((file) => { const url = URL.createObjectURL(file); previewUrls.push(url); return file.type.startsWith("video/") ? `<video src="${escapeAttr(url)}" controls preload="metadata"></video>` : `<img src="${escapeAttr(url)}" alt="Xem trước ảnh">`; }).join("");
  });
  dialog.querySelector("[data-review-form]").addEventListener("submit", async (event) => {
    event.preventDefault(); const submit = dialog.querySelector("[type=submit]"); submit.disabled = true; submit.textContent = "Đang gửi…";
    try {
      const files = [...dialog.querySelector("[name=media]").files]; const form = new FormData(); form.set("orderDetailId", String(orderDetailId)); form.set("comment", dialog.querySelector("[name=comment]").value.trim()); files.forEach((file) => form.append("media", file));
      await customerApi(hasReview && reviewId ? `/reviews/${encodeURIComponent(reviewId)}/comment` : "/reviews/comments", { method: hasReview && reviewId ? "PUT" : "POST", body: form });
      removeModal(); await onSaved?.(); window.dispatchEvent(new CustomEvent("customer:review-saved", { detail: { orderDetailId, reviewId } }));
    } catch (error) { dialog.querySelector("[data-review-error]").textContent = error.message || "Không gửi được nhận xét."; submit.disabled = false; submit.textContent = hasReview ? "Lưu nhận xét" : "Gửi nhận xét"; }
  });
  dialog.querySelector("[data-review-delete]")?.addEventListener("click", async (event) => {
    if (!window.confirm("Bạn có chắc muốn xóa nhận xét này? Lượt chấm sao sẽ được giữ nguyên.")) return;
    const button = event.currentTarget; button.disabled = true;
    try { await customerApi(`/reviews/${encodeURIComponent(reviewId)}/comment`, { method: "DELETE" }); removeModal(); await onSaved?.(); window.dispatchEvent(new CustomEvent("customer:review-deleted", { detail: { orderDetailId, reviewId } })); }
    catch (error) { dialog.querySelector("[data-review-error]").textContent = error.message || "Không xóa được nhận xét."; button.disabled = false; }
  });
  dialog.addEventListener("click", (event) => { if (event.target === dialog) removeModal(); });
  dialog.addEventListener("close", removeModal, { once: true });
}

function createPurchaseRatingCard(line) {
  const selected = Number(line.rating || 0);
  return `<article class="customer-review-purchase-card" data-purchase-card="${Number(line.orderDetailId)}" data-review-id="${line.reviewId || ""}">
    <div class="customer-review-purchase-meta"><strong>${escapeHtml(line.productName || "Sản phẩm đã mua")}</strong><small>${escapeHtml([line.size, line.color].filter(Boolean).join(" · ") || "Đơn hàng đã hoàn tất")}</small></div>
    <div class="customer-review-purchase-actions"><div class="customer-review-inline-rating" role="radiogroup" aria-label="Chấm sao cho ${escapeAttr(line.productName || "sản phẩm")}" data-rating-group data-order-detail-id="${Number(line.orderDetailId)}" data-selected-rating="${selected}">${[1,2,3,4,5].map((star) => `<button type="button" role="radio" aria-label="${star} sao" aria-checked="${selected === star}" data-rate-star="${star}" class="${selected >= star ? "is-active" : ""}">★</button>`).join("")}</div><button type="button" class="customer-review-rate-button" data-submit-rating data-order-detail-id="${Number(line.orderDetailId)}" data-review-id="${line.reviewId || ""}" ${selected ? "" : "disabled"}>${selected ? `Lưu ${selected} sao` : "Chọn số sao"}</button><button type="button" class="customer-review-write-button" data-review-edit data-order-detail-id="${Number(line.orderDetailId)}" data-review-id="${line.reviewId || ""}" data-has-review="${line.hasReview ? "true" : "false"}" data-comment="${escapeAttr(line.comment || "")}" data-product-name="${escapeAttr(line.productName)}">${line.hasReview ? "Chỉnh sửa nhận xét" : "+ Viết nhận xét"}</button></div>
  </article>`;
}

function selectRating(button) {
  const group = button.closest("[data-rating-group]"); const value = Number(button.dataset.rateStar);
  group.dataset.selectedRating = String(value);
  group.querySelectorAll("[data-rate-star]").forEach((star) => { const active = Number(star.dataset.rateStar) <= value; star.classList.toggle("is-active", active); star.setAttribute("aria-checked", String(Number(star.dataset.rateStar) === value)); });
  const card = button.closest("[data-purchase-card]"); const submit = card.querySelector("[data-submit-rating]"); submit.disabled = false; submit.textContent = `Lưu ${value} sao`;
}

async function submitRating(section, button, reload, reloadEligible) {
  const card = button.closest("[data-purchase-card]"); const group = card.querySelector("[data-rating-group]"); const rating = Number(group.dataset.selectedRating);
  if (rating < 1 || rating > 5) return;
  button.disabled = true; const previous = button.textContent; button.textContent = "Đang lưu…";
  try {
    const reviewId = button.dataset.reviewId;
    await customerApi(reviewId ? `/reviews/${encodeURIComponent(reviewId)}/rating` : "/reviews/ratings", { method: reviewId ? "PUT" : "POST", body: reviewId ? { rating } : { orderDetailId: Number(button.dataset.orderDetailId), rating } });
    await Promise.all([reload(), reloadEligible()]);
    window.dispatchEvent(new CustomEvent("customer:rating-saved", { detail: { orderDetailId: button.dataset.orderDetailId, rating } }));
  } catch (error) { button.disabled = false; button.textContent = previous; showEligibilityError(section, error); }
}

function renderSummary(section, summary) {
  const ratingCount = Number(summary.ratingCount || 0); const average = ratingCount ? Number(summary.ratingAverage) : 5;
  const ratingLabel = ratingCount ? `${ratingCount.toLocaleString("vi-VN")} lượt chấm sao` : "Chưa có lượt chấm thật";
  section.querySelector("[data-review-summary]").innerHTML = `<strong>${formatRating(average)}</strong><span class="customer-review-summary-stars" aria-hidden="true">${"★".repeat(Math.round(average))}${"☆".repeat(5-Math.round(average))}</span><small>${ratingLabel}</small>`;
  section.querySelector("[data-review-dashboard]").innerHTML = `<div class="customer-review-score"><strong>${formatRating(average)}</strong><span>/ 5</span><small>${ratingCount ? `${ratingCount.toLocaleString("vi-VN")} lượt chấm sao đã xác minh` : "Chưa có lượt chấm sao thực tế"}</small></div><div class="customer-review-distribution">${[5,4,3,2,1].map((star) => { const value = Number(summary.distribution?.[star] || 0); const percent = ratingCount ? value / ratingCount * 100 : 0; return `<div><span>${star} sao</span><span class="customer-review-bar"><i style="width:${percent}%"></i></span><small>${value}</small></div>`; }).join("")}</div>`;
  const detailSummary = document.querySelector("[data-product-detail-rating]");
  if (detailSummary) { detailSummary.classList.toggle("is-default", ratingCount === 0); detailSummary.innerHTML = `<span aria-hidden="true">${"★".repeat(Math.round(average))}${"☆".repeat(5-Math.round(average))}</span><strong>${formatRating(average)}</strong><small>${ratingCount ? `${ratingCount.toLocaleString("vi-VN")} lượt chấm` : "Chưa có lượt chấm"}</small>`; }
}

function renderFilters(section, state, count) {
  const filters = [{ label: `Tất cả (${count})`, value: "all" }, { label: "Có bình luận", value: "comment" }, { label: "Có hình ảnh", value: "image" }, { label: "Có video", value: "video" }];
  section.querySelector("[data-review-filters]").innerHTML = filters.map((item) => `<button type="button" data-review-filter="${item.value}" class="${item.value === state.filter ? "is-active" : ""}" aria-pressed="${item.value === state.filter}">${item.label}</button>`).join("");
}

function renderPagination(section, page) {
  section.querySelector("[data-review-pagination]").innerHTML = Number(page.pages) > 1 ? `<button type="button" data-review-page="${Number(page.page)-1}" ${Number(page.page)<=1?"disabled":""}>Trước</button><span>${page.page} / ${page.pages} · ${Number(page.total || 0).toLocaleString("vi-VN")}</span><button type="button" data-review-page="${Number(page.page)+1}" ${Number(page.page)>=Number(page.pages)?"disabled":""}>Tiếp</button>` : "";
}

function createReviewCard(review) {
  const date = review.createdAt ? new Date(review.createdAt).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
  return `<article class="customer-product-review"><header><div class="customer-review-avatar">${review.avatarUrl ? `<img src="${escapeAttr(review.avatarUrl)}" alt="">` : escapeHtml(initials(review.customerName))}</div><div class="customer-review-author"><strong>${escapeHtml(review.customerName || "Khách hàng")}</strong><span>Đã mua hàng${review.size || review.color ? ` · ${escapeHtml([review.size, review.color].filter(Boolean).join(" / "))}` : ""}</span></div><time>${escapeHtml(date)}</time></header>${review.rating != null ? `<div class="customer-review-stars" aria-label="${Number(review.rating)} sao">${"★".repeat(Number(review.rating))}${"☆".repeat(5-Number(review.rating))}</div>` : `<span class="customer-review-no-rating">Nhận xét không kèm chấm sao</span>`}${review.comment ? `<p>${escapeHtml(review.comment)}</p>` : ""}${review.media?.length ? `<div class="customer-review-media">${review.media.map((media) => media.type === "video" ? `<button type="button" data-review-media="${escapeAttr(media.url)}" data-media-type="video" aria-label="Phát video nhận xét"><span>▶</span><small>Video</small></button>` : `<button type="button" data-review-media="${escapeAttr(media.url)}" data-media-type="image"><img src="${escapeAttr(media.url)}" loading="lazy" alt="Ảnh khách hàng chia sẻ"></button>`).join("")}</div>` : ""}${review.storeReply ? `<aside class="customer-review-reply"><strong>Phản hồi từ N&amp;L Store</strong><p>${escapeHtml(review.storeReply)}</p></aside>` : ""}</article>`;
}

function openMediaViewer(section, url, type) {
  const dialog = section.querySelector("[data-review-viewer]"); const content = dialog.querySelector("[data-viewer-content]");
  content.innerHTML = type === "video" ? `<video src="${escapeAttr(url)}" controls autoplay preload="metadata"></video>` : `<img src="${escapeAttr(url)}" alt="Ảnh nhận xét phóng to">`;
  dialog.showModal();
}

function closeMediaViewer(section) {
  const dialog = section.querySelector("[data-review-viewer]"); dialog.querySelectorAll("video").forEach((video) => video.pause()); dialog.close(); dialog.querySelector("[data-viewer-content]").replaceChildren();
}

function showEligibilityError(section, error) {
  let target = section.querySelector("[data-review-action-error]");
  if (!target) { target = document.createElement("p"); target.className = "customer-review-action-error"; target.dataset.reviewActionError = "true"; target.setAttribute("role", "alert"); section.querySelector("[data-review-write]").prepend(target); }
  section.querySelector("[data-review-write]").hidden = false; target.textContent = error.message || "Không thực hiện được thao tác đánh giá.";
}

function removeModal() {
  if (!modalNode) return;
  modalNode.querySelectorAll("video").forEach((video) => video.pause());
  modalNode.querySelectorAll("img,video").forEach((media) => { if (media.src?.startsWith("blob:")) URL.revokeObjectURL(media.src); });
  modalNode.close?.(); modalNode.remove(); modalNode = null;
}

function initials(name = "") { return String(name).trim().split(/\s+/).slice(-2).map((part) => part[0] || "").join("").toUpperCase() || "KH"; }
function escapeHtml(value = "") { return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
function escapeAttr(value = "") { return escapeHtml(value); }
