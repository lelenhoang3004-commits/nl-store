import { createProductGrid, initProductGrid } from "../product-grid/product-grid.js?v=20261207-mobile-pagination-v1";
import { getCachedPublicJson } from "../../assets/js/public-catalog-cache.js";

const FLASH_SALE_API = globalThis.FASHION_API_BASE_URL ?? ( ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
  ? "http://localhost:5000/api/v1" : "https://nl-store.onrender.com/api/v1" );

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
    onPageChange = null,
    endsAt = null,
    campaign = null
  } = options;

  return `
    <section class="flash-sale-section" data-flash-sale-section>
      <div class="section-heading flash-sale-heading">
        <div>
          <h2>${escapeHtml(title)}</h2>
          <p>${escapeHtml(subtitle)}</p>
        </div>
        <a class="customer-button secondary flash-sale-view-all" href="#flash-sales">Xem tất cả</a>
      </div>
      <div class="flash-sale-banner">
        <div>
          <span class="hero-kicker flash-sale-kicker">${campaign ? escapeHtml(campaign.name) : "ƯU ĐÃI ĐANG CÓ"}</span>
          <h3>${campaign ? `Giảm ${campaign.discountType === "percentage" ? `${escapeHtml(campaign.discountValue)}%` : formatCurrency(campaign.discountValue)} cho sản phẩm đủ điều kiện.` : "Khám phá những lựa chọn đang có ưu đãi tại N&amp;L Store."}</h3>
        </div>
        ${endsAt ? `<div class="flash-sale-timer" data-flash-sale-timer data-ends-at="${escapeHtml(endsAt)}" aria-label="Đồng hồ đếm ngược khuyến mãi giới hạn">
          <div><strong data-countdown-day>00</strong><span>Ngày</span></div>
          <div><strong data-countdown-hour>00</strong><span>Giờ</span></div>
          <div><strong data-countdown-minute>00</strong><span>Phút</span></div>
          <div><strong data-countdown-second>00</strong><span>Giây</span></div>
        </div>` : ""}
      </div>
      ${campaign?.quantityLimit ? `<div class="flash-sale-quantity"><div><span>Đã có ${formatCount(campaign.soldQuantity)} / ${formatCount(campaign.quantityLimit)} lượt ưu đãi</span><strong>${Math.min(100, Math.round(Number(campaign.soldQuantity || 0) / Number(campaign.quantityLimit) * 100))}%</strong></div><i><b style="width:${Math.min(100, Number(campaign.soldQuantity || 0) / Number(campaign.quantityLimit) * 100)}%"></b></i></div>` : ""}
      ${createProductGrid({ items, loading, empty, page, totalPages, pageSize, onPageChange })}
    </section>
  `;
}

export function initFlashSaleSection(root = document) {
  initProductGrid(root);
  initCountdownTimer(root);
}

export async function renderFlashSalesPage(root, signal = null) {
  root.innerHTML = `<section class="customer-flash-sales"><header><span>ƯU ĐÃI CÓ THỜI HẠN</span><h1>Flash Sale đang diễn ra</h1><p>Khám phá chương trình đang áp dụng. Giá cuối cùng được hệ thống xác nhận khi bạn đặt hàng.</p></header><div class="flash-sales-loading" aria-live="polite">Đang tải chương trình…</div></section>`;
  try {
    const payload = await getCachedPublicJson(`${FLASH_SALE_API}/promotions/flash-sales`, {
      ttlMs: 30_000, maxStaleMs: 10 * 60_000, staleWhileRevalidate: true,
      fetchOptions: { headers: { Accept: "application/json" }, ...(signal ? { signal } : {}) }
    });
    if (!root.isConnected || signal?.aborted) return;
    const data = payload?.data || payload;
    const campaigns = Array.isArray(data?.campaigns) ? data.campaigns : Array.isArray(data) ? data : [];
    root._flashSaleCampaigns = campaigns;
    root.innerHTML = `<section class="customer-flash-sales"><header><span>ƯU ĐÃI CÓ THỜI HẠN</span><h1>Flash Sale đang diễn ra</h1><p>Khám phá chương trình đang áp dụng. Giá cuối cùng được hệ thống xác nhận khi bạn đặt hàng.</p></header>${campaigns.length ? `<div class="flash-sales-list">${campaigns.map(renderCampaignSummary).join("")}</div>` : `<div class="flash-sales-empty"><i class="fa-solid fa-bolt"></i><h2>Chưa có chương trình đang diễn ra</h2><p>N&L Store sẽ cập nhật ưu đãi mới tại đây.</p><a href="#products">Khám phá sản phẩm</a></div>`}</section>`;
    root.querySelectorAll("[data-sale-campaign]").forEach((details) => details.addEventListener("toggle", () => {
      if (details.open && details.dataset.loaded !== "true") void loadCampaignProducts(root, details, signal);
    }));
    root.addEventListener("click", (event) => {
      const button = event.target.closest("[data-sale-more]");
      if (button && !button.disabled) void loadCampaignProducts(root, button.closest("[data-sale-campaign]"), signal, true);
    });
    startCatalogCountdowns(root);
  } catch (error) {
    if (!root.isConnected || signal?.aborted || error?.code === "NAVIGATION_ABORT") return;
    root.innerHTML = `<section class="customer-flash-sales"><header><span>ƯU ĐÃI CÓ THỜI HẠN</span><h1>Flash Sale đang diễn ra</h1></header><div class="flash-sales-empty"><h2>Chưa tải được chương trình</h2><p>${escapeHtml(error?.message || "Vui lòng thử lại sau.")}</p><button type="button" data-sale-retry>Thử lại</button></div></section>`;
    root.querySelector("[data-sale-retry]")?.addEventListener("click", () => void renderFlashSalesPage(root, signal), { once: true });
  }
}

