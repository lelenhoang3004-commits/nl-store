import { createProductGrid, initProductGrid } from "../components/product-grid/product-grid.js?v=20261207-mobile-pagination-v1";
import { createHeroComponent, initHeroComponent } from "../components/hero/hero.js?v=20260730-hero-refresh";
import { createFlashSaleSection, initFlashSaleSection } from "../components/flash-sale/flash-sale.js?v=20261207-mobile-pagination-v1";
import { createFeaturedProductsSection, initFeaturedProductsSection } from "../components/featured-products/featured-products.js?v=20261207-mobile-pagination-v1";
import { createNewArrivalSection, initNewArrivalSection } from "../components/new-arrival/new-arrival.js?v=20261207-mobile-pagination-v1";
import { createBestSellerSection, initBestSellerSection } from "../components/best-seller/best-seller.js?v=20261207-mobile-pagination-v1";
import { createCategoryShowcaseSection } from "../components/category-showcase/category-showcase.js";
import { createBrandShowcaseSection, initBrandShowcaseSection } from "../components/brand-showcase/brand-showcase.js?v=20261204-no-duplicate-items-v1";
import { createCustomerReviewsSection, initCustomerReviewsSection } from "../components/customer-reviews/customer-reviews.js?v=20261204-no-duplicate-items-v1";
import { getCachedPublicJson } from "../assets/js/public-catalog-cache.js";

const API_BASE_URL = globalThis.FASHION_API_BASE_URL ?? (
  ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
    ? "http://localhost:5000/api/v1"
    : "https://nl-store.onrender.com/api/v1"
);
const API_ORIGIN = globalThis.FASHION_API_ORIGIN ?? API_BASE_URL.replace(/\/api\/v1\/?$/, "");
const PUBLIC_CATEGORY_CACHE_TTL = 5 * 60 * 1000;
const PUBLIC_BRAND_CACHE_TTL = 5 * 60 * 1000;
const PUBLIC_CMS_CACHE_TTL = 5 * 60 * 1000;
const PUBLIC_PROMOTION_CACHE_TTL = 30 * 1000;
const PUBLIC_PRODUCT_CACHE_TTL = 30 * 1000;
const PUBLIC_PRODUCT_MAX_STALE = 5 * 60 * 1000;
const PUBLIC_CATEGORY_MAX_STALE = 24 * 60 * 60 * 1000;

const contentShape = {
  hero: {
    eyebrow: "Bộ sưu tập 2026",
    title: "Thời trang hiện đại cho phong cách mỗi ngày.",
    description: "Trải nghiệm mua sắm thời trang cao cấp, tinh tế và dễ sử dụng.",
    primaryCta: "Mua sắm ngay",
    secondaryCta: "Khám phá thêm"
  },
  flashSale: {
    eyebrow: "Khuyến mãi giới hạn",
    title: "Khuyến mãi giới hạn",
    subtitle: "Những lựa chọn nổi bật với mức giá tốt trong thời gian có hạn."
  },
  categories: [
    { title: "Nam", subtitle: "Những món đồ may đo cơ bản", icon: "fa-shirt" },
    { title: "Nữ", subtitle: "Phom dáng mềm mại", icon: "fa-person-dress" },
    { title: "Phụ kiện", subtitle: "Phong cách sang trọng nhẹ nhàng", icon: "fa-glasses" },
    { title: "Bộ sưu tập", subtitle: "Lớp phối tối giản", icon: "fa-layer-group" }
  ],
};

const productCatalog = [
  { id: "s1", name: "Áo khoác linen nhẹ", category: "Áo khoác", image: "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=900&q=80", price: 1290000, comparePrice: 1590000, discount: 19, sold: 184, badge: "MỚI", inStock: true },
  { id: "s2", name: "Áo len dáng ôm", category: "Lớp phối", image: "https://images.unsplash.com/photo-1496747611176-843222e1e57c?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1512436991641-6745cdb1723f?auto=format&fit=crop&w=900&q=80", price: 890000, comparePrice: 1190000, discount: 25, sold: 142, badge: "HOT", inStock: true },
  { id: "s3", name: "Áo khoác trench mềm", category: "Cơ bản", image: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=900&q=80", price: 1090000, comparePrice: 1390000, discount: 21, sold: 267, badge: "GIẢM GIÁ", inStock: true },
  { id: "s4", name: "Túi tote tối giản", category: "Phụ kiện", image: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80", price: 760000, comparePrice: 920000, discount: 17, sold: 92, badge: "MỚI", inStock: true },
  { id: "s5", name: "Áo khoác tiện dụng đô thị", category: "Áo khoác", image: "https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=900&q=80", price: 1490000, comparePrice: 1790000, discount: 16, sold: 221, badge: "HOT", inStock: true },
  { id: "s6", name: "Túi xách sang trọng", category: "Phụ kiện", image: "https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1523170335258-f5ed11844a49?auto=format&fit=crop&w=900&q=80", price: 1160000, comparePrice: 1380000, discount: 15, sold: 111, badge: "GIẢM GIÁ", inStock: true },
  { id: "s7", name: "Áo sơ mi hiện đại", category: "Nam", image: "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1496747611176-843222e1e57c?auto=format&fit=crop&w=900&q=80", price: 940000, comparePrice: 1120000, discount: 16, sold: 88, badge: "MỚI", inStock: false },
  { id: "s8", name: "Bộ knit studio", category: "Bộ sưu tập", image: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=900&q=80", price: 1360000, comparePrice: 1640000, discount: 17, sold: 154, badge: "MỚI", inStock: true }
];


const FALLBACK_PRODUCT_IMAGE =
  "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=900&q=80";

let homeRevealObserver = null;
const pendingHomeRevealNodes = new Set();

function getListFromApiPayload(payload, key = "items") {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.[key])) return payload.data[key];
  if (Array.isArray(payload?.data?.items)) return payload.data.items;
  if (Array.isArray(payload?.data?.products)) return payload.data.products;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.products)) return payload.products;
  return [];
}

function resolveAssetUrl(value) {
  if (!value) return FALLBACK_PRODUCT_IMAGE;
  return globalThis.normalizeImageUrl?.(value) ?? value;
}

function getPreferredProductImage(product = {}) {
  const galleryUrls = Array.isArray(product.galleryUrls)
    ? product.galleryUrls
    : Array.isArray(product.gallery_urls)
      ? product.gallery_urls
      : [];
  const candidates = [product.thumbnailUrl, product.thumbnail_url, product.imageUrl, product.image_url, ...galleryUrls]
    .filter(Boolean)
    .map(resolveAssetUrl);
  const uniqueCandidates = [...new Set(candidates)].sort((left, right) => Number(isAbsoluteHttpUrl(right)) - Number(isAbsoluteHttpUrl(left)));
  return uniqueCandidates[0] || FALLBACK_PRODUCT_IMAGE;
}

