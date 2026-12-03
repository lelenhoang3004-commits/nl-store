import { formatRating } from "../../../assets/js/rating-format.js?v=20261203-rating-format-v1";

const defaultProduct = {
  id: "product-1",
  name: "Áo khoác cấu trúc tối giản",
  category: "Áo khoác",
  image: "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=900&q=80",
  imageAlt: "Sản phẩm thời trang cao cấp",
  hoverImage: "https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=900&q=80",
  price: 1290000,
  comparePrice: 1590000,
  discount: 19,
  rating: null,
  ratingCount: 0,
  sold: 184,
  badge: "MỚI",
  inStock: true,
  isWishlist: false,
  isCompare: false
};

export function normalizeProductCardData(product = {}) {
  const rawVariantCount = product.variantCount ?? product.variant_count ?? (Array.isArray(product.variants) ? product.variants.length : undefined);
  const hasVariantMetadata = product.hasVariantMetadata ?? product.has_variant_metadata ?? (
    product.hasVariants !== undefined
    || product.has_variants !== undefined
    || rawVariantCount !== undefined
  );
  return {
    ...defaultProduct,
    ...product,
    image: globalThis.normalizeImageUrl?.(product.thumbnailUrl || product.thumbnail_url || product.image || product.imageUrl || product.image_url) ?? (product.thumbnailUrl || product.thumbnail_url || product.image || product.imageUrl || product.image_url || defaultProduct.image),
    hoverImage: product.hoverImage ? (globalThis.normalizeImageUrl?.(product.hoverImage) ?? product.hoverImage) : "",
    price: product.price ?? defaultProduct.price,
    comparePrice: product.comparePrice ?? defaultProduct.comparePrice,
    discount: product.discount ?? defaultProduct.discount,
    rating: product.rating_average ?? product.ratingAverage ?? product.rating ?? null,
    ratingCount: Number(product.rating_count ?? product.ratingCount ?? 0),
    sold: product.sold ?? defaultProduct.sold,
    badge: product.badge ?? defaultProduct.badge,
    inStock: product.inStock ?? defaultProduct.inStock,
    stock: Number(product.stock ?? (product.inStock === false ? 0 : 1)),
    salePrice: product.salePrice ?? product.sale_price ?? null,
    finalPrice: Number(product.finalPrice ?? product.final_price ?? product.salePrice ?? product.sale_price ?? product.price ?? defaultProduct.price),
    thumbnailUrl: globalThis.normalizeImageUrl?.(product.thumbnailUrl || product.thumbnail_url || product.image) ?? (product.thumbnailUrl || product.thumbnail_url || product.image || defaultProduct.image),
    imageUrl: globalThis.normalizeImageUrl?.(product.imageUrl || product.image_url || product.image) ?? (product.imageUrl || product.image_url || product.image || defaultProduct.image),
    selectedImageUrl: globalThis.normalizeImageUrl?.(product.selectedImageUrl || product.selected_image_url || product.image) ?? (product.selectedImageUrl || product.selected_image_url || product.image || defaultProduct.image),
    sku: product.sku ?? product.productSku ?? product.product_sku ?? "",
    variantCount: Number(rawVariantCount ?? 0),
    hasVariants: Boolean(product.hasVariants ?? product.has_variants ?? Number(rawVariantCount ?? 0) > 0),
    hasVariantMetadata: Boolean(hasVariantMetadata),
    isWishlist: Boolean(product.isWishlist),
    isCompare: Boolean(product.isCompare)
  };
}