function renderCampaignSummary(campaign) {
  const percent = campaign.quantityLimit ? Math.min(100, Math.round(Number(campaign.soldQuantity || 0) / Number(campaign.quantityLimit) * 100)) : 0;
  const discount = campaign.discountType === "percentage" ? `Giảm ${escapeHtml(campaign.discountValue)}%` : `Giảm ${formatCurrency(campaign.discountValue)}`;
  return `<details class="flash-sales-campaign" data-sale-campaign="${escapeHtml(campaign.id)}" data-page="0" data-ends-at="${escapeHtml(campaign.endsAt)}"><summary><span class="flash-sales-campaign-icon"><i class="fa-solid fa-bolt"></i></span><span class="flash-sales-campaign-main"><small>ĐANG ÁP DỤNG · ${escapeHtml(discount)}</small><strong>${escapeHtml(campaign.name)}</strong><span>${escapeHtml(dateRange(campaign.startsAt, campaign.endsAt))}</span></span><span class="flash-sales-countdown" data-sale-countdown>Đang tải</span><i class="fa-solid fa-chevron-down"></i></summary>${campaign.quantityLimit ? `<div class="flash-sales-usage"><div><span>Đã sử dụng ${formatCount(campaign.soldQuantity)} / ${formatCount(campaign.quantityLimit)} lượt</span><strong>${percent}%</strong></div><i><b style="width:${percent}%"></b></i></div>` : ""}<p class="flash-sales-variant-note">Ưu đãi theo SKU sẽ hiển thị chính xác sau khi chọn phân loại sản phẩm.</p><div class="flash-sales-products" data-sale-products><p>Mở chương trình để tải sản phẩm đủ điều kiện.</p></div><button class="flash-sales-more" type="button" data-sale-more hidden>Xem thêm sản phẩm</button></details>`;
}

async function loadCampaignProducts(root, details, signal, nextPage = false) {
  if (!details || !root.isConnected || signal?.aborted) return;
  const target = details.querySelector("[data-sale-products]");
  const button = details.querySelector("[data-sale-more]");
  const page = nextPage ? Number(details.dataset.page || 1) + 1 : 1;
  if (button) { button.disabled = true; button.hidden = false; button.textContent = "Đang tải…"; }
  else target.innerHTML = '<p class="flash-sales-loading">Đang tải sản phẩm ưu đãi…</p>';
  try {
    const payload = await getCachedPublicJson(`${FLASH_SALE_API}/promotions/flash-sales/${encodeURIComponent(details.dataset.saleCampaign)}/products?page=${page}&limit=24`, {
      ttlMs: 30_000, maxStaleMs: 5 * 60_000, staleWhileRevalidate: true,
      fetchOptions: { headers: { Accept: "application/json" }, ...(signal ? { signal } : {}) }
    });
    if (!root.isConnected || signal?.aborted) return;
    const data = payload?.data || payload; const items = Array.isArray(data?.items) ? data.items : [];
    const campaign = (root._flashSaleCampaigns || []).find((item) => String(item.id) === String(details.dataset.saleCampaign));
    const mapped = items.map((item) => mapFlashSaleProduct(item, campaign));
    const existing = nextPage ? (root._flashSaleProducts?.get(details.dataset.saleCampaign) || []) : [];
    const combined = [...existing, ...mapped];
    if (!root._flashSaleProducts) root._flashSaleProducts = new Map();
    root._flashSaleProducts.set(details.dataset.saleCampaign, combined);
    root._flashSaleCampaigns ||= [];
    if (!root._flashSaleCampaigns.length && campaign) root._flashSaleCampaigns.push(campaign);
    details.dataset.page = String(page); details.dataset.loaded = "true";
    target.innerHTML = createProductGrid({ items: combined, pageSize: combined.length || 1, empty: !combined.length });
    initProductGrid(target);
    const pagination = data?.pagination || {};
    if (button) { button.hidden = Number(pagination.totalPages || 1) <= page; button.disabled = false; button.textContent = "Xem thêm sản phẩm"; }
  } catch (error) {
    if (!root.isConnected || signal?.aborted || error?.code === "NAVIGATION_ABORT") return;
    target.innerHTML = `<p class="flash-sales-error">${escapeHtml(error?.message || "Không thể tải sản phẩm.")} <button type="button" data-sale-retry-products>Thử lại</button></p>`;
    target.querySelector("[data-sale-retry-products]")?.addEventListener("click", () => { details.dataset.loaded = "false"; void loadCampaignProducts(root, details, signal); }, { once: true });
    if (button) { button.hidden = true; button.disabled = false; }
  }
}