function isAbsoluteHttpUrl(value) {
  return /^https?:\/\//i.test(String(value || ""));
}

function mapApiProduct(product = {}) {
  const price = Number(product.price || 0);
  const salePrice = product.salePrice ? Number(product.salePrice) : null;
  const finalPrice = salePrice || price;
  const rawVariantCount = product.variantCount ?? product.variant_count ?? (Array.isArray(product.variants) ? product.variants.length : undefined);
  const variantMetadataPresent = product.hasVariantMetadata ?? product.has_variant_metadata ?? (
    product.hasVariants !== undefined || product.has_variants !== undefined || rawVariantCount !== undefined
  );

  return {
    id: product.id,
    name: product.name,
    sku: product.sku || product.productSku || product.product_sku || "",
    category: product.categoryName || product.category_name || product.category?.name || "Sản phẩm",
    brand: product.brand || product.brandName || product.brand_name || "",
    categoryId: product.categoryId ?? product.category_id ?? product.category?.id ?? null,
    categoryCode: product.categoryCode || product.category_code || product.category?.code || "",
    categorySlug: product.categorySlug || product.category_slug || product.category?.slug || "",
    image: getPreferredProductImage(product),
    hoverImage: "",
    thumbnailUrl: getPreferredProductImage(product),
    imageUrl: getPreferredProductImage(product),
    selectedImageUrl: getPreferredProductImage(product),
    price: finalPrice,
    salePrice,
    finalPrice,
    comparePrice: salePrice ? price : null,
    discount: salePrice && price > salePrice
      ? Math.round(((price - salePrice) / price) * 100)
      : 0,
    rating: product.ratingAverage ?? product.rating_average ?? product.rating ?? null,
    ratingCount: Number(product.ratingCount ?? product.rating_count ?? 0),
    sold: Number(product.sold ?? product.soldCount ?? product.sold_count ?? 0),
    soldCount: Number(product.sold ?? product.soldCount ?? product.sold_count ?? 0),
    sold_count: Number(product.sold ?? product.soldCount ?? product.sold_count ?? 0),
    createdAt: product.createdAt || product.created_at || product.createdDate || product.created_date || null,
    created_at: product.created_at || product.createdAt || product.createdDate || product.created_date || null,
    badge: salePrice ? "GIẢM GIÁ" : "MỚI",
    inStock: Number(product.stock || 0) > 0,
    stock: Number(product.stock || 0),
    variantCount: Number(rawVariantCount ?? 0),
    hasVariants: Boolean(product.hasVariants ?? product.has_variants ?? Number(rawVariantCount ?? 0) > 0),
    hasVariantMetadata: Boolean(variantMetadataPresent),
    variants: Array.isArray(product.variants) ? product.variants : []
  };
}

async function loadProductsFromApi({ onRevalidate } = {}) {
  try {
    const query = new URLSearchParams({ view: "card", page: "1", limit: "20", sortBy: "createdAt", sortOrder: "desc" });
    const url = `${API_BASE_URL}/products?${query.toString()}`;
    const mapProducts = (payload) => getListFromApiPayload(payload, "products").map(mapApiProduct);
    const payload = await getCachedPublicJson(url, {
      ttlMs: PUBLIC_PRODUCT_CACHE_TTL,
      maxStaleMs: PUBLIC_PRODUCT_MAX_STALE,
      staleWhileRevalidate: true,
      fetchOptions: { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) },
      onRevalidate: (freshPayload) => onRevalidate?.(mapProducts(freshPayload))
    });

    return mapProducts(payload);
  } catch (error) {
    if (error?.code === "NAVIGATION_ABORT") throw error;
    console.error("Không tải được sản phẩm từ API:", error);
    return [];
  }
}

async function loadCategoriesFromApi({ onRevalidate } = {}) {
  try {
    const firstPayload = await fetchCategoryPage(1, { onRevalidate: (payload) => onRevalidate?.(mapCategoryPayload(payload)) });
    const categories = getListFromApiPayload(firstPayload, "categories");
    const pagination = firstPayload?.data?.pagination || firstPayload?.meta?.pagination || firstPayload?.pagination || {};
    const totalPages = Math.max(1, Number(pagination.totalPages || pagination.total_pages || 1));

    if (totalPages > 1) {
      const rest = await Promise.all(
        Array.from({ length: totalPages - 1 }, (_, index) => fetchCategoryPage(index + 2, {
          onRevalidate: (payload) => onRevalidate?.(mapCategoryPayload(payload))
        }))
      );

      rest.forEach((payload) => {
        categories.push(...getListFromApiPayload(payload, "categories"));
      });
    }

    return categories.map(normalizeHomeCategory);
  } catch (error) {
    console.error("Kh\u00f4ng t\u1ea3i \u0111\u01b0\u1ee3c danh m\u1ee5c t\u1eeb API:", error);
    return [];
  }
}

async function fetchCategoryPage(page = 1, { onRevalidate } = {}) {
  const query = new URLSearchParams({ page: String(page), limit: "100", sortBy: "sortOrder", sortOrder: "asc" });
  return getCachedPublicJson(`${API_BASE_URL}/categories?${query.toString()}`, {
    ttlMs: PUBLIC_CATEGORY_CACHE_TTL,
    maxStaleMs: PUBLIC_CATEGORY_MAX_STALE,
    staleWhileRevalidate: true,
    fetchOptions: { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) },
    onRevalidate
  });
}

function mapCategoryPayload(payload) {
  return getListFromApiPayload(payload, "categories").map(normalizeHomeCategory);
}

function normalizeHomeCategory(category = {}) {
  const name = category.name || "Danh mục";
  const slug = category.slug || category.code || slugifyCategoryName(name);
  const productCount = Number(category.productCount ?? category.product_count ?? category.productsCount ?? category.totalProducts ?? category.total_products ?? 0);
  const image = category.imageUrl || category.image_url || category.thumbnailUrl || category.thumbnail_url || category.coverImage || category.cover_image || "";

  return {
    id: category.id,
    name,
    slug,
    productCount,
    image,
    icon: category.icon || getCategoryIconByName(name),
    href: `#products?category=${encodeURIComponent(slug)}`
  };
}

