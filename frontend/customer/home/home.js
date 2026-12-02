import { createProductGrid, initProductGrid } from "../components/product-grid/product-grid.js?v=20261202-instant-cart-v1";
import { createHeroComponent, initHeroComponent } from "../components/hero/hero.js?v=20260730-hero-refresh";
import { createFlashSaleSection, initFlashSaleSection } from "../components/flash-sale/flash-sale.js";
import { createFeaturedProductsSection, initFeaturedProductsSection } from "../components/featured-products/featured-products.js";
import { createNewArrivalSection, initNewArrivalSection } from "../components/new-arrival/new-arrival.js";
import { createBestSellerSection, initBestSellerSection } from "../components/best-seller/best-seller.js";
import { createCategoryShowcaseSection } from "../components/category-showcase/category-showcase.js";
import { createBrandShowcaseSection, initBrandShowcaseSection } from "../components/brand-showcase/brand-showcase.js?v=20261202-scroll-performance-v1";
import { createCustomerReviewsSection, initCustomerReviewsSection } from "../components/customer-reviews/customer-reviews.js?v=20261202-scroll-performance-v1";
import { getCachedPublicJson } from "../assets/js/public-catalog-cache.js";

const API_BASE_URL = globalThis.FASHION_API_BASE_URL ?? (
  ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
    ? "http://localhost:5000/api/v1"
    : "https://nl-store.onrender.com/api/v1"
);
const API_ORIGIN = globalThis.FASHION_API_ORIGIN ?? API_BASE_URL.replace(/\/api\/v1\/?$/, "");
const PUBLIC_CATEGORY_CACHE_TTL = 5 * 60 * 1000;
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
  reviews: [
    { quote: "Trải nghiệm mượt mà, tinh tế và phù hợp với phong cách sống hiện đại.", author: "Mina, London" },
    { quote: "Nhanh chóng, tinh tế và bố cục đẹp mắt từ đầu đến cuối.", author: "Noah, Sydney" },
    { quote: "Mỗi phần đều được chăm chút kỹ lưỡng và rất đáng tin cậy.", author: "Alicia, Toronto" }
  ]
};