function mapFlashSaleProduct(item, campaign) {
  const base = Number(item.salePrice ?? item.sale_price ?? item.price ?? 0);
  const rules = campaign?.rules || [];
  const matching = rules.some((rule) => (rule.productId != null && rule.variantId == null && Number(rule.productId) === Number(item.id))
    || (rule.categoryId != null && Number(rule.categoryId) === Number(item.categoryId ?? item.category_id))
    || (rule.brandName && normalizeBrand(rule.brandName) === normalizeBrand(item.brand)));
  const discount = campaign?.discountType === "percentage" ? base * Number(campaign.discountValue || 0) / 100 : Number(campaign?.discountValue || 0);
  const final = matching && base > 0 ? Math.max(0, Math.min(base, Math.round(base - discount))) : base;
  const image = item.thumbnailUrl || item.thumbnail_url || "";
  return { ...item, id: Number(item.id), name: item.name, sku: item.sku || "", brand: item.brand || "", category: item.categoryName || item.category_name || "Sản phẩm", categoryId: item.categoryId ?? item.category_id ?? null,
    image, thumbnailUrl: image, imageUrl: image, selectedImageUrl: image, price: final, salePrice: final < base ? final : (item.salePrice ?? item.sale_price ?? null), finalPrice: final, comparePrice: final < base ? base : null,
    discount: final < base && base > 0 ? Math.round((base - final) / base * 100) : 0, badge: final < base ? "FLASH SALE" : "ƯU ĐÃI SKU", stock: Number(item.stock || 0), inStock: Number(item.stock || 0) > 0,
    sold: Number(item.sold || 0), variantCount: Number(item.variantCount || 0), hasVariants: Number(item.variantCount || 0) > 0, hasVariantMetadata: true, variants: [] };
}

function startCatalogCountdowns(root) {
  const interval = window.setInterval(() => {
    if (!root.isConnected) { window.clearInterval(interval); return; }
    root.querySelectorAll("[data-sale-countdown]").forEach((label) => {
      const details = label.closest("[data-sale-campaign]"); const remaining = new Date(details?.dataset.endsAt || 0).getTime() - Date.now();
      label.textContent = remaining <= 0 ? "Sắp kết thúc" : `${Math.floor(remaining / 3_600_000)}g ${String(Math.floor((remaining / 60_000) % 60)).padStart(2,"0")}p ${String(Math.floor((remaining / 1000) % 60)).padStart(2,"0")}s`;
    });
  }, 1000);
}

function normalizeBrand(value) { return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase(); }
function dateRange(start, end) { return `${new Date(start).toLocaleDateString("vi-VN")} – ${new Date(end).toLocaleDateString("vi-VN")}`; }

function initCountdownTimer(root) {
  const timer = root.querySelector("[data-flash-sale-timer]");
  if (!timer) {
    return;
  }

  const deadline = new Date(timer.dataset.endsAt || "");
  if (Number.isNaN(deadline.getTime())) { timer.hidden = true; return; }

  const dayEl = timer.querySelector("[data-countdown-day]");
  const hourEl = timer.querySelector("[data-countdown-hour]");
  const minuteEl = timer.querySelector("[data-countdown-minute]");
  const secondEl = timer.querySelector("[data-countdown-second]");

  const tick = () => {
    const now = new Date();
    const diff = deadline - now;

    if (!timer.isConnected) { window.clearInterval(timer.dataset.intervalId); return; }
    if (diff <= 0) {
      if (dayEl) dayEl.textContent = "00";
      if (hourEl) hourEl.textContent = "00";
      if (minuteEl) minuteEl.textContent = "00";
      if (secondEl) secondEl.textContent = "00";
      if (timer.dataset.expiryDispatched !== "true") {
        timer.dataset.expiryDispatched = "true";
        window.dispatchEvent(new CustomEvent("flash-sale:expired"));
      }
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
  timer.dataset.intervalId = String(window.setInterval(tick, 1000));
}

function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char])); }
function formatCount(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function formatCurrency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