function getHomeCategories(categories = []) {
  const source = Array.isArray(categories) ? categories : [];
  const seen = new Set();

  return source.filter((category) => {
    const key = String(category.slug || category.id || category.name || "").trim().toLowerCase();

    if (!key || seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function slugifyCategoryName(value = "") {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "products";
}

function getCategoryIconByName(name = "") {
  const key = slugifyCategoryName(name);
  if (key.includes("giay")) return "fa-shoe-prints";
  if (key.includes("mu")) return "fa-hat-cowboy";
  if (key.includes("day") || key.includes("trang-suc")) return "fa-gem";
  if (key.includes("kinh")) return "fa-glasses";
  if (key.includes("dong-ho")) return "fa-clock";
  if (key.includes("tui")) return "fa-bag-shopping";
  if (key.includes("vay") || key.includes("dam")) return "fa-person-dress";
  return "fa-shirt";
}

export function createHomePage() {
  if (homePageDataCache?.products?.length) {
    return `<div class="customer-container customer-page-shell" data-home-content data-loaded="true">${createPremiumHomepageMarkup(homePageDataCache.products, homePageDataCache.categories || [], homePageDataCache.brands || [], homePageDataCache.cms || [], homePageDataCache.promotions || [])}</div>`;
  }
  return `
    <div class="customer-container customer-page-shell" data-home-content>
      ${createSkeletonShell()}
    </div>
  `;
}

let homePageDataCache = null;
let promotionExpiryRefresh = null;
let promotionExpiryRefreshBound = false;

async function loadHomePage(target) {
  if (!target || target.dataset.loaded === "true" || target.dataset.loaded === "loading") {
    return;
  }

  target.dataset.loaded = "loading";
  let rendered = false;
  let latestProducts = null;

  try {
    const categoriesPromise = loadCategoriesFromApi({
      onRevalidate: (categories) => {
        homePageDataCache = { ...(homePageDataCache || {}), categories };
        if (rendered && target.isConnected) updateHomeCategories(target, categories);
      }
    });
    const brandsPromise = loadBrandsFromApi({
      onRevalidate: (brands) => {
        homePageDataCache = { ...(homePageDataCache || {}), brands };
        if (rendered && target.isConnected) updateHomeBrands(target, brands);
      }
    });
    const cmsPromise = loadCmsFromApi({ onRevalidate: (cms) => {
      homePageDataCache = { ...(homePageDataCache || {}), cms };
      if (rendered && target.isConnected) updateHomeCms(target, cms);
    } });
    const promotionsPromise = loadPromotionsFromApi({ onRevalidate: (promotions) => {
      homePageDataCache = { ...(homePageDataCache || {}), promotions };
      if (rendered && target.isConnected) updateHomePromotions(target, promotions);
    } });
    const productsPromise = loadProductsFromApi({
      onRevalidate: (products) => {
        latestProducts = products;
        if (!rendered || !target.isConnected) return;
        homePageDataCache = { ...(homePageDataCache || {}), products };
        if (getHomeProductSignature(window.__homepageProducts) !== getHomeProductSignature(products)) {
          renderHomeContent(target, products, homePageDataCache.categories || [], homePageDataCache.brands || [], homePageDataCache.cms || [], homePageDataCache.promotions || []);
        }
      }
    });

    const initialProducts = await productsPromise;
    const products = latestProducts || initialProducts;
    if (!target.isConnected) return;
    if (!products.length) throw new Error("Public product catalog is unavailable.");

    const categories = homePageDataCache?.categories || [];
    const brands = homePageDataCache?.brands || [];
    const cms = homePageDataCache?.cms || [];
    const promotions = homePageDataCache?.promotions || [];
    homePageDataCache = { products, categories, brands, cms, promotions };
    renderHomeContent(target, products, categories, brands, cms, promotions);
    rendered = true;

    categoriesPromise.then((freshCategories) => {
      if (!target.isConnected) return;
      homePageDataCache = { ...(homePageDataCache || {}), products: latestProducts || products, categories: freshCategories };
      updateHomeCategories(target, freshCategories);
    });
    brandsPromise.then((freshBrands) => {
      if (!target.isConnected) return;
      homePageDataCache = { ...(homePageDataCache || {}), products: latestProducts || products, brands: freshBrands };
      updateHomeBrands(target, freshBrands);
    });
    cmsPromise.then((freshCms) => {
      if (!target.isConnected) return;
      homePageDataCache = { ...(homePageDataCache || {}), products: latestProducts || products, cms: freshCms };
      updateHomeCms(target, freshCms);
    });
    promotionsPromise.then((freshPromotions) => {
      if (!target.isConnected) return;
      homePageDataCache = { ...(homePageDataCache || {}), products: latestProducts || products, promotions: freshPromotions };
      updateHomePromotions(target, freshPromotions);
    });
  } catch (error) {
    if (!target.isConnected || error?.code === "NAVIGATION_ABORT") return;
    console.error("Lỗi tải trang chủ:", error);
    target.dataset.loaded = "error";
    target.innerHTML = createHomeErrorState();
    target.querySelector("[data-home-retry]")?.addEventListener("click", () => {
      target.dataset.loaded = "";
      loadHomePage(target);
    }, { once: true });
  }
}

function updateHomeCategories(target, categories = []) {
  const section = target.querySelector("#collection");
  if (!section) return;
  section.innerHTML = createCategoryShowcaseSection({
    title: "Danh mục",
    description: "Duyệt theo phong cách, chức năng và mùa một cách thuận tiện.",
    actionText: "Xem tất cả",
    collapseText: "Thu gọn",
    categories: getHomeCategories(categories),
    initialVisible: 8
  });
  initCategoryShowcaseToggle(section);
  setupRevealAnimation(section);
}

function updateHomeBrands(target, brands = []) {
  const section = target.querySelector("#brand");
  if (!section) return;
  section.innerHTML = createBrandShowcaseSection({
    title: "Thương hiệu",
    description: "Những nhãn hàng uy tín và dấu ấn riêng tạo nên phong cách.",
    brands
  });
  initBrandShowcaseSection(section);
  setupRevealAnimation(section);
}

function updateHomeCms(target, cms = []) {
  const blocks = target.querySelector("[data-cms-home-banners]");
  if (blocks) blocks.outerHTML = createCmsHomeBanners(cms, window.__homepageProducts || []);
  const about = target.querySelector("#story");
  if (about) about.outerHTML = createCmsAboutSection(cms);
  const hero = cms.filter((item) => item.type === "hero" && item.imageUrl);
  if (hero.length) {
    const current = target.querySelector("[data-hero-component]");
    if (current) {
      current.outerHTML = createHeroComponent({ slides: mapCmsHeroSlides(hero) });
      initHeroComponent(target);
    }
  }
  setupRevealAnimation(target);
}

function updateHomePromotions(target, promotions = []) {
  const section = target.querySelector("#promotion");
  const data = homePageDataCache;
  if (!section || !data?.products) return;
  section.innerHTML = createFlashSaleMarkup(data.products, promotions);
  initFlashSaleSection(section);
}

function createCmsHero(cms = []) {
  const slides = mapCmsHeroSlides(cms.filter((item) => item.type === "hero" && item.imageUrl));
  return slides.length ? createHeroComponent({ slides }) : createHeroComponent();
}

function createCmsAboutSection(cms = []) {
  const item = cms.find((entry) => entry.type === "about");
  const content = item?.content && typeof item.content === "object" ? item.content : {};
  const title = item?.title || "Câu chuyện N&L Store";
  const description = item?.body || item?.subtitle || "N&L Store chọn lọc những thiết kế hiện đại, dễ ứng dụng và chỉn chu trong từng chi tiết để đồng hành cùng phong cách mỗi ngày.";
  return `<section class="cms-about-section premium-section" id="story" data-reveal><div class="cms-about-copy"><span class="cms-about-eyebrow">ABOUT N&amp;L STORE</span><h2>${escapeCms(title)}</h2><p>${escapeCms(description)}</p>${item?.linkUrl ? `<a href="${escapeCms(item.linkUrl)}">${escapeCms(content.buttonLabel || "Tìm hiểu thêm")} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a>` : ""}</div>${item?.imageUrl ? `<img src="${escapeCms(item.imageUrl)}" alt="${escapeCms(item.title || "N&L Store")}" loading="lazy" decoding="async">` : `<div class="cms-about-mark" aria-hidden="true"><span>N&amp;L</span><small>STORE</small></div>`}</section>`;
}

function mapCmsHeroSlides(items = []) {
  return items.slice(0, 8).map((item, index) => {
    const content = item.content && typeof item.content === "object" ? item.content : {};
    return { id: `cms-${item.contentKey || item.id || index}`, title: escapeCms(item.title), description: escapeCms(item.subtitle || item.body || "Khám phá bộ sưu tập mới từ N&L Store."),
      ctaPrimary: escapeCms(content.buttonLabel || "Mua ngay"), ctaSecondary: escapeCms(content.secondaryButtonLabel || "Khám phá thêm"), badge: escapeCms(content.badge || "N&L STORE"),
      promo: escapeCms(content.promo || item.subtitle || "Khám phá những lựa chọn mới nhất."), image: escapeCms(item.imageUrl), objectPosition: "center", mobileObjectPosition: "center" };
  });
}

function createCmsHomeBanners(cms = [], products = []) {
  const notices = cms.filter((item) => item.type === "notice");
  const banners = cms.filter((item) => ["ad", "category_banner"].includes(item.type) && item.imageUrl);
  const productSections = cms.filter((item) => item.type === "product_section");
  if (!notices.length && !banners.length && !productSections.length) return '<section data-cms-home-banners hidden></section>';
  const noticeMarkup = notices.map((item) => `<aside class="cms-home-notice"><i class="fa-solid fa-bullhorn" aria-hidden="true"></i><div><strong>${escapeCms(item.title)}</strong>${item.subtitle ? `<span>${escapeCms(item.subtitle)}</span>` : ""}</div>${item.linkUrl ? `<a href="${escapeCms(item.linkUrl)}">Xem thêm</a>` : ""}</aside>`).join("");
  const bannerMarkup = banners.map((item) => `<a class="cms-home-banner" href="${escapeCms(item.linkUrl || "#products")}" aria-label="${escapeCms(item.title)}"><img src="${escapeCms(item.imageUrl)}" alt="${escapeCms(item.title)}" loading="lazy" decoding="async">${item.title ? `<span>${escapeCms(item.title)}</span>` : ""}</a>`).join("");
  const productMarkup = productSections.map((section) => {
    const ids = Array.isArray(section.content?.productIds) ? new Set(section.content.productIds.map(String)) : null;
    const chosen = ids ? products.filter((item) => ids.has(String(item.id))) : [];
    return chosen.length ? `<section class="cms-home-product-section"><div><h2>${escapeCms(section.title)}</h2>${section.subtitle ? `<p>${escapeCms(section.subtitle)}</p>` : ""}</div>${createProductGrid({ items: chosen.slice(0, 8), pageSize: 8 })}</section>` : "";
  }).join("");
  return `<section class="cms-home-banners" data-cms-home-banners>${noticeMarkup}${bannerMarkup ? `<div class="cms-home-banner-grid">${bannerMarkup}</div>` : ""}${productMarkup}</section>`;
}

function escapeCms(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char])); }

async function loadCmsFromApi({ onRevalidate } = {}) {
  try {
    const payload = await getCachedPublicJson(`${API_BASE_URL}/cms`, {
      ttlMs: PUBLIC_CMS_CACHE_TTL, maxStaleMs: 24 * 60 * 60 * 1000, staleWhileRevalidate: true,
      fetchOptions: { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) },
      onRevalidate: (freshPayload) => onRevalidate?.(getListFromApiPayload(freshPayload, "items"))
    });
    return getListFromApiPayload(payload, "items");
  } catch (error) { if (error?.code !== "NAVIGATION_ABORT") console.error("Không tải được nội dung cửa hàng:", error); return []; }
}