export function createProductCard(product) {
  const item = normalizeProductCardData(product);
  const priceText = formatCurrency(item.price);
  const comparePriceText = item.comparePrice ? formatCurrency(item.comparePrice) : "";
  const badgeText = item.discount ? "GIẢM GIÁ" : item.badge;
  const badgeClass = `product-badge ${getBadgeClass(badgeText)}`;
  const stockState = getStockState(item);
  const stockLabel = stockState.label;
  const fallbackImage = escapeHtml(globalThis.FASHION_IMAGE_PLACEHOLDER || "");

  return `
    <article class="product-card ds-hover" data-product-card="${item.id}"
      data-product-name="${escapeHtml(item.name)}"
      data-product-sku="${escapeHtml(item.sku || "") }"
      data-product-image-url="${escapeHtml(item.selectedImageUrl || item.image || "") }"
      data-product-unit-price="${Number(item.finalPrice ?? item.price ?? 0)}"
      data-product-has-variant-metadata="${item.hasVariantMetadata ? "true" : "false"}"
      data-product-has-variants="${item.hasVariants ? "true" : "false"}"
      data-product-variant-count="${Number(item.variantCount || 0)}"
      data-product-stock="${Number(item.stock || 0)}">
      <div class="product-card-media-wrap">
        <a class="product-media" href="#product-detail/${item.id}" aria-label="${escapeHtml(item.name)}">
          <span class="product-badge-cluster">
            <span class="${badgeClass}">${escapeHtml(badgeText)}</span>
            ${item.discount ? `<span class="product-discount">-${escapeHtml(item.discount)}%</span>` : ""}
          </span>
          <img class="product-media-image primary-image" src="${fallbackImage}" data-product-image-src="${escapeHtml(item.image)}" alt="${escapeHtml(item.imageAlt || item.name)}" loading="lazy" decoding="async" data-product-image-derivative="thumbnail" data-product-image>
          ${item.hoverImage ? `<img class="product-media-image secondary-image" src="${fallbackImage}" data-product-image-src="${escapeHtml(item.hoverImage)}" alt="${escapeHtml(item.imageAlt || item.name)} alternate" loading="lazy" decoding="async" data-product-image-derivative="thumbnail" data-product-image>` : ""}
        </a>
        <div class="product-card-actions" aria-label="Hành động sản phẩm">
          <button class="icon-pill product-action-btn ${item.isWishlist ? "is-active" : ""}" type="button" aria-label="Thêm vào yêu thích" data-wishlist-toggle="${item.id}">
            <i class="${item.isWishlist ? "fa-solid" : "fa-regular"} fa-heart" aria-hidden="true"></i>
          </button>
          <a class="icon-pill product-action-btn" href="#product-detail/${item.id}" aria-label="Xem sản phẩm">
            <i class="fa-regular fa-eye" aria-hidden="true"></i>
          </a>
        </div>
      </div>

      <div class="product-card-content">
        <div class="product-card-meta">
          <span class="ds-tag">${escapeHtml(item.category)}</span>
          <span class="product-stock ${stockState.className}">${stockLabel}</span>
        </div>
        <h3><a href="#product-detail/${item.id}">${escapeHtml(item.name)}</a></h3>
        <div class="product-rating${item.ratingCount ? " has-reviews" : " is-default-rating"}" aria-label="${item.ratingCount ? `Điểm xếp hạng thực tế ${formatRating(item.rating)} trên 5, ${item.ratingCount} lượt chấm` : "5 sao, chưa có lượt chấm sao thực tế"}">
          <span>${renderStars(item.ratingCount ? Number(item.rating) : 5)}</span><small>${item.ratingCount ? `${formatRating(item.rating)} · ${item.ratingCount} lượt` : `5 · chưa có lượt chấm`}</small>
        </div>
        <div class="product-price-row">
          <div class="product-price-group">
            <strong>${priceText}</strong>
            ${comparePriceText ? `<del>${comparePriceText}</del>` : ""}
            <span class="product-sold">${escapeHtml(item.sold)} đã bán</span>
          </div>
        </div>
        <div class="product-card-button-row">
          <button class="ds-button product-card-button" type="button" data-add-to-cart data-product-id="${item.id}">
            Thêm giỏ
          </button>
          <button class="ds-button product-card-button product-card-buy-now" type="button"
            data-buy-now
            data-product-id="${item.id}"
            data-product-name="${escapeHtml(item.name)}"
            data-product-price="${Number(item.price || 0)}"
            data-product-sale-price="${item.salePrice !== null && item.salePrice !== undefined ? Number(item.salePrice) : ""}"
            data-product-final-price="${Number(item.finalPrice || item.price || 0)}"
            data-product-thumbnail-url="${escapeHtml(item.thumbnailUrl || item.image || "")}"
            data-product-image-url="${escapeHtml(item.imageUrl || item.image || "")}"
            data-product-selected-image-url="${escapeHtml(item.selectedImageUrl || item.image || "")}"
            data-product-variant-count="${Number(item.variantCount || 0)}"
            data-product-has-variants="${item.hasVariants ? "true" : "false"}"
            data-product-stock="${Number(item.stock || 0)}">
            Mua ngay
          </button>
        </div>
      </div>
    </article>
  `;
}

export function createProductCardSkeleton(count = 4) {
  return Array.from({ length: count }, () => `
    <article class="product-card product-card-skeleton" aria-hidden="true">
      <div class="product-card-media-wrap">
        <div class="skeleton-media product-skeleton-media"></div>
      </div>
      <div class="product-card-content">
        <div class="skeleton-line"></div>
        <div class="skeleton-line short"></div>
        <div class="skeleton-line short"></div>
      </div>
    </article>
  `).join("");
}

export function initProductCard(root = document) {
  root.querySelectorAll("[data-product-card]").forEach((card) => {
    card.addEventListener("mouseenter", () => card.classList.add("is-hovered"));
    card.addEventListener("mouseleave", () => card.classList.remove("is-hovered"));
  });
}

function escapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatCurrency(value) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0
  }).format(value);
}

function renderStars(rating) {
  const full = Math.max(0, Math.min(5, Math.round(rating || 0)));
  return "&#9733;".repeat(full) + "&#9734;".repeat(5 - full);
}


function getStockState(item) {
  const stock = Number(item.stock || 0);
  if (!item.inStock || stock <= 0) {
    return { className: "out-of-stock", label: "H\u1ebft h\u00e0ng" };
  }
  if (stock <= 5) {
    return { className: "low-stock", label: "S\u1eafp h\u1ebft" };
  }
  return { className: "in-stock", label: "C\u00f2n h\u00e0ng" };
}
function getBadgeClass(badge) {
  switch (String(badge || "").toUpperCase()) {
    case "HOT":
    case "BÁN CHẠY":
      return "is-hot";
    case "SALE":
    case "GIẢM GIÁ":
      return "is-sale";
    case "OUT OF STOCK":
    case "HẾT HÀNG":
      return "is-soldout";
    default:
      return "is-new";
  }
}