const productCatalog = [
  { id: "s1", name: "Áo khoác linen nhẹ", category: "Áo khoác", image: "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=900&q=80", price: 1290000, comparePrice: 1590000, discount: 19, rating: 4.8, sold: 184, badge: "MỚI", inStock: true },
  { id: "s2", name: "Áo len dáng ôm", category: "Lớp phối", image: "https://images.unsplash.com/photo-1496747611176-843222e1e57c?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1512436991641-6745cdb1723f?auto=format&fit=crop&w=900&q=80", price: 890000, comparePrice: 1190000, discount: 25, rating: 4.7, sold: 142, badge: "HOT", inStock: true },
  { id: "s3", name: "Áo khoác trench mềm", category: "Cơ bản", image: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=900&q=80", price: 1090000, comparePrice: 1390000, discount: 21, rating: 4.9, sold: 267, badge: "GIẢM GIÁ", inStock: true },
  { id: "s4", name: "Túi tote tối giản", category: "Phụ kiện", image: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80", price: 760000, comparePrice: 920000, discount: 17, rating: 4.6, sold: 92, badge: "MỚI", inStock: true },
  { id: "s5", name: "Áo khoác tiện dụng đô thị", category: "Áo khoác", image: "https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=900&q=80", price: 1490000, comparePrice: 1790000, discount: 16, rating: 4.8, sold: 221, badge: "HOT", inStock: true },
  { id: "s6", name: "Túi xách sang trọng", category: "Phụ kiện", image: "https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1523170335258-f5ed11844a49?auto=format&fit=crop&w=900&q=80", price: 1160000, comparePrice: 1380000, discount: 15, rating: 4.7, sold: 111, badge: "GIẢM GIÁ", inStock: true },
  { id: "s7", name: "Áo sơ mi hiện đại", category: "Nam", image: "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1496747611176-843222e1e57c?auto=format&fit=crop&w=900&q=80", price: 940000, comparePrice: 1120000, discount: 16, rating: 4.5, sold: 88, badge: "MỚI", inStock: false },
  { id: "s8", name: "Bộ knit studio", category: "Bộ sưu tập", image: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=900&q=80", hoverImage: "https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=900&q=80", price: 1360000, comparePrice: 1640000, discount: 17, rating: 4.9, sold: 154, badge: "MỚI", inStock: true }
];


const FALLBACK_PRODUCT_IMAGE =
  "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=900&q=80";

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
    rating: Number(product.ratingAverage ?? product.rating_average ?? product.rating ?? 4.8),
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
    return `<div class="customer-container customer-page-shell" data-home-content data-loaded="true">${createPremiumHomepageMarkup(homePageDataCache.products, homePageDataCache.categories || [])}</div>`;
  }
  return `
    <div class="customer-container customer-page-shell" data-home-content>
      ${createSkeletonShell()}
    </div>
  `;
}

let homePageDataCache = null;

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
    const productsPromise = loadProductsFromApi({
      onRevalidate: (products) => {
        latestProducts = products;
        if (!rendered || !target.isConnected) return;
        homePageDataCache = { ...(homePageDataCache || {}), products };
        if (getHomeProductSignature(window.__homepageProducts) !== getHomeProductSignature(products)) {
          renderHomeContent(target, products, homePageDataCache.categories || []);
        }
      }
    });

    const initialProducts = await productsPromise;
    const products = latestProducts || initialProducts;
    if (!target.isConnected) return;
    if (!products.length) throw new Error("Public product catalog is unavailable.");

    const categories = homePageDataCache?.categories || [];
    homePageDataCache = { products, categories };
    renderHomeContent(target, products, categories);
    rendered = true;

    categoriesPromise.then((freshCategories) => {
      if (!target.isConnected) return;
      homePageDataCache = { ...(homePageDataCache || {}), products: latestProducts || products, categories: freshCategories };
      updateHomeCategories(target, freshCategories);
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
}

function getHomeProductSignature(products = []) {
  return JSON.stringify((products || []).map(({ id, price, salePrice, stock, name, image }) => [id, price, salePrice, stock, name, image]));
}

function renderHomeContent(target, products, categories) {
  window.__homepageProducts = products;
  target.innerHTML = createPremiumHomepageMarkup(products, categories);
  target.dataset.loaded = "true";
  delete target.dataset.interactionsInitialized;
  initializeHomeContent(target);
}

function initializeHomeContent(target) {
  if (target.dataset.interactionsInitialized === "true") return;
  target.dataset.interactionsInitialized = "true";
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
function createPremiumHomepageMarkup(products = productCatalog, categories = []) {
  const uniqueProducts = uniqueProductsById(products);
  clampHomeSectionPages(uniqueProducts, categories);
  const saleProducts = getDiscountProducts(uniqueProducts);
  const featuredProducts = uniqueProducts;
  const newProducts = getNewestProducts(uniqueProducts);
  const bestSellerProducts = getBestSellerProducts(uniqueProducts);
  const jewelryProducts = getJewelryProducts(uniqueProducts, categories);
  return `
    ${createHeroComponent()}

    <section id="promotion" class="premium-section" data-reveal>
      ${createFlashSaleSection({
    title: contentShape.flashSale.eyebrow,
    subtitle: contentShape.flashSale.subtitle,
    items: saleProducts,
    page: getHomeSectionPage("flashSale"),
    totalPages: getHomeSectionTotalPages("flashSale", saleProducts),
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
    brands: [
      { name: "AURELIA" },
      { name: "ATLAS" },
      { name: "NOVA" },
      { name: "LINO" },
      { name: "MERCER" },
      { name: "ORION" }
    ]
  })}
    </section>

    <section id="reviews" class="premium-section" data-reveal>
      ${createCustomerReviewsSection({
    title: "Đánh giá",
    description: "Trải nghiệm được thiết kế để cảm giác trực quan, tinh tế và đáng tin cậy.",
    reviews: [
      { name: "Mina Lee", role: "Biên tập phong cách", content: "Trải nghiệm thật sự được chăm chút như chính những sản phẩm mình đang mua.", rating: 5 },
      { name: "Noah Kim", role: "Khách hàng thường xuyên", content: "Mọi thứ dễ duyệt và cảm giác sang trọng vẫn được giữ nguyên từ đầu đến cuối.", rating: 5 },
      { name: "Alicia Tran", role: "Giám đốc sáng tạo", content: "Một cửa hàng được thiết kế vừa thư thái vừa giúp chọn lựa sản phẩm trở nên dễ dàng.", rating: 5 },
      { name: "Jules Carter", role: "Người mua cao cấp", content: "Cách kể chuyện về sản phẩm và bố cục đều đẹp, trực quan và dễ hiểu.", rating: 5 }
    ]
  })}
    </section>

  `;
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
  const saleProducts = getDiscountProducts(uniqueProducts);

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
  const revealItems = root.querySelectorAll("[data-reveal]");

  if (!("IntersectionObserver" in window)) {
    revealItems.forEach((item) => item.classList.add("is-visible"));
    return;
  }

  const observer = new IntersectionObserver((entries, currentObserver) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        currentObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });

  revealItems.forEach((item) => observer.observe(item));
}

