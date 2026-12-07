import { createProductGrid, initProductGrid } from "../components/product-grid/product-grid.js?v=20261207-mobile-pagination-v1";
import { getCachedPublicJson } from "../assets/js/public-catalog-cache.js";

const API_BASE_URL = globalThis.FASHION_API_BASE_URL ?? ( ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
  ? "http://localhost:5000/api/v1" : "https://nl-store.onrender.com/api/v1" );
const PAGE_SIZE = 24;
let currentPage = 1;
let currentSlug = "";
let currentRoot = null;

export async function renderBrandPage(root, slug, page = 1) {
  currentRoot = root;
  currentSlug = slug;
  currentPage = Math.max(1, Number(page) || 1);
  const signal = window.__FASHION_CUSTOMER_ROUTE_SIGNAL__;
  root.innerHTML = `<section class="customer-brand-page"><a class="brand-page-back" href="#brands">← Tất cả thương hiệu</a><div class="brand-page-loading" aria-live="polite">Đang tải thương hiệu…</div></section>`;
  try {
    const payload = await getCachedPublicJson(`${API_BASE_URL}/brands/${encodeURIComponent(slug)}?page=${currentPage}&limit=${PAGE_SIZE}`, {
      ttlMs: 60_000, maxStaleMs: 5 * 60_000, staleWhileRevalidate: true,
      fetchOptions: { headers: { Accept: "application/json" }, ...(signal ? { signal } : {}) }
    });
    if (!root.isConnected || signal?.aborted || currentSlug !== slug) return;
    const result = payload?.data || payload;
    const brand = result?.brand;
    if (!brand) throw new Error("Không tìm thấy thương hiệu.");
    const products = (result.products || []).map(mapProduct);
    const pagination = result.pagination || result.meta?.pagination || {};
    root.innerHTML = `<section class="customer-brand-page">
      <a class="brand-page-back" href="#brands">← Tất cả thương hiệu</a>
      <header class="brand-page-hero">${brand.logoUrl ? `<img src="${escapeHtml(brand.logoUrl)}" alt="Logo ${escapeHtml(brand.name)}" loading="lazy">` : `<span class="brand-page-monogram">${escapeHtml(brand.name.slice(0,2))}</span>`}
        <div><p class="brand-page-eyebrow">THƯƠNG HIỆU</p><h1>${escapeHtml(brand.name)}</h1>${brand.origin ? `<p class="brand-page-origin">${escapeHtml(brand.origin)}</p>` : ""}${brand.description ? `<p class="brand-page-description">${escapeHtml(brand.description)}</p>` : ""}${brand.website ? `<a class="brand-page-website" href="${escapeHtml(brand.website)}" target="_blank" rel="noopener noreferrer">Tìm hiểu thương hiệu ↗</a>` : ""}</div>
      </header>
      <div class="brand-page-products-heading"><div><p class="brand-page-eyebrow">BỘ SƯU TẬP</p><h2>Sản phẩm ${escapeHtml(brand.name)}</h2></div><span>${Number(pagination.totalItems ?? products.length)} sản phẩm</span></div>
      ${createProductGrid({ items: products, page: currentPage, totalPages: pagination.totalPages || 1, pageSize: PAGE_SIZE, serverPaginated: true, onPageChange: "handleBrandProductsPage" })}
    </section>`;
    initProductGrid(root);
    window.handleBrandProductsPage = (nextPage) => { if (currentRoot) void renderBrandPage(currentRoot, currentSlug, nextPage); };
  } catch (error) {
    if (signal?.aborted || error?.code === "NAVIGATION_ABORT") return;
    root.innerHTML = `<section class="customer-brand-page"><a class="brand-page-back" href="#brands">← Tất cả thương hiệu</a><div class="brand-page-error"><h1>Không thể tải thương hiệu</h1><p>${escapeHtml(error?.message || "Vui lòng thử lại sau.")}</p><button type="button" data-brand-retry>Thử lại</button></div></section>`;
    root.querySelector("[data-brand-retry]")?.addEventListener("click", () => void renderBrandPage(root, slug, currentPage), { once: true });
  }
}

function mapProduct(item = {}) {
  const price = Number(item.price || 0);
  const salePrice = item.salePrice == null ? null : Number(item.salePrice);
  const image = item.thumbnailUrl || item.imageUrl || item.image_url || item.image || "";
  return { ...item, id: item.id, name: item.name, sku: item.sku || "", category: item.categoryName || item.category || "Sản phẩm",
    image, thumbnailUrl: image, imageUrl: image, selectedImageUrl: image, price: salePrice || price, finalPrice: salePrice || price,
    salePrice, comparePrice: salePrice ? price : null, stock: Number(item.stock || 0), inStock: Number(item.stock || 0) > 0,
    rating: item.ratingAverage ?? item.rating ?? null, ratingCount: Number(item.ratingCount || 0), sold: Number(item.sold || 0), variants: item.variants || [] };
}
function escapeHtml(value) { return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;"); }
