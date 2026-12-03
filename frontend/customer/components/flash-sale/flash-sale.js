import { createProductGrid, initProductGrid } from "../product-grid/product-grid.js?v=20261204-rating-review-v2";

export function createFlashSaleSection(options = {}) {
  const {
    title = "Khuyến mãi giới hạn",
    subtitle = "Những lựa chọn nổi bật với mức giá tốt trong thời gian có hạn.",
    items = [],
    loading = false,
    empty = false,
    page = 1,
    totalPages = 1,
    pageSize = 8,
    onPageChange = null
  } = options;

  return `
    <section class="flash-sale-section" data-flash-sale-section>
      <div class="section-heading flash-sale-heading">
        <div>
          <h2>${title}</h2>
          <p>${subtitle}</p>
        </div>
        <a class="customer-button secondary flash-sale-view-all" href="#products">Xem tất cả</a>
      </div>
      <div class="flash-sale-banner">
        <div>
          <span class="hero-kicker flash-sale-kicker">ƯU ĐÃI CÓ HẠN</span>
          <h3>Nhanh tay chọn sản phẩm yêu thích trước khi ưu đãi kết thúc.</h3>
        </div>
        <div class="flash-sale-timer" data-flash-sale-timer aria-label="Đồng hồ đếm ngược khuyến mãi giới hạn">
          <div><strong data-countdown-day>00</strong><span>Ngày</span></div>
          <div><strong data-countdown-hour>00</strong><span>Giờ</span></div>
          <div><strong data-countdown-minute>00</strong><span>Phút</span></div>
          <div><strong data-countdown-second>00</strong><span>Giây</span></div>
        </div>
      </div>
      ${createProductGrid({ items, loading, empty, page, totalPages, pageSize, onPageChange })}
    </section>
  `;
}

export function initFlashSaleSection(root = document) {
  initProductGrid(root);
  initCountdownTimer(root);
}

function initCountdownTimer(root) {
  const timer = root.querySelector("[data-flash-sale-timer]");
  if (!timer) {
    return;
  }

  const deadline = new Date(Date.now() + 1000 * 60 * 60 * 24 * 2 + 1000 * 60 * 60 * 7 + 1000 * 60 * 42);

  const dayEl = timer.querySelector("[data-countdown-day]");
  const hourEl = timer.querySelector("[data-countdown-hour]");
  const minuteEl = timer.querySelector("[data-countdown-minute]");
  const secondEl = timer.querySelector("[data-countdown-second]");

  const tick = () => {
    const now = new Date();
    const diff = deadline - now;

    if (diff <= 0) {
      if (dayEl) dayEl.textContent = "00";
      if (hourEl) hourEl.textContent = "00";
      if (minuteEl) minuteEl.textContent = "00";
      if (secondEl) secondEl.textContent = "00";
      return;
    }

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const minutes = Math.floor((diff / (1000 * 60)) % 60);
    const seconds = Math.floor((diff / 1000) % 60);

    if (dayEl) dayEl.textContent = String(days).padStart(2, "0");
    if (hourEl) hourEl.textContent = String(hours).padStart(2, "0");
    if (minuteEl) minuteEl.textContent = String(minutes).padStart(2, "0");
    if (secondEl) secondEl.textContent = String(seconds).padStart(2, "0");
  };

  tick();
  window.setInterval(tick, 1000);
}