async function loadBrandsFromApi({ onRevalidate } = {}) {
  try {
    const payload = await getCachedPublicJson(`${API_BASE_URL}/brands?limit=80`, {
      ttlMs: PUBLIC_BRAND_CACHE_TTL,
      maxStaleMs: 24 * 60 * 60 * 1000,
      staleWhileRevalidate: true,
      fetchOptions: { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) },
      onRevalidate: (freshPayload) => onRevalidate?.(getListFromApiPayload(freshPayload, "brands"))
    });
    return getListFromApiPayload(payload, "brands");
  } catch (error) {
    if (error?.code !== "NAVIGATION_ABORT") console.error("Không tải được thương hiệu:", error);
    return [];
  }
}

async function loadPromotionsFromApi({ onRevalidate } = {}) {
  try {
    const payload = await getCachedPublicJson(`${API_BASE_URL}/promotions/flash-sales`, {
      ttlMs: PUBLIC_PROMOTION_CACHE_TTL,
      maxStaleMs: 5 * 60 * 1000,
      staleWhileRevalidate: true,
      fetchOptions: { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) },
      onRevalidate: (freshPayload) => onRevalidate?.(getListFromApiPayload(freshPayload, "campaigns"))
    });
    return getListFromApiPayload(payload, "campaigns");
  } catch (error) {
    if (error?.code !== "NAVIGATION_ABORT") console.error("Không tải được chương trình khuyến mãi:", error);
    return [];
  }
}

