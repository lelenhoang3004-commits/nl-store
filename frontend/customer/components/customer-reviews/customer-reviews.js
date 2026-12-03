import { initVisibleMarquee } from "../visible-marquee.js";

const API_BASE_URL = globalThis.FASHION_API_BASE_URL || "https://nl-store.onrender.com/api/v1";

export function createCustomerReviewsSection(options = {}) {
  const title = options.title || "Đánh giá từ khách hàng";
  const description = options.description || "Chia sẻ thực tế từ khách hàng đã mua sản phẩm tại N&L Store.";
  return `<section class="customer-reviews-section" data-customer-reviews-section data-reveal>
    <div class="section-heading customer-reviews-heading"><div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></div></div>
    <div class="customer-reviews-slider" data-customer-reviews-slider><div class="customer-reviews-track" data-customer-reviews-track><div class="customer-review-empty">Đang tải đánh giá…</div></div></div>
  </section>`;
}

export async function initCustomerReviewsSection(root = document) {
  const section = root.querySelector("[data-customer-reviews-section]");
  const slider = section?.querySelector("[data-customer-reviews-slider]");
  const track = section?.querySelector("[data-customer-reviews-track]");
  if (!section || !slider || !track || section.dataset.loaded === "true") return;
  section.dataset.loaded = "true";
  try {
    const response = await fetch(`${API_BASE_URL}/reviews/recent?limit=8`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error("Review list unavailable");
    const payload = await response.json(); const reviews = payload?.data?.reviews || [];
    if (!reviews.length) { track.innerHTML = `<div class="customer-review-empty">Chưa có đánh giá từ khách hàng.</div>`; slider.classList.add("is-empty"); return; }
    const cards = reviews.map(createReviewCard).join("");
    track.innerHTML = `${cards}${cards}`;
    initVisibleMarquee({ slider, track, speed: 0.35 });
  } catch { track.innerHTML = `<div class="customer-review-empty">Chưa có đánh giá từ khách hàng.</div>`; slider.classList.add("is-empty"); }
}

function createReviewCard(review) {
  const rating = review.rating == null ? null : Math.max(1, Math.min(5, Number(review.rating) || 1));
  const name = review.customerName || "Khách hàng";
  const date = review.createdAt ? new Date(review.createdAt).toLocaleDateString("vi-VN", { day: "2-digit", month: "short", year: "numeric" }) : "";
  const ratingMarkup = rating == null ? `<small class="customer-review-no-rating">Nhận xét không kèm chấm sao</small>` : `<div class="customer-review-stars" aria-label="Đánh giá ${rating} trên 5">${"★".repeat(rating)}${"☆".repeat(5-rating)}</div>`;
  return `<article class="customer-review-card"><div class="customer-review-top"><div class="customer-review-avatar">${escapeHtml(initials(name))}</div><div><h3>${escapeHtml(name)}</h3><p>Đã mua hàng${date ? ` · ${escapeHtml(date)}` : ""}</p></div></div>${ratingMarkup}<p class="customer-review-content">${escapeHtml(review.comment || "")}</p><a class="customer-review-product-link" href="#product-detail/${encodeURIComponent(review.productId)}">${escapeHtml(review.productName || "Xem sản phẩm")}</a></article>`;
}
function initials(name) { return String(name).trim().split(/\s+/).slice(-2).map((part) => part[0] || "").join("").toUpperCase() || "KH"; }
function escapeHtml(value = "") { return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
