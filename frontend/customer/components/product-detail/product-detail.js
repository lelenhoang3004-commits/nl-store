import { formatRating } from "../../../assets/js/rating-format.js?v=20261203-rating-format-v1";
import { createProductGrid, initProductGrid } from "../product-grid/product-grid.js?v=20261207-mobile-pagination-v1";
import { notifyWarning } from "../../../assets/js/notify.js";
import { getCachedPublicJson, getCachedPublicJsonSnapshot } from "../../assets/js/public-catalog-cache.js";
import { createProductReviewsSection, initProductReviews } from "../product-reviews/product-reviews.js?v=20261203-rating-format-v1";
import { customerApi, customerAuth } from "../../assets/js/customer-auth.js?v=20261207-customer-session-v1";
import { openSizeAssistant } from "../../size-assistant/size-assistant-modal.js?v=20261206-size-assistant-v1";

const API_BASE_URL = globalThis.FASHION_API_BASE_URL ?? (
  ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
    ? "http://localhost:5000/api/v1"
    : "https://nl-store.onrender.com/api/v1"
);
const API_ORIGIN = globalThis.FASHION_API_ORIGIN ?? API_BASE_URL.replace(/\/api\/v1\/?$/, "");
const FALLBACK_PRODUCT_IMAGE = "https://placehold.co/900x1125/f1f5f9/334155?text=Fashion+Store";
const APPAREL_SIZE_RANK = new Map(["XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "XXXXL", "4XL", "XXXXXL", "5XL"].map((size, index) => [size, index]));

export function createProductDetailPage(productId = "") {
  return `
    <div class="customer-container customer-page-shell" data-product-detail-page data-product-id="${escapeAttr(productId)}">
      <section class="premium-section product-detail-loading">
        <div class="skeleton-media"></div>
        <div>
          <div class="skeleton-line"></div>
          <div class="skeleton-line short"></div>
          <div class="skeleton-line"></div>
        </div>
      </section>
      <section class="premium-section product-detail-related" data-product-detail-related>
        <div class="section-heading"><div><h2>Sản phẩm liên quan</h2></div></div>
        <p data-related-content>Danh sách sản phẩm liên quan sẽ tải sau.</p>
      </section>
    </div>
  `;
}

export async function initProductDetailPage(root = document, productId = "", options = {}) {
  const target = root.querySelector("[data-product-detail-page]");

  if (!target) {
    return;
  }

  if (!productId) {
    renderError(target, "Không tìm thấy mã sản phẩm.");
    return;
  }

  target.dataset.productId = String(productId);
  const detailUrl = `${API_BASE_URL}/products/${encodeURIComponent(productId)}`;
  const cachedPayload = getCachedPublicJsonSnapshot(detailUrl, { maxStaleMs: 10 * 60 * 1000 })?.data;
  const cachedProduct = cachedPayload?.data?.product;
  if (cachedProduct && String(cachedProduct.id) === String(productId)) {
    renderProductCore(target, cachedProduct, false, options);
  } else if (!target.querySelector("[data-product-detail]") && options.previewProduct) {
    renderProductCore(target, options.previewProduct, false, options);
  }

  try {
    const payload = await loadProduct(productId, {
      onCache: (cached) => {
        const product = cached?.data?.product;
        if (target.isConnected && String(product?.id) === String(productId)) renderProductCore(target, product, false, options);
      }
    });
    if (!target.isConnected || target.dataset.productId !== String(productId)) return;
    renderProductCore(target, payload, true, options);
    loadRelatedProducts(payload).then((relatedProducts) => {
      if (!target.isConnected || target.dataset.productId !== String(productId)) return;
      renderRelatedProducts(target, relatedProducts);
    }).catch((error) => {
      if (error?.code === "NAVIGATION_ABORT" || !target.isConnected || target.dataset.productId !== String(productId)) return;
      renderRelatedError(target);
    });
  } catch (error) {
    if (error?.code === "NAVIGATION_ABORT" || !target.isConnected || target.dataset.productId !== String(productId)) return;
    const verification = target.querySelector("[data-product-verification]");
    if (verification) {
      verification.innerHTML = `Không xác minh được giá và tồn kho. <button type="button" class="customer-button secondary" data-product-detail-retry>Thử lại</button>`;
      target.querySelector("[data-product-detail-retry]")?.addEventListener("click", () => initProductDetailPage(root, productId, options), { once: true });
      return;
    }
    renderError(target, error.message || "Không tải được chi tiết sản phẩm.");
    target.querySelector("[data-product-detail-retry]")?.addEventListener("click", () => initProductDetailPage(root, productId, options), { once: true });
  }
}

function renderProductCore(target, product, verified, options) {
  const markup = createProductDetailMarkup(product, verified);
  const existing = target.querySelector("[data-product-detail]");
  if (existing) existing.outerHTML = markup;
  else target.querySelector(".product-detail-loading")?.insertAdjacentHTML("beforebegin", markup);
  target.querySelector(".product-detail-loading")?.remove();
  const core = target.querySelector("[data-product-detail]");
  if (core) {
    initProductDetailInteractions(core, product, { ...options, verified });
    initProductGrid(core);
    initProductReviews(target, product.id);
    if (verified) {
      const initialPrice = getInitialProductPrice(product, getSelectableVariants(Array.isArray(product.variants) ? product.variants : [])).activePrice;
      void refreshProductRewardsEstimate(core, initialPrice, 1);
    }
  }
}

async function refreshProductRewardsEstimate(root, unitPrice, quantity = 1) {
  const panel = root.querySelector("[data-product-rewards-estimate]");
  if (!panel || !customerAuth.isAuthenticated()) {
    if (panel) panel.hidden = true;
    return;
  }
  const requestId = Number(panel.dataset.requestId || 0) + 1;
  panel.dataset.requestId = String(requestId);
  const eligibleAmount = Math.max(0, Math.round(Number(unitPrice || 0) * Math.max(1, Number(quantity || 1))));
  const params = new URLSearchParams({ eligibleMerchandiseAmount: String(eligibleAmount), requestedPoints: "0" });
  try {
    const response = await customerApi(`/rewards/checkout-options?${params}`, { routeScoped: false });
    if (!panel.isConnected || Number(panel.dataset.requestId) !== requestId) return;
    const data = response?.data || {};
    if (!data.isEnabled) { panel.hidden = true; return; }
    panel.innerHTML = `<i class="fa-solid fa-award" aria-hidden="true"></i><span>Dự kiến tích <strong>${new Intl.NumberFormat("vi-VN").format(data.projectedEarnPoints || 0)} điểm</strong> khi đơn hoàn tất và thanh toán <small>Hạng ${escapeHtml(data.tierCode || "Member")} · Tỷ lệ ${Number(data.earnRatePercent || 0)}%</small></span>`;
    panel.hidden = false;
  } catch {
    if (panel.isConnected && Number(panel.dataset.requestId) === requestId) panel.hidden = true;
  }
}

function renderRelatedProducts(target, relatedProducts = []) {
  const section = target.querySelector("[data-product-detail-related]");
  if (!section) return;
  window.__productDetailRelatedProducts = relatedProducts;
  section.innerHTML = `<div class="section-heading"><div><h2>Sản phẩm liên quan</h2><p>Sản phẩm cùng danh mục.</p></div></div>${relatedProducts.length
    ? createProductGrid({ items: relatedProducts, page: 1, totalPages: Math.max(1, Math.ceil(relatedProducts.length / 8)), onPageChange: "handleProductDetailRelatedPage" })
    : `<article class="customer-card" style="padding:24px;">Chưa có sản phẩm liên quan.</article>`}`;
  initProductGrid(section);
}

function renderRelatedError(target) {
  const content = target.querySelector("[data-related-content]");
  if (!content) return;
  content.innerHTML = `Chưa tải được sản phẩm liên quan. <button type="button" class="customer-button secondary" data-related-retry>Thử lại</button>`;
  content.querySelector("[data-related-retry]")?.addEventListener("click", () => {
    const product = target.querySelector("[data-product-detail]")?.dataset.productId;
    if (!product) return;
    loadProduct(product).then(loadRelatedProducts).then((items) => renderRelatedProducts(target, items)).catch(() => renderRelatedError(target));
  }, { once: true });
}

function createProductDetailMarkup(product, verified = false) {
  const images = getProductImages(product);
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const selectableVariants = getSelectableVariants(variants);
  const displayPrice = getInitialProductPrice(product, selectableVariants);
  const activePrice = displayPrice.activePrice;
  const comparePrice = displayPrice.comparePrice;
  const colors = getVariantColors(product, selectableVariants);
  const variantLabels = getVariantLabels(product);
  const hasVariantSizes = selectableVariants.some((variant) => String(variant.size || "").trim());

  return `
    <section class="premium-section product-detail" data-product-detail data-product-id="${escapeAttr(product.id)}">
      <div class="product-detail-gallery">
        <div class="product-detail-main-image" data-product-zoom>
          <img src="${escapeAttr(globalThis.getImageDerivativeUrl?.(images[0], "medium") || images[0])}" data-product-image-fallback-src="${escapeAttr(images[0])}" alt="${escapeAttr(product.name)}" loading="eager" decoding="async" fetchpriority="high" data-product-main-image data-product-image>
        </div>
        <div class="product-detail-thumbs" aria-label="Thư viện ảnh sản phẩm">
          ${images.map((image, index) => `
            <button class="product-detail-thumb ${index === 0 ? "is-active" : ""}" type="button" data-product-thumb="${escapeAttr(image)}" aria-label="Ảnh ${index + 1}">
              <img src="${globalThis.FASHION_IMAGE_PLACEHOLDER}" data-product-image-src="${escapeAttr(image)}" alt="${escapeAttr(product.name)} ${index + 1}" loading="lazy" decoding="async" data-product-image-derivative="thumbnail" data-product-image>
            </button>
          `).join("")}
        </div>
      </div>

      <article class="product-detail-info">
        <div class="product-detail-meta">
          <span class="ds-tag">${escapeHtml(product.categoryName || "Chưa phân loại")}</span>
          <span class="product-stock ${verified ? (Number(product.stock || 0) > 0 ? "in-stock" : "out-of-stock") : ""}" data-product-variant-stock>
            ${verified ? (Number(product.stock || 0) > 0 ? `${Number(product.stock)} tồn kho` : "Hết hàng") : "Đang xác minh tồn kho"}
          </span>
        </div>
        <h1>${escapeHtml(product.name)}</h1>
        ${createProductRatingSummary(product)}
        <p class="product-detail-sku">SKU: ${escapeHtml(product.sku || "N/A")}</p>

        <div class="product-detail-price">
          <strong>${formatCurrency(activePrice)}</strong>
          ${comparePrice ? `<del>${formatCurrency(comparePrice)}</del>` : ""}
        </div>
        <div class="product-detail-rewards-estimate" data-product-rewards-estimate hidden></div>
        ${verified ? "" : `<p data-product-verification role="status">Giá hiển thị đã tải trước đó; đang xác minh giá và tình trạng hàng.</p>`}

        <dl class="product-detail-specs">
          <div><dt>Danh mục</dt><dd>${escapeHtml(product.categoryName || "Chưa cập nhật")}</dd></div>
          <div><dt>Thương hiệu</dt><dd>${escapeHtml(product.brand || "Chưa cập nhật")}</dd></div>
          <div><dt>Đã bán</dt><dd>${Number(product.sold || 0)}</dd></div>
        </dl>

        ${createProductAttributeBox(product)}

        <div class="product-detail-options">
          ${variants.length && selectableVariants.length ? `
            ${colors.length ? `<div class="product-detail-option-group"><span>Màu sắc</span><div class="product-detail-option-list" data-variant-colors>
              ${colors.map((color) => `<button class="product-detail-option is-color${isLightColorOption(color) ? " is-light-swatch" : ""}" type="button" data-variant-color="${escapeAttr(color.name)}"><i style="background:${escapeAttr(color.code || "#94a3b8")}"></i><span>${escapeHtml(color.name)}</span><span class="product-detail-option-check" aria-hidden="true">&#10003;</span></button>`).join("")}
            </div></div>` : ""}
            ${hasVariantSizes ? `<div class="product-detail-option-group"><div class="product-detail-size-heading"><span>${escapeHtml(variantLabels.sizeLabel)}</span><button type="button" data-size-assistant-open><i class="fa-solid fa-ruler-combined" aria-hidden="true"></i> Tìm size phù hợp</button></div><div class="product-detail-option-list" data-variant-sizes>${colors.length ? `<small>${escapeHtml(variantLabels.waitingLabel)}</small>` : createVariantSizeButtons(selectableVariants)}</div></div>` : ""}
          ` : variants.length
            ? `<div class="product-detail-option-group product-detail-no-variants" role="status"><p>Thông tin biến thể của sản phẩm chưa hợp lệ hoặc hiện không còn hàng.</p></div>`
            : `<div class="product-detail-option-group product-detail-no-variants"><p>Sản phẩm hiện chưa có biến thể.</p></div>`}
          <label class="product-detail-quantity">
            <span>Số lượng</span>
            <div class="product-quantity-control" data-quantity-control>
              <button type="button" class="customer-qty-btn" data-qty-dec aria-label="Giảm">−</button>
              <input type="number" min="1" max="${Math.max(1, Number(product.stock || 1))}" value="1" data-product-quantity>
              <button type="button" class="customer-qty-btn" data-qty-inc aria-label="Tăng">+</button>
            </div>
          </label>
        </div>

        <div class="product-detail-actions">
          <button class="customer-button" type="button" data-product-detail-add-to-cart ${!verified || (!variants.length && Number(product.stock || 0) <= 0) ? "disabled" : ""}>
            <i class="fa-solid fa-bag-shopping" aria-hidden="true"></i>
            <span>Thêm vào giỏ</span>
          </button>
          <button class="customer-button product-detail-buy-now" type="button" data-product-detail-buy-now ${!verified || (!variants.length && Number(product.stock || 0) <= 0) ? "disabled" : ""}>
            <i class="fa-solid fa-credit-card" aria-hidden="true"></i>
            <span>Thanh toán</span>
          </button>
        </div>

        <div class="product-detail-description">
          <h2>Mô tả</h2>
          <p>${escapeHtml(product.description || product.shortDescription || "Sản phẩm chưa có mô tả.")}</p>
        </div>

        <div class="product-detail-tags">
          <h2>Thẻ</h2>
          <div>
            ${(product.tags || []).length
              ? product.tags.map((tag) => `<span class="ds-tag">${escapeHtml(tag)}</span>`).join("")
              : `<span class="ds-tag">Chưa có thẻ</span>`}
          </div>
        </div>
      </article>
    </section>
    ${createProductReviewsSection(product.id)}
  `;
}


window.handleProductDetailRelatedPage = function handleProductDetailRelatedPage(page) {
  const section = document.querySelector(".product-detail-related");
  const current = section?.querySelector("[data-product-grid-shell]");
  const items = window.__productDetailRelatedProducts || [];
  if (!section || !current) return;
  current.outerHTML = createProductGrid({
    items,
    page,
    totalPages: Math.max(1, Math.ceil(items.length / 8)),
    onPageChange: "handleProductDetailRelatedPage"
  });
  initProductGrid(section);
  section.scrollIntoView({ behavior: "smooth", block: "start" });
};
function getInitialProductPrice(product, variants = []) {
  const availableVariants = variants.filter((variant) => variant.status === "active");
  if (availableVariants.length) {
    const pricedVariants = availableVariants.map((variant) => {
      const price = variant.price === null || variant.price === undefined ? Number(product.price || 0) : Number(variant.price);
      const salePrice = variant.salePrice === null || variant.salePrice === undefined ? null : Number(variant.salePrice);
      return { activePrice: salePrice ?? price, comparePrice: salePrice !== null ? price : null };
    }).sort((left, right) => left.activePrice - right.activePrice);
    return pricedVariants[0];
  }
  const price = Number(product.price || 0);
  const salePrice = product.salePrice === null || product.salePrice === undefined ? null : Number(product.salePrice);
  return { activePrice: salePrice ?? price, comparePrice: salePrice !== null ? price : null };
}

function createOptionGroup(label, name, options) {
  if (!options.length) {
    return `
      <div class="product-detail-option-group">
        <span>${label}</span>
        <p>Chưa có dữ liệu ${label.toLowerCase()} từ API.</p>
      </div>
    `;
  }

  return `
    <div class="product-detail-option-group">
      <span>${label}</span>
      <div class="product-detail-option-list">
        ${options.map((option, index) => `
          <label class="product-detail-option ${name === "color" ? "is-color" : ""}">
            <input type="radio" name="${name}" value="${escapeAttr(option.value)}" ${index === 0 ? "checked" : ""}>
            ${name === "color" ? `<i style="background:${escapeAttr(option.value)}"></i>` : ""}
            <span>${escapeHtml(option.label)}</span>
          </label>
        `).join("")}
      </div>
    </div>
  `;
}

function initProductDetailInteractions(root, product, options = {}) {
  const mainImage = root.querySelector("[data-product-main-image]");
  const zoomTarget = root.querySelector("[data-product-zoom]");
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const galleryIsSelectable = isSelectableGalleryProduct(product, variants);
  const variantLabels = getVariantLabels(product);
  const activeVariants = getSelectableVariants(variants);
  const requiresColor = Boolean(root.querySelector("[data-variant-colors]"));
  const requiresSize = activeVariants.some((variant) => String(variant.size || "").trim());
  const thumbs = root.querySelector(".product-detail-thumbs");
  if (galleryIsSelectable && thumbs) {
    thumbs.classList.add("is-selectable");
    thumbs.insertAdjacentHTML("beforebegin", '<p class="product-detail-sample-label">Chọn mẫu</p>');
  }

  // remember the selected gallery image (resolved URL) so it can be sent with add-to-cart
  let selectedImageUrl = getProductImages(product)[0];

  root.querySelectorAll("[data-product-thumb]").forEach((button) => {
    button.setAttribute("aria-pressed", button.classList.contains("is-active") ? "true" : "false");
    button.addEventListener("click", () => {
      root.querySelectorAll("[data-product-thumb]").forEach((thumb) => {
        thumb.classList.remove("is-active");
        thumb.setAttribute("aria-pressed", "false");
      });
      button.classList.add("is-active");
      button.setAttribute("aria-pressed", "true");
      // dataset holds the raw attribute (may be escaped); use it as the selected image URL
      selectedImageUrl = button.dataset.productThumb || selectedImageUrl;
      const thumbnail = button.querySelector("img[data-product-image-src]");
      if (thumbnail) {
        thumbnail.dataset.productImageFallbackSrc = globalThis.normalizeImageUrl?.(thumbnail.dataset.productImageSrc) ?? thumbnail.dataset.productImageSrc;
        thumbnail.src = globalThis.getImageDerivativeUrl?.(thumbnail.dataset.productImageSrc, "thumbnail") || thumbnail.dataset.productImageFallbackSrc;
        thumbnail.removeAttribute("data-product-image-src");
      }
      mainImage.dataset.productImageFallbackSrc = selectedImageUrl;
      mainImage.src = globalThis.getImageDerivativeUrl?.(selectedImageUrl, "medium") || selectedImageUrl;
    });
  });

  zoomTarget?.addEventListener("mousemove", (event) => {
    const rect = zoomTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;

    mainImage.style.transformOrigin = `${x}% ${y}%`;
    mainImage.style.transform = "scale(1.8)";
  });

  zoomTarget?.addEventListener("mouseleave", () => {
    mainImage.style.transformOrigin = "center";
    mainImage.style.transform = "scale(1)";
  });

  const addButton = root.querySelector("[data-product-detail-add-to-cart]");
  const buyNowButton = root.querySelector("[data-product-detail-buy-now]");
  const quantityInput = root.querySelector("[data-product-quantity]");
  const qtyIncBtn = root.querySelector("[data-qty-inc]");
  const qtyDecBtn = root.querySelector("[data-qty-dec]");
  const stockLabel = root.querySelector("[data-product-variant-stock]");
  let selectedColor = null;
  let selectedVariant = null;
  let quantity = Number(quantityInput?.value || 1);
  const updateRewardsEstimate = () => {
    const unitPrice = Number(selectedVariant?.salePrice ?? selectedVariant?.price ?? product.salePrice ?? product.price ?? 0);
    void refreshProductRewardsEstimate(root, unitPrice, Math.max(1, quantity));
  };

  root.querySelector("[data-size-assistant-open]")?.addEventListener("click", () => {
    void openSizeAssistant({
      product,
      color: selectedColor || "",
      onApply: (size, recommendedVariants = []) => {
        const candidates = recommendedVariants.length ? recommendedVariants : activeVariants.filter((variant) => variant.size === size);
        const variant = candidates.find((item) => item.size === size && Number(item.stock) > 0
          && (!selectedColor || item.color === selectedColor))
          || activeVariants.find((item) => item.size === size && Number(item.stock) > 0);
        if (!variant) { notifyWarning("Size được gợi ý hiện không còn hàng. Vui lòng chọn size khác."); return false; }
        if (requiresColor && variant.color !== selectedColor) {
          const colorButton = [...root.querySelectorAll("[data-variant-color]")].find((button) => button.dataset.variantColor === variant.color);
          colorButton?.click();
        }
        const sizeButton = [...root.querySelectorAll("[data-variant-size]")].find((button) => button.dataset.variantSize === variant.size);
        if (!sizeButton || sizeButton.disabled) { notifyWarning("Không thể áp dụng biến thể này. Vui lòng chọn lại màu và size."); return false; }
        sizeButton.click();
        return true;
      }
    });
  });

  function getCurrentMaxStock() {
    return Number(selectedVariant?.stock ?? product.stock ?? 0);
  }

  function getAvailableVariantsForColor(color) {
    return activeVariants.filter((variant) => !requiresColor || variant.color === color);
  }

  function clearSelectionError(type) {
    const selector = type === "color" ? "[data-variant-colors]" : "[data-variant-sizes]";
    const group = root.querySelector(selector)?.closest(".product-detail-option-group");
    group?.classList.remove("is-invalid");
  }

  function clearSelectionHighlight(type) {
    const selector = type === "color" ? "[data-variant-colors]" : "[data-variant-sizes]";
    const group = root.querySelector(selector)?.closest(".product-detail-option-group");
    group?.classList.remove("is-selection-highlighted");
  }

  function clearSelectionErrors() {
    clearSelectionError("color");
    clearSelectionError("size");
  }

  function markSelectionError(type) {
    const selector = type === "color" ? "[data-variant-colors]" : "[data-variant-sizes]";
    const group = root.querySelector(selector)?.closest(".product-detail-option-group");
    group?.classList.add("is-invalid");
    return group;
  }

  function focusSelectionGroup(group) {
    if (!group) return;
    group.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusTarget = group.querySelector("button:not(:disabled), input:not(:disabled)") || group;
    focusTarget.focus?.({ preventScroll: true });
  }

  function updateVariantStockUi(stock) {
    if (!stockLabel) return;
    if (stock <= 0) stockLabel.textContent = "Hết hàng";
    else if (stock === 1) stockLabel.textContent = "Còn 1 sản phẩm";
    else if (stock <= 5) stockLabel.textContent = `Sắp hết hàng - chỉ còn ${stock} sản phẩm`;
    else stockLabel.textContent = `${stock} tồn kho`;
    stockLabel.className = `product-stock ${stock > 0 ? "in-stock" : "out-of-stock"}`;
  }

  function syncQuantityToStock(stock) {
    if (stock > 0 && quantity < 1) quantity = 1;
    if (stock <= 0) quantity = 0;
    if (stock > 0 && quantity > stock) quantity = stock;
    if (quantityInput) {
      quantityInput.max = String(Math.max(stock, 1));
      quantityInput.value = String(Math.max(quantity, stock > 0 ? 1 : 0));
    }
    renderQuantity();
  }

  function renderQuantity() {
    if (!quantityInput) return;
    quantityInput.value = String(quantity);
    const maxStock = getCurrentMaxStock();
    if (qtyIncBtn) qtyIncBtn.disabled = maxStock <= 0 || quantity >= maxStock;
    if (qtyDecBtn) qtyDecBtn.disabled = quantity <= 1;
    quantityInput.disabled = maxStock <= 0;
    const hasPurchasableVariant = activeVariants.some((variant) => Number(variant.stock) > 0);
    const waitingForVariant = hasPurchasableVariant && !selectedVariant;
    const noPurchasableVariant = variants.length > 0 && !hasPurchasableVariant;
    const shouldDisableAction = options.verified !== true || noPurchasableVariant || (!waitingForVariant && (maxStock <= 0 || quantity < 1 || quantity > maxStock));
    if (addButton) addButton.disabled = shouldDisableAction;
    if (buyNowButton) buyNowButton.disabled = shouldDisableAction;
  }

  function handleQuantityChange(value) {
    let nextQty = Number(value);
    const maxStock = getCurrentMaxStock();
    if (maxStock <= 0) {
      quantity = 0;
      notifyWarning("Sản phẩm này đã hết hàng");
      renderQuantity();
      return;
    }
    if (!Number.isInteger(nextQty) || nextQty < 1) nextQty = 1;
    if (nextQty > maxStock) {
      nextQty = maxStock;
      notifyWarning(`Chỉ còn ${maxStock} sản phẩm trong kho`);
    }
    quantity = nextQty;
    clearSelectionError("quantity");
    renderQuantity();
    updateRewardsEstimate();
  }

  function increaseQuantity() {
    const maxStock = getCurrentMaxStock();
    if (quantity >= maxStock) { notifyWarning(`Chỉ còn ${maxStock} sản phẩm trong kho`); return; }
    quantity += 1; renderQuantity(); updateRewardsEstimate();
  }

  function decreaseQuantity() { if (quantity <= 1) return; quantity -= 1; renderQuantity(); updateRewardsEstimate(); }

  function validateProductSelection() {
    if (options.verified !== true) {
      notifyWarning("Đang xác minh giá và tồn kho. Vui lòng thử lại sau ít giây.");
      return null;
    }
    clearSelectionErrors();
    if (variants.length) {
      const availableVariants = activeVariants.filter((variant) => Number(variant.stock) > 0);
      if (!availableVariants.length) {
        notifyWarning("Sản phẩm này đã hết hàng.");
        return null;
      }
      if (requiresColor && selectedColor
        && !availableVariants.some((variant) => variant.color === selectedColor)) {
        notifyWarning("Màu sắc này hiện đã hết hàng.");
        return null;
      }
      const missingColor = requiresColor && !selectedColor;
      const missingSize = requiresSize && !selectedVariant;
      if (missingColor || missingSize) {
        const firstInvalidGroup = missingColor ? markSelectionError("color") : markSelectionError("size");
        if (missingSize) markSelectionError("size");
        const message = missingColor && missingSize
          ? "Vui lòng chọn màu sắc và kích thước."
          : missingColor
            ? "Vui lòng chọn màu sắc sản phẩm."
            : "Vui lòng chọn kích thước sản phẩm.";
        notifyWarning(message);
        focusSelectionGroup(firstInvalidGroup);
        return null;
      }

      if (!selectedVariant) {
        notifyWarning("Vui lòng chọn size/màu sắc sản phẩm.");
        return null;
      }
      if (!isSelectableVariant(selectedVariant) || !activeVariants.some((variant) => String(variant.id) === String(selectedVariant.id))) {
        notifyWarning("Phiên bản sản phẩm không hợp lệ. Vui lòng chọn lại size và màu sắc.");
        return null;
      }
      if (Number(selectedVariant.stock || 0) <= 0) {
        notifyWarning("Sản phẩm này đã hết hàng");
        return null;
      }

      if ((requiresColor && selectedVariant.color !== selectedColor)
        || (requiresSize && !String(selectedVariant.size || "").trim())) {
        notifyWarning("Vui lòng chọn size/màu sắc sản phẩm.");
        return null;
      }
    }

    const maxStock = getCurrentMaxStock();
    if (maxStock <= 0) {
      notifyWarning("Sản phẩm này đã hết hàng");
      return null;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxStock) {
      notifyWarning("Vui lòng chọn số lượng hợp lệ.");
      quantity = Math.min(Math.max(Number(quantity) || 1, 1), maxStock);
      renderQuantity();
      return null;
    }

    return { maxStock, variant: selectedVariant, quantity: Number(quantity) };
  }

  const bindSizeButtons = (available) => {
    const sizeTarget = root.querySelector("[data-variant-sizes]");
    if (!sizeTarget) return;
    sizeTarget.querySelectorAll("[data-variant-size]").forEach((sizeButton) => sizeButton.addEventListener("click", () => {
      selectedVariant = available.find((variant) => variant.size === sizeButton.dataset.variantSize) || null;
      sizeTarget.querySelectorAll("[data-variant-size]").forEach((item) => item.classList.toggle("is-selected", item === sizeButton));
      clearSelectionError("size");
      clearSelectionHighlight("size");
      const stock = Number(selectedVariant?.stock || 0);
      updateVariantStockUi(stock);
      if (stock > 0) quantity = 1; else quantity = 0;
      syncQuantityToStock(stock);
      updateRewardsEstimate();
    }));
  };

  root.querySelectorAll("[data-variant-color]").forEach((button) => button.addEventListener("click", () => {
    selectedColor = button.dataset.variantColor;
    selectedVariant = null;
    root.querySelectorAll("[data-variant-color]").forEach((item) => item.classList.toggle("is-selected", item === button));
    clearSelectionError("color");
    clearSelectionHighlight("color");
    const available = getAvailableVariantsForColor(selectedColor);
    const sizeTarget = root.querySelector("[data-variant-sizes]");

    if (requiresSize && sizeTarget) {
      sizeTarget.innerHTML = createVariantSizeButtons(available);
      clearSelectionError("size");
      stockLabel.textContent = variantLabels.waitingLabel;
      bindSizeButtons(available);
      renderQuantity();
      updateRewardsEstimate();
      return;
    }

    selectedVariant = null;
    renderQuantity();
    updateRewardsEstimate();
  }));

  if (variants.length && !requiresColor) {
    bindSizeButtons(activeVariants);
  }

  if (options.focusVariantSelection && variants.length) {
    const selectionGroups = [...root.querySelectorAll("[data-variant-colors], [data-variant-sizes]")]
      .map((selector) => selector.closest(".product-detail-option-group"))
      .filter(Boolean);
    selectionGroups.forEach((group) => group.classList.add("is-selection-highlighted"));
    focusSelectionGroup(selectionGroups[0]);
  }

  quantityInput?.addEventListener("input", (e) => handleQuantityChange(e.target.value));
  qtyIncBtn?.addEventListener("click", () => increaseQuantity());
  qtyDecBtn?.addEventListener("click", () => decreaseQuantity());

  addButton?.addEventListener("click", async () => {
    const validation = validateProductSelection();
    if (!validation) return;

    const payload = variants.length ? {
      productId: product.id,
      variantId: validation.variant?.id || null,
      size: validation.variant?.size || null,
      color: validation.variant?.color || null,
      quantity: validation.quantity
    } : {
      product_id: product.id,
      variant_id: null,
      size: null,
      color: null,
      quantity: validation.quantity,
      ...(galleryIsSelectable ? { selected_image_url: selectedImageUrl } : {})
    };

    const unitPrice = validation.variant
      ? Number(validation.variant.salePrice ?? validation.variant.price ?? product.salePrice ?? product.price ?? 0)
      : Number(product.salePrice ?? product.price ?? 0);
    options.onAddToCart?.(payload, {
      productName: product.name,
      productSku: validation.variant?.sku || product.sku || "",
      productImageUrl: selectedImageUrl || product.thumbnailUrl || product.imageUrl || "",
      unitPrice,
      productStock: validation.maxStock
    });
  });

  buyNowButton?.addEventListener("click", () => {
    const validation = validateProductSelection();
    if (!validation) return;

    const unitPrice = validation.variant
      ? Number(validation.variant.salePrice ?? validation.variant.price ?? product.salePrice ?? product.price ?? 0)
      : Number(product.salePrice ?? product.price ?? 0);
    options.onBuyNow?.({
      product_id: Number(product.id),
      variant_id: validation.variant?.id || null,
      variant_key: validation.variant ? `${product.id}|${validation.variant.id}|${validation.variant.size}|${validation.variant.color}` : `${product.id}|base`,
      product_name: product.name,
      product_sku: validation.variant?.sku || product.sku || null,
      quantity: validation.quantity,
      unit_price: unitPrice,
      size: validation.variant?.size || null,
      color: validation.variant?.color || null,
      product_image_url: selectedImageUrl || product.thumbnailUrl || null,
      selected_image_url: !validation.variant && galleryIsSelectable ? selectedImageUrl : null
    });
  });

  renderQuantity();
}

function getVariantLabels(product = {}) {
  const searchable = normalizeProductText(`${product?.categoryName || product?.category?.name || product?.category || ""} ${product?.name || ""}`);
  if (searchable.includes("day chuyen")) return { sizeLabel: "Chọn chiều dài", waitingLabel: "Chọn màu để xem chiều dài còn hàng.", requiredMessage: "Vui lòng chọn chiều dài" };
  if (searchable.includes("dong ho")) return { sizeLabel: "Chọn kích thước mặt", waitingLabel: "Chọn màu để xem kích thước mặt còn hàng.", requiredMessage: "Vui lòng chọn kích thước mặt" };
  if (searchable.includes("mat kinh") || searchable.includes("kinh")) return { sizeLabel: "Chọn kiểu gọng", waitingLabel: "Chọn màu để xem kiểu gọng còn hàng.", requiredMessage: "Vui lòng chọn kiểu gọng" };
  return { sizeLabel: "Chọn kích thước", waitingLabel: "Chọn màu để xem kích thước còn hàng.", requiredMessage: "Vui lòng chọn kích thước" };
}

function getVariantColors(product = {}, variants = []) {
  return [...new Map(variants.filter((variant) => String(variant.color || "").trim()).map((variant) => [variant.color, { name: variant.color, code: variant.colorCode || variant.color_code || "#94a3b8" }])).values()];
}

function getSelectableVariants(variants = []) {
  return (Array.isArray(variants) ? variants : []).filter((variant) =>
    String(variant?.status || "").toLowerCase() === "active" && isSelectableVariant(variant)
  );
}

function isSelectableVariant(variant = {}) {
  const id = Number(variant.id);
  const stock = Number(variant.stock);
  return Number.isInteger(id) && id > 0
    && Boolean(String(variant.size || "").trim())
    && Boolean(String(variant.color || "").trim())
    && Number.isInteger(stock) && stock >= 0;
}

function createVariantSizeButtons(variants = []) {
  const activeVariants = variants.filter((variant) => variant.status === "active" && String(variant.size || "").trim());
  activeVariants.sort((left, right) => compareSizeOptions(left.size, right.size));
  return [...new Map(activeVariants.map((variant) => [variant.size, variant])).values()].map((variant) => `<button class="product-detail-option" type="button" data-variant-size="${escapeAttr(variant.size)}" ${Number(variant.stock) <= 0 ? "disabled" : ""}>${escapeHtml(variant.size)}${Number(variant.stock) <= 0 ? " · Hết hàng" : ""}</button>`).join("") || "<small>Không còn lựa chọn khả dụng.</small>";
}

function compareSizeOptions(left, right) {
  const leftLabel = String(left || "").trim();
  const rightLabel = String(right || "").trim();
  const leftNormalized = leftLabel.toUpperCase().replace(/[\s-]+/g, "");
  const rightNormalized = rightLabel.toUpperCase().replace(/[\s-]+/g, "");
  const leftRank = APPAREL_SIZE_RANK.get(leftNormalized);
  const rightRank = APPAREL_SIZE_RANK.get(rightNormalized);
  if (leftRank !== undefined && rightRank !== undefined) return leftRank - rightRank;

  const leftNumber = /^\d+(?:\.\d+)?$/.test(leftLabel) ? Number(leftLabel) : null;
  const rightNumber = /^\d+(?:\.\d+)?$/.test(rightLabel) ? Number(rightLabel) : null;
  if (leftNumber !== null && rightNumber !== null) return leftNumber - rightNumber;
  return leftLabel.localeCompare(rightLabel, undefined, { numeric: true, sensitivity: "base" });
}

function isLightColorOption(color = {}) {
  const name = normalizeProductText(color.name);
  const code = String(color.code || "").trim().toLowerCase();
  return name.includes("trang") || ["#fff", "#ffffff", "white", "rgb(255,255,255)", "rgb(255, 255, 255)"].includes(code);
}

function normalizeProductText(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function isSelectableGalleryProduct(product, variants = []) {
  if (variants.length) return false;
  return Boolean(product?.productAttributes && Object.keys(product.productAttributes).length);
}

function createProductAttributeBox(product) {
  const attributes = product.productAttributes;
  if (!attributes || typeof attributes !== "object") return "";
  const rows = [
    ["Chất liệu", attributes.material],
    ["Độ dài dây", attributes.chain_length],
    ["Loại mặt dây", attributes.pendant_type],
    ["Màu đá / màu mặt", attributes.stone_color],
    ["Kích thước mặt", attributes.pendant_size],
    ["Bảo hành", attributes.warranty]
  ].filter(([, value]) => String(value || "").trim());
  if (!rows.length) return "";
  return `<section class="product-detail-attributes" aria-labelledby="product-attribute-title">
    <h2 id="product-attribute-title">Thông tin dây chuyền</h2>
    <dl>${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>
  </section>`;
}

async function loadProduct(productId, options = {}) {
  const payload = await getCachedPublicJson(`${API_BASE_URL}/products/${encodeURIComponent(productId)}`, {
    ttlMs: 0,
    maxStaleMs: 10 * 60 * 1000,
    staleWhileRevalidate: true,
    revalidate: true,
    awaitRevalidation: true,
    requireFresh: true,
    onCache: options.onCache,
    fetchOptions: getPublicFetchOptions()
  });
  const product = payload?.data?.product;

  if (!product) {
    throw new Error("Không tìm thấy sản phẩm.");
  }

  return product;
}

async function loadRelatedProducts(product) {
  if (!product?.categoryId) {
    return [];
  }

  const url = new URL(`${API_BASE_URL}/products`);
  url.searchParams.set("categoryId", product.categoryId);
  url.searchParams.set("status", "active");
  url.searchParams.set("limit", "100");

  const payload = await getCachedPublicJson(url.toString(), {
    ttlMs: 30 * 1000,
    maxStaleMs: 10 * 60 * 1000,
    staleWhileRevalidate: true,
    fetchOptions: getPublicFetchOptions()
  });
  const products = payload?.data?.products || [];
  return products
    .filter((item, index, list) => String(item.id) !== String(product.id) && list.findIndex((candidate) => String(candidate.id) === String(item.id)) === index)
    .map(mapRelatedProduct);
}

function getPublicFetchOptions() {
  const routeSignal = window.__FASHION_CUSTOMER_ROUTE_SIGNAL__;
  const signals = routeSignal ? [routeSignal] : [];
  if (typeof AbortSignal.timeout === "function") signals.push(AbortSignal.timeout(20000));
  const signal = signals.length > 1 && typeof AbortSignal.any === "function"
    ? AbortSignal.any(signals)
    : signals[0];
  return { headers: { Accept: "application/json" }, credentials: "omit", signal };
}

function mapRelatedProduct(product = {}) {
  const price = Number(product.price || 0);
  const salePrice = product.salePrice ? Number(product.salePrice) : null;

  return {
    id: product.id,
    name: product.name,
    category: product.categoryName || "Sản phẩm",
    image: resolveAssetUrl(product.thumbnailUrl || product.thumbnail_url || getProductImages(product)[0]),
    hoverImage: "",
    price: salePrice || price,
    comparePrice: salePrice ? price : null,
    discount: salePrice && price > salePrice ? Math.round(((price - salePrice) / price) * 100) : 0,
    rating: product.ratingAverage ?? product.rating_average ?? product.rating ?? null,
    ratingCount: Number(product.ratingCount ?? product.rating_count ?? 0),
    sold: Number(product.sold || 0),
    badge: salePrice ? "GIẢM GIÁ" : "MỚI",
    inStock: Number(product.stock || 0) > 0,
    stock: Number(product.stock || 0),
    variantCount: Number(product.variantCount ?? product.variant_count ?? (Array.isArray(product.variants) ? product.variants.length : 0)),
    hasVariants: Boolean(product.hasVariants ?? product.has_variants ?? Number(product.variantCount ?? product.variant_count ?? (Array.isArray(product.variants) ? product.variants.length : 0)) > 0),
    variants: Array.isArray(product.variants) ? product.variants : []
  };
}

function getProductImages(product = {}) {
  const galleryUrls = Array.isArray(product.galleryUrls)
    ? product.galleryUrls
    : Array.isArray(product.gallery_urls)
      ? product.gallery_urls
      : [];
  const images = [product.thumbnailUrl || product.thumbnail_url, ...galleryUrls]
    .filter(Boolean)
    .map(resolveAssetUrl);
  const uniqueImages = [...new Set(images)];

  return uniqueImages.length ? uniqueImages : [FALLBACK_PRODUCT_IMAGE];
}

function createProductRatingSummary(product = {}) {
  const ratingCount = Number(product.ratingCount ?? product.rating_count ?? 0);
  const average = ratingCount ? Number(product.ratingAverage ?? product.rating_average ?? product.rating) : 5;
  const stars = Math.max(0, Math.min(5, Math.round(average)));
  return `<div class="product-detail-rating${ratingCount ? "" : " is-default"}" data-product-detail-rating aria-label="${ratingCount ? `Điểm xếp hạng thực tế ${formatRating(average)} trên 5, ${ratingCount} lượt chấm` : "5 sao, chưa có lượt chấm sao thực tế"}"><span aria-hidden="true">${"★".repeat(stars)}${"☆".repeat(5-stars)}</span><strong>${formatRating(average)}</strong><small>${ratingCount ? `${ratingCount.toLocaleString("vi-VN")} lượt chấm` : "Chưa có lượt chấm"}</small></div>`;
}

function resolveAssetUrl(url) {
  if (!url) return FALLBACK_PRODUCT_IMAGE;
  return globalThis.normalizeImageUrl?.(url) ?? url;
}

function normalizeOptionList(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => {
      if (typeof item === "string") {
        return { label: item, value: item };
      }

      return {
        label: item.label || item.name || item.value,
        value: item.value || item.code || item.hex || item.name || item.label
      };
    })
    .filter((item) => item.label && item.value);
}

function renderError(target, message) {
  target.innerHTML = `
    <section class="premium-section">
      <article class="customer-card" style="padding:24px;">
        <div class="validation-summary" style="display:block;">${escapeHtml(message)}</div>
        <button type="button" class="customer-button secondary" data-product-detail-retry>Thử tải lại</button>
        <a class="customer-button secondary" href="#home">Về trang chủ</a>
      </article>
    </section>
  `;
}

function formatCurrency(value) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0
  }).format(value || 0);
}


function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value);
}