function getHomeProductSignature(products = []) {
  return JSON.stringify((products || []).map(({ id, price, salePrice, stock, name, image }) => [id, price, salePrice, stock, name, image]));
}

function renderHomeContent(target, products, categories, brands = [], cms = [], promotions = []) {
  window.__homepageProducts = products;
  target.innerHTML = createPremiumHomepageMarkup(products, categories, brands, cms, promotions);
  target.dataset.loaded = "true";
  delete target.dataset.interactionsInitialized;
  initializeHomeContent(target);
}

function initializeHomeContent(target) {
  if (target.dataset.interactionsInitialized === "true") return;
  target.dataset.interactionsInitialized = "true";
  bindPromotionExpiryRefresh();
  setupRevealAnimation(target);
  initHeroComponent(target);
  initProductGrid(target);
  initFlashSaleSection(target);
  initFeaturedProductsSection(target);
  initNewArrivalSection(target);
  initBestSellerSection(target);
  initBrandShowcaseSection(target);
  initCustomerReviewsSection(target);
  initCategoryShowcaseToggle(target);
  bindHomeSectionResizeHandler();
  window.dispatchEvent(new CustomEvent("customer:home-sections-ready"));
}

function bindPromotionExpiryRefresh() {
  if (promotionExpiryRefreshBound) return;
  promotionExpiryRefreshBound = true;
  window.addEventListener("flash-sale:expired", () => {
    if (promotionExpiryRefresh) return;
    promotionExpiryRefresh = (async () => {
      const response = await fetch(`${API_BASE_URL}/promotions/flash-sales?refresh=${Date.now()}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) throw new Error(`Flash sale refresh failed (${response.status}).`);
      const payload = await response.json();
      const promotions = getListFromApiPayload(payload, "campaigns");
      const target = document.querySelector("[data-home-content]");
      if (!target?.isConnected || !homePageDataCache?.products) return;
      homePageDataCache = { ...homePageDataCache, promotions };
      renderHomeContent(target, homePageDataCache.products, homePageDataCache.categories || [], homePageDataCache.brands || [], homePageDataCache.cms || [], promotions);
    })().catch((error) => console.error("Không thể làm mới chương trình Flash Sale:", error)).finally(() => {
      promotionExpiryRefresh = null;
    });
  });
}

function initCategoryShowcaseToggle(root = document) {
  root.querySelectorAll("[data-category-showcase-section]").forEach((section) => {
    if (section.dataset.categoryToggleBound === "true") {
      return;
    }

    const button = section.querySelector("[data-category-toggle]");
    const extraItems = Array.from(section.querySelectorAll("[data-category-extra]"));

    if (!button || !extraItems.length) {
      return;
    }

    section.dataset.categoryToggleBound = "true";
    const expandLabel = button.dataset.expandLabel || "Xem t\u1ea5t c\u1ea3";
    const collapseLabel = button.dataset.collapseLabel || "Thu g\u1ecdn";

    const syncExpandedState = (expanded) => {
      section.dataset.categoryExpanded = String(expanded);
      extraItems.forEach((item) => {
        item.hidden = !expanded;
      });
      button.textContent = expanded ? collapseLabel : expandLabel;
    };

    syncExpandedState(false);

    button.addEventListener("click", () => {
      syncExpandedState(section.dataset.categoryExpanded !== "true");
    });
  });
}

function createHomeErrorState() {
  return `
    <section class="customer-empty-state" data-reveal>
      <h2>Không thể tải trang chủ</h2>
      <p>Đã xảy ra lỗi khi tải sản phẩm. Vui lòng thử lại sau.</p>
      <button class="customer-button" type="button" data-home-retry>Thử lại</button>
    </section>
  `;
}

export function initHomePage(root = document) {
  const target = root.querySelector("[data-home-content]");

  if (!target) {
    return;
  }

  if (target.dataset.loaded === "true") {
    initializeHomeContent(target);
    return Promise.resolve();
  }

  return loadHomePage(target);
}
function createPremiumHomepageMarkup(products = productCatalog, categories = [], brands = [], cms = [], promotions = []) {
  const uniqueProducts = applyActivePromotionPrices(uniqueProductsById(products), promotions);
  clampHomeSectionPages(uniqueProducts, categories);
  const saleProducts = getDiscountProducts(uniqueProducts);
  const featuredProducts = uniqueProducts;
  const newProducts = getNewestProducts(uniqueProducts);
  const bestSellerProducts = getBestSellerProducts(uniqueProducts);
  const jewelryProducts = getJewelryProducts(uniqueProducts, categories);
  return `
    ${createCmsHero(cms)}
    ${createCmsHomeBanners(cms, uniqueProducts)}
    ${createCmsAboutSection(cms)}

    <section id="promotion" class="premium-section" data-reveal>
      ${createFlashSaleMarkup(uniqueProducts, promotions, {
    title: contentShape.flashSale.eyebrow,
    subtitle: contentShape.flashSale.subtitle,
    page: getHomeSectionPage("flashSale"),
    pageSize: getHomeSectionPageSize("flashSale"),
    onPageChange: "handleHomeFlashSalePage"
  })}
    </section>

    <section id="featured-product" class="premium-section" data-reveal>
      ${createFeaturedProductsSection({
    title: "Sản phẩm nổi bật",
    description: "Lựa chọn đặc sắc để nâng tầm tủ đồ với phong thái tự tin và tinh tế.",
    actionText: "Xem chi tiết",
    actionHref: "#story",
    items: featuredProducts,
    page: getHomeSectionPage("featured"),
    totalPages: getHomeSectionTotalPages("featured", featuredProducts),
    pageSize: getHomeSectionPageSize("featured"),
    onPageChange: "handleHomeFeaturedPage"
  })}
    </section>

    <section id="new-arrival" class="premium-section" data-reveal>
      ${createNewArrivalSection({
    title: "Hàng mới",
    description: "Những thiết kế mới tươi tắn cho phong cách chuyển động hiện đại và trang phục hàng ngày nâng tầm.",
    actionText: "Khám phá",
    actionHref: "#products",
    items: newProducts,
    page: getHomeSectionPage("newArrival"),
    totalPages: getHomeSectionTotalPages("newArrival", newProducts),
    pageSize: getHomeSectionPageSize("newArrival"),
    onPageChange: "handleHomeNewArrivalPage"
  })}
    </section>

    <section id="best-seller" class="premium-section" data-reveal>
      ${createBestSellerSection({
    title: "Bán chạy",
    description: "Các bộ sưu tập cân bằng giữa sự thoải mái, phom dáng và tính linh hoạt.",
    actionText: "Mua hàng bán chạy",
    actionHref: "#products",
    items: bestSellerProducts,
    page: getHomeSectionPage("bestSeller"),
    totalPages: getHomeSectionTotalPages("bestSeller", bestSellerProducts),
    pageSize: getHomeSectionPageSize("bestSeller"),
    onPageChange: "handleHomeBestSellerPage"
  })}
    </section>

    <section id="collection" class="premium-section" data-reveal>
      ${createCategoryShowcaseSection({
    title: "Danh m\u1ee5c",
    description: "Duy\u1ec7t theo phong c\u00e1ch, ch\u1ee9c n\u0103ng v\u00e0 m\u00f9a m\u1ed9t c\u00e1ch thu\u1eadn ti\u1ec7n.",
    actionText: "Xem t\u1ea5t c\u1ea3",
    collapseText: "Thu g\u1ecdn",
    categories: getHomeCategories(categories),
    initialVisible: 8
  })}
    </section>

    <section id="jewelry" class="premium-section" data-reveal>
      <div class="section-heading">
        <div>
          <h2>Trang sức</h2>
          <p>Khám phá các mẫu dây chuyền được lấy trực tiếp từ danh mục sản phẩm.</p>
        </div>
      </div>
      ${createProductGrid({
        items: jewelryProducts,
        empty: jewelryProducts.length === 0,
        page: getHomeSectionPage("jewelry"),
        totalPages: getHomeSectionTotalPages("jewelry", jewelryProducts),
        pageSize: getHomeSectionPageSize("jewelry"),
        onPageChange: "handleHomeJewelryPage"
      })}
    </section>

    <section id="brand" class="premium-section" data-reveal>
      ${createBrandShowcaseSection({
    title: "Thương hiệu",
    description: "Những nhãn hàng uy tín và dấu ấn riêng tạo nên phong cách.",
    brands
  })}
    </section>

    <section id="reviews" class="premium-section" data-reveal>
      ${createCustomerReviewsSection({
    title: "Đánh giá",
    description: "Trải nghiệm được thiết kế để cảm giác trực quan, tinh tế và đáng tin cậy.",
  })}
    </section>

  `;
}

function createFlashSaleMarkup(products = [], promotions = [], options = {}) {
  const pricedProducts = applyActivePromotionPrices(products, promotions);
  const campaign = chooseVisibleCampaign(promotions, pricedProducts);
  const items = campaign
    ? pricedProducts.filter((product) => product.__activeCampaign?.id === campaign.id)
    : getDiscountProducts(pricedProducts);
  return createFlashSaleSection({
    title: options.title || campaign?.name || contentShape.flashSale.title,
    subtitle: options.subtitle || contentShape.flashSale.subtitle,
    items,
    empty: items.length === 0,
    page: options.page || 1,
    totalPages: getHomeSectionTotalPages("flashSale", items),
    pageSize: options.pageSize || getHomeSectionPageSize("flashSale"),
    onPageChange: options.onPageChange || "handleHomeFlashSalePage",
    campaign,
    endsAt: campaign?.endsAt || null
  });
}

function chooseVisibleCampaign(campaigns = [], products = []) {
  const now = Date.now();
  return (Array.isArray(campaigns) ? campaigns : [])
    .filter((campaign) => new Date(campaign.startsAt).getTime() <= now
      && new Date(campaign.endsAt).getTime() > now
      && products.some((product) => product.__activeCampaign?.id === campaign.id))
    .sort((a, b) => new Date(a.endsAt).getTime() - new Date(b.endsAt).getTime())[0] || null;
}

function applyActivePromotionPrices(products = [], campaigns = []) {
  const now = Date.now();
  const active = (Array.isArray(campaigns) ? campaigns : []).filter((campaign) =>
    new Date(campaign.startsAt).getTime() <= now && new Date(campaign.endsAt).getTime() > now
  );
  if (!active.length) return products;
  return products.map((product) => {
    const basePrice = Number(product.salePrice ?? product.price ?? 0);
    if (!(basePrice > 0)) return product;
    const matching = [];
    for (const campaign of active) {
      if (campaign.quantityLimit != null && Number(campaign.soldQuantity) >= Number(campaign.quantityLimit)) continue;
      for (const rule of campaign.rules || []) {
        const productMatch = rule.productId != null && Number(rule.productId) === Number(product.id) && rule.variantId == null;
        const categoryMatch = rule.categoryId != null && Number(rule.categoryId) === Number(product.categoryId);
        const brandMatch = rule.brandName && normalizeCategoryKey(rule.brandName) === normalizeCategoryKey(product.brand);
        const hasRuleCapacity = rule.quantityLimit == null || Number(rule.soldQuantity) < Number(rule.quantityLimit);
        if (hasRuleCapacity && (productMatch || categoryMatch || brandMatch)) {
          matching.push({ campaign, rule, specificity: productMatch ? 1 : categoryMatch ? 3 : 4 });
        }
      }
    }
    if (!matching.length) return product;
    const best = matching.map(({ campaign, rule, specificity }) => {
      const amount = campaign.discountType === "percentage"
        ? basePrice * Number(campaign.discountValue || 0) / 100
        : Number(campaign.discountValue || 0);
      return { campaign, rule, specificity, price: Math.max(0, Math.min(basePrice, Math.round(basePrice - amount))) };
    }).sort((a, b) => a.price - b.price
      || a.specificity - b.specificity
      || Number(b.campaign.discountValue) - Number(a.campaign.discountValue)
      || Number(a.campaign.id) - Number(b.campaign.id))[0];
    if (best.price >= basePrice) return product;
    return {
      ...product,
      __activeCampaign: best.campaign,
      price: best.price,
      salePrice: best.price,
      finalPrice: best.price,
      comparePrice: basePrice,
      discount: Math.round((basePrice - best.price) / basePrice * 100),
      badge: "FLASH SALE"
    };
  });
}

function isJewelryProduct(product = {}) {
  const normalize = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const searchable = `${normalize(product.name)} ${normalize(product.category)} ${normalize(product.categoryName)} ${normalize(product.categoryCode)} ${normalize(product.categorySlug)}`;
  return searchable.includes("day chuyen") || searchable.includes("trang suc") || searchable.includes("trang-suc") || searchable.includes("jewelry");
}

function createSkeletonShell() {
  return `
    <section class="premium-hero skeleton-shell" data-reveal>
      <div class="skeleton-block skeleton-title"></div>
      <div class="skeleton-block skeleton-copy"></div>
      <div class="skeleton-block skeleton-copy short"></div>
      <div class="skeleton-row">
        <div class="skeleton-pill"></div>
        <div class="skeleton-pill"></div>
      </div>
    </section>
    <section class="premium-section skeleton-section" data-reveal>
      <div class="skeleton-block skeleton-title"></div>
      <div class="product-grid">
        ${createSkeletonCards(4)}
      </div>
    </section>
  `;
}

function createSkeletonCards(count) {
  return Array.from({ length: count }, () => `
    <div class="skeleton-card">
      <div class="skeleton-media"></div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line short"></div>
    </div>
  `).join("");
}

function uniqueProductsById(items = []) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter((item) => {
    const key = String(item?.id ?? item?.productId ?? item?.product_id ?? "").trim();
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const homeSectionPages = { flashSale: 1, featured: 1, newArrival: 1, bestSeller: 1, jewelry: 1 };
let homeSectionColumnCount = getResponsiveHomeColumnCount();
let homeResizeHandlerBound = false;

function getResponsiveHomeColumnCount() {
  const width = Number(globalThis.innerWidth || 1440);
  if (width <= 560) return 1;
  if (width <= 900) return 2;
  if (width <= 1099) return 3;
  if (width <= 1439) return 4;
  return 5;
}

function getHomeSectionPageSize(section = "") {
  const columns = Math.max(1, Number(homeSectionColumnCount || getResponsiveHomeColumnCount()));
  return ["flashSale", "newArrival", "bestSeller"].includes(section) ? columns : columns * 2;
}

function getHomeSectionPage(section) {
  return Math.max(1, Number(homeSectionPages[section] || 1));
}

function getHomeSectionTotalPages(section, items = []) {
  return Math.max(1, Math.ceil(uniqueProductsById(items).length / getHomeSectionPageSize(section)));
}

function getHomeSectionItems(section, products = [], categories = []) {
  const uniqueProducts = uniqueProductsById(products);
  const saleProducts = getHomeFlashSaleProducts(uniqueProducts, homePageDataCache?.promotions || []);

  switch (section) {
    case "flashSale":
      return saleProducts;
    case "bestSeller":
      return getBestSellerProducts(uniqueProducts);
    case "jewelry":
      return getJewelryProducts(uniqueProducts, categories);
    case "newArrival":
      return getNewestProducts(uniqueProducts);
    case "featured":
    default:
      return uniqueProducts;
  }
}

function getHomeFlashSaleProducts(products = [], promotions = []) {
  const pricedProducts = applyActivePromotionPrices(uniqueProductsById(products), promotions);
  const campaign = chooseVisibleCampaign(promotions, pricedProducts);
  return campaign
    ? pricedProducts.filter((product) => product.__activeCampaign?.id === campaign.id)
    : getDiscountProducts(pricedProducts);
}

function clampHomeSectionPage(section, items = []) {
  const totalPages = getHomeSectionTotalPages(section, items);
  homeSectionPages[section] = Math.min(Math.max(1, getHomeSectionPage(section)), totalPages);
}

function clampHomeSectionPages(products = [], categories = []) {
  Object.keys(homeSectionPages).forEach((section) => {
    clampHomeSectionPage(section, getHomeSectionItems(section, products, categories));
  });
}

function rerenderHomeSection(section, page, options = {}) {
  const data = homePageDataCache;
  const categories = data?.categories || [];
  const items = getHomeSectionItems(section, data?.products || [], categories);
  const totalPages = getHomeSectionTotalPages(section, items);
  homeSectionPages[section] = Math.min(Math.max(1, Number(page || 1)), totalPages);
  const sectionId = { flashSale: "promotion", featured: "featured-product", newArrival: "new-arrival", bestSeller: "best-seller", jewelry: "jewelry" }[section];
  const sectionNode = document.getElementById(sectionId);
  const current = sectionNode?.querySelector("[data-product-grid-shell]");
  if (!sectionNode || !current || !data) return;

  current.outerHTML = createProductGrid({
    items,
    page: getHomeSectionPage(section),
    totalPages,
    pageSize: getHomeSectionPageSize(section),
    onPageChange: {
      flashSale: "handleHomeFlashSalePage",
      featured: "handleHomeFeaturedPage",
      newArrival: "handleHomeNewArrivalPage",
      bestSeller: "handleHomeBestSellerPage",
      jewelry: "handleHomeJewelryPage"
    }[section]
  });
  initProductGrid(sectionNode);
  if (options.scroll !== false) {
    scrollHomeSectionIntoView(sectionNode);
  }
}

function scrollHomeSectionIntoView(sectionNode) {
  const header = document.querySelector(".customer-header, header");
  const offset = (header?.getBoundingClientRect().height || 0) + 16;
  const top = window.scrollY + sectionNode.getBoundingClientRect().top - offset;
  window.scrollTo({ top: Math.max(0, top), left: 0, behavior: "auto" });
}

function bindHomeSectionResizeHandler() {
  if (homeResizeHandlerBound) return;
  homeResizeHandlerBound = true;
  let resizeTimer = null;

  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      const nextColumnCount = getResponsiveHomeColumnCount();
      if (nextColumnCount === homeSectionColumnCount) return;
      homeSectionColumnCount = nextColumnCount;
      const data = homePageDataCache;
      if (!data) return;
      clampHomeSectionPages(data.products, data.categories);
      Object.keys(homeSectionPages).forEach((section) => rerenderHomeSection(section, getHomeSectionPage(section), { scroll: false }));
    }, 120);
  });
}

function getDiscountProducts(products = []) {
  return uniqueProductsById(products)
    .map((product) => ({
      ...product,
      discount: getProductDiscountPercent(product)
    }))
    .filter((product) => getProductDiscountPercent(product) > 0)
    .sort((left, right) => {
      const discountDifference = getProductDiscountPercent(right) - getProductDiscountPercent(left);
      if (discountDifference !== 0) return discountDifference;
      return compareNewestProducts(left, right);
    });
}

function getProductDiscountPercent(product = {}) {
  const originalPrice = getProductOriginalPrice(product);
  const salePrice = getProductSalePrice(product);

  if (!(originalPrice > 0) || !(salePrice >= 0) || salePrice >= originalPrice) {
    return 0;
  }

  return Math.round(((originalPrice - salePrice) / originalPrice) * 100);
}

function getProductOriginalPrice(product = {}) {
  const value = Number(product.comparePrice ?? product.originalPrice ?? product.original_price ?? product.priceOriginal ?? product.price_original ?? product.regularPrice ?? product.regular_price ?? product.price ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function getProductSalePrice(product = {}) {
  const value = Number(product.salePrice ?? product.sale_price ?? product.finalPrice ?? product.final_price ?? product.price ?? 0);
  return Number.isFinite(value) ? value : 0;
}

const HOME_NEW_ARRIVAL_LIMIT = 12;

function getNewestProducts(products = []) {
  return uniqueProductsById(products)
    .slice()
    .sort(compareNewestProducts)
    .slice(0, HOME_NEW_ARRIVAL_LIMIT);
}

function getBestSellerProducts(products = []) {
  return uniqueProductsById(products)
    .filter((product) => getProductSoldCount(product) > 0)
    .sort((left, right) => {
      const soldDifference = getProductSoldCount(right) - getProductSoldCount(left);
      if (soldDifference !== 0) return soldDifference;
      return compareNewestProducts(left, right);
    });
}

function compareNewestProducts(left = {}, right = {}) {
  const dateDifference = getProductCreatedTime(right) - getProductCreatedTime(left);
  if (dateDifference !== 0) return dateDifference;
  return getProductIdRank(right) - getProductIdRank(left);
}

function getProductCreatedTime(product = {}) {
  const value = product.createdAt || product.created_at || product.createdDate || product.created_date || 0;
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

function getProductSoldCount(product = {}) {
  const value = Number(product.sold ?? product.soldCount ?? product.sold_count ?? product.da_ban ?? product.so_luong_da_ban ?? 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function getProductIdRank(product = {}) {
  const rawId = String(product.id ?? product.productId ?? product.product_id ?? "");
  const numericId = Number(rawId);
  if (Number.isFinite(numericId)) return numericId;
  const trailingNumber = Number(rawId.match(/(\d+)$/)?.[1] || 0);
  return Number.isFinite(trailingNumber) ? trailingNumber : 0;
}

function getJewelryProducts(products = [], categories = []) {
  const matchers = getJewelryCategoryMatchers(categories);
  return uniqueProductsById(products).filter((product) => isProductInCategory(product, matchers));
}

function getJewelryCategoryMatchers(categories = []) {
  const normalizedCategories = Array.isArray(categories) ? categories : [];
  const jewelryCategories = normalizedCategories.filter((category) => isJewelryCategory(category));
  return {
    ids: new Set(jewelryCategories.map((category) => String(category.id ?? "").trim()).filter(Boolean)),
    codes: new Set(jewelryCategories.flatMap((category) => [
      category.code,
      category.categoryCode,
      category.slug
    ]).map(normalizeCategoryKey).filter(Boolean)),
    names: new Set(jewelryCategories.map((category) => normalizeCategoryKey(category.name)).filter(Boolean))
  };
}

function isJewelryCategory(category = {}) {
  return [
    category.code,
    category.categoryCode,
    category.slug,
    category.name
  ].map(normalizeCategoryKey).some((value) => value === "trang-suc" || value.includes("trang-suc") || value === "jewelry");
}

function isProductInCategory(product = {}, matchers = getJewelryCategoryMatchers()) {
  const productCategoryId = String(product.categoryId ?? product.category_id ?? product.category?.id ?? "").trim();
  if (productCategoryId && matchers.ids?.has(productCategoryId)) return true;

  const productCodes = [
    product.categoryCode,
    product.category_code,
    product.categorySlug,
    product.category_slug,
    product.category?.code,
    product.category?.slug
  ].map(normalizeCategoryKey).filter(Boolean);
  if (productCodes.some((value) => matchers.codes?.has(value) || value === "trang-suc" || value.includes("trang-suc") || value === "jewelry")) {
    return true;
  }

  const productNames = [
    product.category,
    product.categoryName,
    product.category_name,
    product.category?.name
  ].map(normalizeCategoryKey).filter(Boolean);
  if (productNames.some((value) => matchers.names?.has(value) || value === "trang-suc" || value.includes("trang-suc"))) {
    return true;
  }

  return normalizeCategoryKey(product.name).includes("day-chuyen");
}

function normalizeCategoryKey(value = "") {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0111/g, "d")
    .replace(/\u0110/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
window.handleHomeFlashSalePage = (page) => rerenderHomeSection("flashSale", page);
window.handleHomeFeaturedPage = (page) => rerenderHomeSection("featured", page);
window.handleHomeNewArrivalPage = (page) => rerenderHomeSection("newArrival", page);
window.handleHomeBestSellerPage = (page) => rerenderHomeSection("bestSeller", page);
window.handleHomeJewelryPage = (page) => rerenderHomeSection("jewelry", page);

window.handleProductGridPage = function handleProductGridPage(page) {
  const target = document.querySelector("[data-home-content]");
  if (!target) {
    return;
  }

  const current = target.querySelector("[data-product-grid-shell]");
  if (!current) {
    return;
  }

  const products = window.__homepageProducts || productCatalog;
  current.outerHTML = createProductGrid({
    items: products,
    page,
    totalPages: Math.ceil(products.length / getHomeSectionPageSize("featured")),
    pageSize: getHomeSectionPageSize("featured"),
    onPageChange: "handleProductGridPage"
  });
  initProductGrid(target);
};

function setupRevealAnimation(root) {
  if (!root) return;

  const revealItems = [
    ...(root.matches?.("[data-reveal]") ? [root] : []),
    ...root.querySelectorAll("[data-reveal]")
  ];
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const supportsObserver = typeof window.IntersectionObserver === "function";

  if (reducedMotion || !supportsObserver) {
    for (const item of revealItems) {
      item.classList.remove("reveal-pending");
      item.classList.add("is-visible");
    }
    return;
  }

  if (!homeRevealObserver) {
    try {
      homeRevealObserver = new window.IntersectionObserver((entries, currentObserver) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.remove("reveal-pending");
          entry.target.classList.add("is-visible");
          pendingHomeRevealNodes.delete(entry.target);
          currentObserver.unobserve(entry.target);
        });
      }, { threshold: 0.12 });
    } catch {
      for (const item of revealItems) {
        item.classList.remove("reveal-pending");
        item.classList.add("is-visible");
      }
      return;
    }
  }

  for (const pending of pendingHomeRevealNodes) {
    if (pending.isConnected) continue;
    homeRevealObserver.unobserve(pending);
    pendingHomeRevealNodes.delete(pending);
  }

  for (const item of revealItems) {
    if (item.classList.contains("is-visible")) continue;
    item.classList.add("reveal-pending");
    if (pendingHomeRevealNodes.has(item)) continue;
    pendingHomeRevealNodes.add(item);
    homeRevealObserver.observe(item);
  }
}

