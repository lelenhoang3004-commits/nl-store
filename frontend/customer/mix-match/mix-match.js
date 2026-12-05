import { customerApi, customerAuth } from "../assets/js/customer-auth.js?v=20261205-logout-security-v1";
import { customerCart } from "../assets/js/customer-cart.js?v=20261206-mix-match-v1";
import { getCachedPublicJson } from "../assets/js/public-catalog-cache.js";
import { notifyError, notifySuccess } from "../../../assets/js/notify.js";

const API_BASE_URL = globalThis.FASHION_API_BASE_URL ?? (
  ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
    ? "http://localhost:5000/api/v1"
    : "https://nl-store.onrender.com/api/v1"
);
const MANNEQUIN_SPRITE_URL = new URL("../../assets/images/mix-match-models-v1.png", import.meta.url).href;
const SAVE_LIMIT = 30;
const STYLE_NAMES = {
  streetwear: "Streetwear",
  minimalist: "Minimalist",
  casual: "Casual",
  luxury: "Luxury",
  office: "Office",
  sporty: "Sporty",
  dating: "Dating"
};
const OCCASION_NAMES = {
  daily: "Hằng ngày",
  office: "Đi làm",
  date: "Hẹn hò",
  travel: "Du lịch",
  sport: "Thể thao",
  event: "Sự kiện"
};
const COLOR_NAMES = {
  black: "Đen", white: "Trắng", blue: "Xanh dương", navy: "Xanh navy",
  red: "Đỏ", green: "Xanh lá", beige: "Be", brown: "Nâu", pink: "Hồng", gray: "Xám"
};
const OUTFIT_SLOT_LABELS = {
  top: "Thân trên", outer: "Áo khoác", bottom: "Thân dưới", dress: "Đầm / váy liền",
  shoes: "Giày dép", hat: "Nón", glasses: "Kính", necklace: "Cổ", wrist: "Cổ tay",
  bag: "Túi xách", accessory: "Phụ kiện"
};

export async function renderMixMatchPage(root, signal = null) {
  const state = {
    root,
    signal,
    products: [],
    productMap: new Map(),
    collections: [],
    items: [],
    gender: "male",
    saved: readSavedLooks(),
    editingId: null,
    sourceLook: null,
    replacingIndex: null,
    aiResult: null,
    search: "",
    category: "",
    requestToken: 0,
    searchTimer: 0,
    loading: true
  };
  root.innerHTML = pageMarkup();
  bindPage(state);
  renderSavedLooks(state);
  renderBoard(state);
  renderCatalog(state);
  try {
    const results = await Promise.allSettled([loadProducts(state), loadCollections(state)]);
    if (signal?.aborted) return;
    state.loading = false;
    if (results[0].status === "rejected") {
      state.loadError = true;
      setStatus(state, "Chưa thể tải danh mục sản phẩm. Vui lòng thử lại.");
    }
    renderCatalog(state);
    renderCollections(state);
    await loadSharedOutfit(state);
    await loadRequestedCollection(state);
    renderBoard(state);
  } catch (error) {
    if (error?.name !== "AbortError" && error?.code !== "NAVIGATION_ABORT") {
      root.querySelector("[data-mix-status]").textContent = "Chưa thể tải catalog. Vui lòng thử lại.";
    }
    state.loading = false;
    renderCatalog(state);
  }
  return () => clearTimeout(state.searchTimer);
}

function pageMarkup() {
  return `
    <section class="customer-container mix-match-page" data-mix-match>
      <header class="mix-match-hero">
        <div class="mix-match-hero-copy">
          <span class="mix-match-eyebrow"><i class="fa-solid fa-wand-magic-sparkles"></i> N&amp;L STYLE LAB</span>
          <h1>Phòng phối đồ</h1>
          <p>Ghép những món bạn yêu thích thành một diện mạo của riêng mình.</p>
          <div class="mix-match-hero-pills"><span><i class="fa-solid fa-shirt"></i> Sản phẩm thật</span><span><i class="fa-solid fa-box"></i> Tồn kho trực tiếp</span><span><i class="fa-solid fa-mobile-screen"></i> Dùng trên điện thoại</span></div>
        </div>
        <div class="mix-match-hero-art" aria-hidden="true"><span class="mix-orbit mix-orbit-one"></span><span class="mix-orbit mix-orbit-two"></span><div class="mix-style-tag"><i class="fa-solid fa-swatchbook"></i><strong>Chạm để tạo</strong><small>Phong cách của bạn</small></div></div>
      </header>

      <div class="mix-match-workspace">
        <section class="mix-match-studio">
          <div class="mix-section-heading">
            <div><span class="mix-match-eyebrow">YOUR DIGITAL WARDROBE</span><h2>Bộ phối của bạn</h2></div>
            <span class="mix-live-badge"><i></i> Giá cập nhật theo catalog</span>
          </div>
          <div class="mix-board">
            <div class="mix-board-topline"><div><i class="fa-solid fa-sparkles"></i><span>LOOK IN PROGRESS</span></div><span data-mix-item-count>0 món</span></div>
            <div class="mix-board-stage" data-mix-board aria-live="polite"></div>
            <div class="mix-board-total"><span><small>Tổng giá bộ phối</small><strong data-mix-total>0 ₫</strong></span><span class="mix-stock-summary" data-mix-stock>Chọn sản phẩm để bắt đầu</span></div>
          </div>
          <label class="mix-look-name"><span>Tên bộ phối</span><input type="text" maxlength="80" value="Bộ phối của tôi" data-mix-name placeholder="Ví dụ: Cuối tuần năng động"></label>
          <div class="mix-board-actions">
            <button type="button" class="mix-button mix-button-primary" data-mix-cart><i class="fa-solid fa-bag-shopping"></i> Thêm trọn bộ vào giỏ</button>
            <button type="button" class="mix-button mix-button-soft" data-mix-save><i class="fa-regular fa-bookmark"></i> Lưu bộ phối</button>
            <button type="button" class="mix-icon-button" data-mix-share aria-label="Chia sẻ bộ phối" title="Chia sẻ"><i class="fa-solid fa-arrow-up-from-bracket"></i></button>
            <button type="button" class="mix-icon-button" data-mix-reset aria-label="Làm mới bộ phối" title="Làm mới"><i class="fa-solid fa-rotate-left"></i></button>
          </div>
          <button type="button" class="mix-button mix-button-buy" data-mix-buy><i class="fa-solid fa-bolt"></i> Mua cả bộ</button>
          <div class="mix-saved-row"><label for="mix-saved-select">Bộ đã lưu</label><select id="mix-saved-select" data-mix-saved-select><option value="">Chọn bộ phối đã lưu</option></select><button class="mix-button mix-button-small" type="button" data-mix-load-saved disabled>Mở</button><button class="mix-button mix-button-small" type="button" data-mix-duplicate disabled>Nhân bản</button></div>
          <p class="mix-status" data-mix-status role="status"></p>
        </section>

        <section class="mix-match-catalog">
          <div class="mix-section-heading mix-catalog-heading">
            <div><span class="mix-match-eyebrow">CURATED FOR YOU</span><h2>Khám phá sản phẩm</h2><p>Chạm để thêm nhanh hoặc kéo món đồ vào bộ phối.</p></div>
          </div>
          <div class="mix-catalog-tools">
            <label class="mix-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" maxlength="100" placeholder="Tìm áo, quần, phụ kiện..." data-mix-search></label>
            <select aria-label="Lọc danh mục" data-mix-category><option value="">Tất cả danh mục</option></select>
          </div>
          <div class="mix-product-list" data-mix-products></div>
        </section>
      </div>

      <section class="mix-ai-section">
        <div class="mix-ai-intro"><span class="mix-match-eyebrow"><i class="fa-solid fa-wand-magic-sparkles"></i> N&amp;L AI STYLIST</span><h2>Gợi ý phối đồ theo gu của bạn</h2><p>Dùng chung N&amp;L AI Assistant. Khi AI bận hoặc hết hạn mức, hệ thống tự gợi ý từ sản phẩm còn hàng.</p></div>
        <div class="mix-ai-controls">
          <label><span>Phong cách</span><select data-mix-style>${Object.entries(STYLE_NAMES).map(([key, name]) => `<option value="${key}">${escapeHtml(name)}</option>`).join("")}</select></label>
          <label><span>Dịp sử dụng</span><select data-mix-occasion>${Object.entries(OCCASION_NAMES).map(([key, name]) => `<option value="${key}">${escapeHtml(name)}</option>`).join("")}</select></label>
          <label><span>Ngân sách (₫)</span><input type="number" min="0" max="50000000" step="50000" value="2500000" data-mix-budget></label>
          <div class="mix-color-filter"><span>Màu yêu thích</span><div>${Object.entries(COLOR_NAMES).map(([key, name]) => `<button type="button" class="mix-color-chip" data-mix-color="${key}" aria-pressed="false"><i class="mix-swatch swatch-${key}"></i>${escapeHtml(name)}</button>`).join("")}</div></div>
          <button type="button" class="mix-button mix-button-ai" data-mix-ai><i class="fa-solid fa-wand-magic-sparkles"></i> Tạo gợi ý phối đồ</button>
        </div>
        <div class="mix-ai-result" data-mix-ai-result hidden></div>
      </section>

      <section class="mix-curated-section" data-mix-curated-section hidden>
        <div class="mix-section-heading"><div><span class="mix-match-eyebrow">THE N&amp;L EDIT</span><h2>Bộ phối được tuyển chọn</h2><p>Những gợi ý từ đội ngũ N&amp;L, lấy sản phẩm từ catalog đang hoạt động.</p></div></div>
        <div class="mix-curated-grid" data-mix-collections></div>
      </section>
    </section>
  `;
}

function bindPage(state) {
  const { root } = state;
  const listenerOptions = state.signal ? { signal: state.signal } : undefined;
  root.addEventListener("click", (event) => onClick(state, event), listenerOptions);
  root.addEventListener("input", (event) => onInput(state, event), listenerOptions);
  root.addEventListener("change", (event) => onChange(state, event), listenerOptions);
  root.addEventListener("dragstart", (event) => onDragStart(state, event), listenerOptions);
  root.addEventListener("dragover", (event) => {
    const dropZone = event.target.closest("[data-mix-board], [data-mix-board-item]");
    if (dropZone) event.preventDefault();
    const mannequin = event.target.closest("[data-mix-mannequin]");
    if (mannequin && event.dataTransfer) {
      event.preventDefault();
      mannequin.classList.add("is-drop-target");
    }
  }, listenerOptions);
  root.addEventListener("dragleave", (event) => {
    const mannequin = event.target.closest("[data-mix-mannequin]");
    if (mannequin && !mannequin.contains(event.relatedTarget)) mannequin.classList.remove("is-drop-target");
  }, listenerOptions);
  root.addEventListener("drop", (event) => onDrop(state, event), listenerOptions);
  root.querySelector("[data-mix-color]")?.setAttribute("aria-pressed", "false");
  state.signal?.addEventListener("abort", () => clearTimeout(state.searchTimer), { once: true });
}

function onClick(state, event) {
  const addButton = event.target.closest("[data-mix-add]");
  if (addButton) return addProductToBoard(state, Number(addButton.dataset.mixAdd));

  const replaceButton = event.target.closest("[data-mix-replace]");
  if (replaceButton) {
    state.replacingIndex = Number(replaceButton.dataset.mixReplace);
    setStatus(state, "Chọn món trong danh sách để thay thế món đang mặc.");
    state.root.querySelector("[data-mix-products]")?.scrollIntoView({ behavior: "smooth", block: "center" });
    state.root.querySelector("[data-mix-search]")?.focus({ preventScroll: true });
    return;
  }

  const genderButton = event.target.closest("[data-mix-gender]");
  if (genderButton) {
    state.gender = genderButton.dataset.mixGender === "female" ? "female" : "male";
    return renderBoard(state);
  }

  const remove = event.target.closest("[data-mix-remove]");
  if (remove) { state.items.splice(Number(remove.dataset.mixRemove), 1); state.sourceLook = null; state.replacingIndex = null; return renderBoard(state); }

  const move = event.target.closest("[data-mix-move]");
  if (move) {
    const from = Number(move.dataset.mixMove);
    const to = from + Number(move.dataset.direction);
    if (state.items[to]) [state.items[from], state.items[to]] = [state.items[to], state.items[from]];
    state.sourceLook = null;
    return renderBoard(state);
  }

  if (event.target.closest("[data-mix-save]")) return saveCurrentLook(state);
  if (event.target.closest("[data-mix-load-saved]")) return loadSavedLook(state);
  if (event.target.closest("[data-mix-duplicate]")) return duplicateCurrentLook(state);
  if (event.target.closest("[data-mix-share]")) return shareCurrentLook(state);
  if (event.target.closest("[data-mix-reset]")) {
    state.items = []; state.sourceLook = null; state.editingId = null; state.replacingIndex = null;
    state.root.querySelector("[data-mix-name]").value = "Bộ phối của tôi";
    return renderBoard(state);
  }
  if (event.target.closest("[data-mix-ai]")) return requestAiLook(state);
  if (event.target.closest("[data-mix-ai-use]")) return useAiLook(state);
  if (event.target.closest("[data-mix-cart]")) return addOutfitToCart(state);
  if (event.target.closest("[data-mix-buy]")) return buyOutfit(state);
  const color = event.target.closest("[data-mix-color]");
  if (color) {
    const selected = color.getAttribute("aria-pressed") === "true";
    if (!selected && selectedColors(state).length >= 4) return;
    color.setAttribute("aria-pressed", String(!selected));
    return;
  }
  const collectionButton = event.target.closest("[data-mix-collection]");
  if (collectionButton) return useCuratedLook(state, collectionButton.dataset.contentKey, collectionButton.dataset.lookKey);
}

function onInput(state, event) {
  if (!event.target.matches("[data-mix-search]")) return;
  state.search = event.target.value.trim();
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(() => {
    if (state.search.length >= 2) void loadProducts(state, state.search);
    else if (!state.search) void loadProducts(state);
    else renderCatalog(state);
  }, 280);
}

function onChange(state, event) {
  const variantSelect = event.target.closest("[data-mix-variant]");
  if (variantSelect) {
    const item = state.items[Number(variantSelect.dataset.index)];
    const variant = item?.product.variants?.find((option) => String(option.id) === variantSelect.value);
    if (!item || !variant) return;
    if (state.items.some((other, index) => index !== Number(variantSelect.dataset.index)
      && other.product.id === item.product.id && String(other.variantId || "") === String(variant.id))) {
      variantSelect.value = String(item.variantId || "");
      return setStatus(state, "Biến thể này đã có trong bộ phối.");
    }
    item.variantId = Number(variant.id);
    item.size = variant.size;
    item.color = variant.color;
    state.sourceLook = null;
    renderBoard(state);
    return;
  }
  if (event.target.matches("[data-mix-category]")) {
    state.category = event.target.value;
    return renderCatalog(state);
  }
  if (event.target.matches("[data-mix-saved-select]")) {
    const hasValue = Boolean(event.target.value);
    state.root.querySelector("[data-mix-load-saved]").disabled = !hasValue;
    state.root.querySelector("[data-mix-duplicate]").disabled = !hasValue;
  }
}

function onDragStart(state, event) {
  const productCard = event.target.closest("[data-mix-product]");
  if (productCard) {
    event.dataTransfer?.setData("text/plain", `product:${productCard.dataset.productId}`);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
    return;
  }
  const itemCard = event.target.closest("[data-mix-board-item]");
  if (itemCard && event.target.closest("[data-mix-drag-handle]")) {
    event.dataTransfer?.setData("text/plain", `item:${itemCard.dataset.index}`);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  }
}

function onDrop(state, event) {
  const board = event.target.closest("[data-mix-board]");
  const mannequin = event.target.closest("[data-mix-mannequin]");
  const targetCard = event.target.closest("[data-mix-board-item]");
  if (!board && !mannequin && !targetCard) return;
  mannequin?.classList.remove("is-drop-target");
  event.preventDefault();
  const value = event.dataTransfer?.getData("text/plain") || "";
  if (value.startsWith("product:")) return addProductToBoard(state, Number(value.slice(8)));
  if (!value.startsWith("item:")) return;
  const from = Number(value.slice(5));
  const to = targetCard ? Number(targetCard.dataset.index) : state.items.length - 1;
  if (!state.items[from] || !Number.isInteger(to)) return;
  const [item] = state.items.splice(from, 1);
  state.items.splice(Math.max(0, Math.min(to, state.items.length)), 0, item);
  state.sourceLook = null;
  renderBoard(state);
}

async function loadProducts(state, search = "") {
  const token = ++state.requestToken;
  const query = new URLSearchParams({ page: "1", limit: "80", sortBy: "sold", sortOrder: "desc" });
  if (search) query.set("search", search);
  const url = `${API_BASE_URL}/products?${query}`;
  const payload = await getCachedPublicJson(url, {
    ttlMs: search ? 15_000 : 45_000,
    maxStaleMs: 5 * 60_000,
    staleWhileRevalidate: !search,
    fetchOptions: { headers: { Accept: "application/json" }, credentials: "omit", signal: state.signal || undefined }
  });
  if (token !== state.requestToken || state.signal?.aborted) return;
  state.products = listFrom(payload, "products").map(normalizeProduct).filter((product) => product && product.status === "active");
  state.productMap = new Map(state.products.map((product) => [product.id, product]));
  fillCategories(state);
  renderCatalog(state);
  renderCollections(state);
}

async function loadCollections(state) {
  const payload = await getCachedPublicJson(`${API_BASE_URL}/cms?type=mix_match_collection`, {
    ttlMs: 60_000, maxStaleMs: 10 * 60_000, staleWhileRevalidate: true,
    fetchOptions: { headers: { Accept: "application/json" }, credentials: "omit", signal: state.signal || undefined }
  });
  state.collections = listFrom(payload, "items").filter((item) => item?.contentKey);
  renderCollections(state);
}

function renderCatalog(state) {
  const target = state.root.querySelector("[data-mix-products]");
  if (!target) return;
  const needle = normalizeText(state.search);
  const products = state.products.filter((product) => {
    const matchesText = !needle || normalizeText(`${product.name} ${product.brand} ${product.categoryName} ${product.sku}`).includes(needle);
    const matchesCategory = !state.category || product.categoryName === state.category;
    return matchesText && matchesCategory;
  });
  target.innerHTML = products.length
    ? products.map((product) => productCardMarkup(product)).join("")
    : state.loading
      ? '<div class="mix-empty-state"><i class="fa-solid fa-shirt"></i><strong>Đang mở tủ đồ N&amp;L</strong><span>Đang lấy sản phẩm và biến thể thật từ cửa hàng.</span></div>'
      : state.loadError
        ? '<div class="mix-empty-state"><i class="fa-solid fa-cloud-arrow-down"></i><strong>Catalog chưa kết nối</strong><span>Hãy tải lại trang sau ít phút để thử lại.</span></div>'
        : '<div class="mix-empty-state"><i class="fa-solid fa-magnifying-glass"></i><strong>Chưa tìm thấy món phù hợp</strong><span>Thử từ khóa hoặc danh mục khác nhé.</span></div>';
  globalThis.initializeProductImages?.(target);
  const status = state.root.querySelector("[data-mix-status]");
  if (status && !status.textContent) status.textContent = `${products.length} sản phẩm đang hiển thị`;
}

function productCardMarkup(product) {
  const availableVariants = product.variants.filter((variant) => variant.status === "active" && variant.stock > 0);
  const hasVariants = product.variants.length > 0;
  const stock = hasVariants ? availableVariants.reduce((sum, variant) => sum + variant.stock, 0) : product.stock;
  const price = availableVariants.length
    ? Math.min(...availableVariants.map(variant => finalPrice(variant.salePrice, variant.price)))
    : finalPrice(product.salePrice, product.price);
  const image = product.thumbnailUrl || product.galleryUrls?.[0] || "";
  const variantLabel = availableVariants.length ? `${availableVariants.length} biến thể còn hàng` : stock > 0 ? "Có sẵn" : "Tạm hết hàng";
  return `
    <article class="mix-product-card" data-mix-product data-product-id="${product.id}" draggable="true">
      <div class="mix-product-image">${productImageMarkup(image, product.name) || '<span class="mix-image-placeholder"><i class="fa-solid fa-shirt"></i></span>'}<span class="mix-product-stock ${stock > 0 ? "is-available" : "is-sold-out"}"><i></i>${variantLabel}</span></div>
      <div class="mix-product-copy"><span>${escapeHtml(product.brand || product.categoryName)}</span><h3>${escapeHtml(product.name)}</h3><strong>${formatCurrency(price)}</strong><small>${availableVariants.length ? "Chọn size và màu trong bộ phối" : `${stock} sản phẩm còn trong kho`}</small></div>
      <button type="button" data-mix-add="${product.id}" ${stock <= 0 ? "disabled" : ""} aria-label="Mặc ${escapeAttr(product.name)} lên mẫu" title="Mặc lên mẫu"><i class="fa-solid fa-shirt"></i></button>
    </article>`;
}

function renderBoard(state) {
  const board = state.root.querySelector("[data-mix-board]");
  const total = state.items.reduce((sum, item) => sum + itemPrice(item), 0);
  const available = state.items.every((item) => itemStock(item) > 0);
  state.root.querySelector("[data-mix-item-count]").textContent = `${state.items.length} món`;
  state.root.querySelector("[data-mix-total]").textContent = formatCurrency(total);
  state.root.querySelector("[data-mix-stock]").textContent = state.items.length
    ? available ? "Tất cả biến thể đang còn hàng" : "Có món vừa hết hàng"
    : "Chọn sản phẩm để bắt đầu";
  state.root.querySelector("[data-mix-cart]").disabled = !state.items.length || !available;
  state.root.querySelector("[data-mix-buy]").disabled = !state.items.length || !available;
  const itemMarkup = state.items.map((item, index) => boardItemMarkup(item, index, state.items.length)).join("");
  board.innerHTML = `
    <div class="mix-look-visual">
      <section class="mix-mannequin-panel" aria-label="Khung th&#7917; &#273;&#7891;">
        <div class="mix-mannequin-heading"><span>TH&#7916; &#272;&#7890; &#7842;O</span><i class="fa-solid fa-wand-magic-sparkles"></i></div>
        <div class="mix-gender-switch" role="group" aria-label="Ch&#7885;n h&#236;nh th&#7875; mannequin">
          <button type="button" data-mix-gender="male" aria-pressed="${state.gender === "male"}"><i class="fa-solid fa-person"></i> Nam</button>
          <button type="button" data-mix-gender="female" aria-pressed="${state.gender === "female"}"><i class="fa-solid fa-person-dress"></i> N&#7919;</button>
        </div>
        <div class="mix-mannequin-canvas" data-mix-mannequin="${state.gender}" role="img" aria-label="Mannequin to&#224;n th&#226;n ${state.gender === "female" ? "n&#7919;" : "nam"}">
          ${mannequinMarkup(state.gender, state.items)}
          <span class="mix-mannequin-note"><i class="fa-solid fa-sparkles"></i> Ph&#7889;i theo phong c&#225;ch c&#7911;a b&#7841;n</span>
        </div>
      </section>
      <section class="mix-look-items" aria-label="S&#7843;n ph&#7849;m trong b&#7897; ph&#7889;i">
        <div class="mix-look-items-heading"><div><span>G&#7906;I &#221; C&#7910;A B&#7840;N</span><strong>${state.items.length ? state.items.length + " m&#243;n &#273;&#227; ch&#7885;n" : "B&#7855;t &#273;&#7847;u ph&#7889;i &#273;&#7891;"}</strong></div><i class="fa-solid fa-shirt"></i></div>
        ${state.items.length ? `<div class="mix-look-item-list">${itemMarkup}</div>` : '<div class="mix-board-empty"><div class="mix-empty-mark"><i class="fa-solid fa-plus"></i></div><strong>Ch&#7885;n m&#243;n &#273;&#7891; b&#7841;n y&#234;u th&#237;ch</strong><span>Ch&#7841;m d&#7845;u c&#7897;ng &#7903; danh m&#7909;c &#273;&#7875; b&#7855;t &#273;&#7847;u t&#7841;o b&#7897; ph&#7889;i.</span></div>'}
      </section>
    </div>`;
  globalThis.initializeProductImages?.(board);
}

function boardItemMarkup(item, index, count) {
  const product = item.product;
  const slot = classifyOutfitSlot(product);
  const variant = selectedVariant(item);
  const price = itemPrice(item);
  const stock = itemStock(item);
  const choices = product.variants.filter((option) => option.status === "active" && option.stock > 0);
  const image = variant?.imageUrl || product.thumbnailUrl || product.galleryUrls?.[0] || "";
  return `
    <article class="mix-board-item mix-tone-${index % 4}" data-mix-board-item data-index="${index}" draggable="true">
      <div class="mix-board-item-image">${productImageMarkup(image, product.name) || '<span><i class="fa-solid fa-shirt"></i></span>'}<button type="button" class="mix-item-remove" data-mix-remove="${index}" aria-label="B&#7887; ${escapeAttr(product.name)}"><i class="fa-solid fa-xmark"></i></button><span class="mix-item-number" data-mix-drag-handle title="K&#233;o &#273;&#7875; s&#7855;p x&#7871;p">${String(index + 1).padStart(2, "0")}</span></div>
      <div class="mix-board-item-copy"><div class="mix-item-labels"><small>${escapeHtml(product.categoryName || "Sản phẩm")}</small><span class="mix-slot-pill">${OUTFIT_SLOT_LABELS[slot]}</span></div><strong>${escapeHtml(product.name)}</strong>
        ${choices.length ? `<label class="mix-variant-picker"><span>Size / màu</span><select data-mix-variant data-index="${index}">${choices.map((option) => `<option value="${option.id}" ${String(option.id) === String(item.variantId) ? "selected" : ""}>${escapeHtml([option.size, option.color].filter(Boolean).join(" · ") || option.sku)} · ${formatCurrency(finalPrice(option.salePrice, option.price))} · còn ${option.stock}</option>`).join("")}</select></label>` : `<span class="mix-base-stock">${stock > 0 ? `${stock} sản phẩm còn hàng` : "Vừa hết hàng"}</span>`}
        <div class="mix-item-foot"><strong>${formatCurrency(price)}</strong><div><button type="button" class="mix-item-replace" data-mix-replace="${index}" aria-label="Thay ${escapeAttr(product.name)}"><i class="fa-solid fa-arrows-rotate"></i><span>Thay món</span></button><button type="button" data-mix-move="${index}" data-direction="-1" ${index === 0 ? "disabled" : ""} aria-label="Di chuyển lên"><i class="fa-solid fa-arrow-up"></i></button><button type="button" data-mix-move="${index}" data-direction="1" ${index === count - 1 ? "disabled" : ""} aria-label="Di chuyển xuống"><i class="fa-solid fa-arrow-down"></i></button></div></div>
      </div>
    </article>`;
}

function renderCollections(state) {
  const section = state.root.querySelector("[data-mix-curated-section]");
  const target = state.root.querySelector("[data-mix-collections]");
  if (!section || !target) return;
  const cards = [];
  for (const collection of state.collections) {
    const content = collection.content || {};
    if (content.featured === false) continue;
    const looks = Array.isArray(content.looks) ? content.looks : [{ key: "main", name: collection.title, description: collection.subtitle, productIds: content.productIds || [] }];
    for (const [index, look] of looks.entries()) {
      if (look.featured === false) continue;
      const key = normalizeLookKey(look, index);
      const count = getLookItems(look).filter((entry) => state.productMap.has(Number(entry.productId))).length;
      if (!count) continue;
      cards.push(`<article class="mix-curated-card"><span class="mix-curated-icon"><i class="fa-solid fa-wand-magic-sparkles"></i></span><small>${escapeHtml(STYLE_NAMES[look.style] || STYLE_NAMES[content.style] || "N&amp;L EDIT")}</small><h3>${escapeHtml(look.name || look.title || collection.title)}</h3><p>${escapeHtml(look.description || collection.subtitle || "Bộ phối được tuyển chọn từ sản phẩm đang có.")}</p><span class="mix-curated-meta"><i class="fa-solid fa-shirt"></i> ${count} món <i class="fa-solid fa-circle-check"></i> Tồn kho trực tiếp</span><button type="button" class="mix-button mix-button-soft" data-mix-collection data-content-key="${escapeAttr(collection.contentKey)}" data-look-key="${escapeAttr(key)}">Dùng bộ phối này <i class="fa-solid fa-arrow-right"></i></button></article>`);
    }
  }
  section.hidden = !cards.length;
  target.innerHTML = cards.join("");
}

function fillCategories(state) {
  const select = state.root.querySelector("[data-mix-category]");
  if (!select) return;
  const current = state.category;
  const categories = [...new Set(state.products.map((item) => item.categoryName).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi"));
  select.innerHTML = '<option value="">Tất cả danh mục</option>' + categories.map((name) => `<option value="${escapeAttr(name)}" ${current === name ? "selected" : ""}>${escapeHtml(name)}</option>`).join("");
}

function addProductToBoard(state, productId, variantId = null) {
  const product = state.productMap?.get(Number(productId)) || state.products.find((item) => item.id === Number(productId));
  if (!product) return setStatus(state, "Sản phẩm chưa có trong catalog hiện tại.");
  const variants = product.variants.filter((option) => option.status === "active" && option.stock > 0);
  const variant = variantId
    ? variants.find((option) => String(option.id) === String(variantId))
    : [...variants].sort((a, b) => finalPrice(a.salePrice, a.price) - finalPrice(b.salePrice, b.price))[0];
  const stock = product.variants.length ? variants.reduce((sum, option) => sum + option.stock, 0) : product.stock;
  if (stock <= 0 || (product.variants.length && !variant)) return setStatus(state, "Sản phẩm hoặc biến thể hiện không còn hàng.");
  const item = { product, variantId: variant?.id || null, size: variant?.size || null, color: variant?.color || null };
  const requestedIndex = Number.isInteger(state.replacingIndex) && state.replacingIndex >= 0 && state.replacingIndex < state.items.length
    ? state.replacingIndex
    : null;
  const duplicateIndex = state.items.findIndex((entry) => entry.product.id === product.id
    && String(entry.variantId || "") === String(variant?.id || ""));
  if (duplicateIndex >= 0 && duplicateIndex !== requestedIndex) return setStatus(state, "Món này đã có trong bộ phối rồi.");
  const slot = classifyOutfitSlot(product);
  const slotIndex = slot === "accessory" ? -1 : state.items.findIndex((entry) => classifyOutfitSlot(entry.product) === slot);
  const replaceIndex = requestedIndex ?? (slotIndex >= 0 ? slotIndex : null);
  if (replaceIndex == null && state.items.length >= 12) return setStatus(state, "Mỗi bộ phối có thể chứa tối đa 12 món.");
  if (replaceIndex == null) state.items.push(item);
  else state.items[replaceIndex] = item;
  state.replacingIndex = null;
  state.sourceLook = null;
  state.root.querySelector("[data-mix-name]").value ||= "Bộ phối của tôi";
  setStatus(state, replaceIndex == null ? `Đã mặc “${product.name}” lên mẫu.` : `Đã thay bằng “${product.name}”.`);
  renderBoard(state);
}

async function requestAiLook(state) {
  const button = state.root.querySelector("[data-mix-ai]");
  const target = state.root.querySelector("[data-mix-ai-result]");
  const preferences = {
    style: state.root.querySelector("[data-mix-style]").value,
    occasion: state.root.querySelector("[data-mix-occasion]").value,
    budget: Number(state.root.querySelector("[data-mix-budget]").value) || null,
    colors: selectedColors(state),
    notes: ""
  };
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang chọn đồ phù hợp';
  target.hidden = false;
  target.innerHTML = '<div class="mix-ai-thinking"><span></span><span></span><span></span><p>Stylist đang rà soát sản phẩm và tồn kho thực tế…</p></div>';
  try {
    const response = await customerApi("/chatbot/stylist/recommend", {
      method: "POST", auth: false, body: { preferences }, routeScoped: false, timeout: 45_000
    });
    state.aiResult = response.data || response;
    target.innerHTML = aiResultMarkup(state.aiResult);
    globalThis.initializeProductImages?.(target);
  } catch (error) {
    target.innerHTML = `<div class="mix-ai-fallback"><strong>Chưa tạo được gợi ý</strong><span>${escapeHtml(error.message || "Hệ thống sẽ thử lại sau.")}</span></div>`;
  } finally {
    button.disabled = false;
    button.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Tạo gợi ý phối đồ';
  }
}

function aiResultMarkup(result) {
  const items = Array.isArray(result.items) ? result.items : [];
  const label = result.aiUsed ? `Gemini · ${escapeHtml(result.model || "N&amp;L AI")}` : "Gợi ý thông minh · tiết kiệm hạn mức AI";
  return `
    <article class="mix-ai-result-card">
      <div class="mix-ai-result-heading"><span><i class="fa-solid fa-wand-magic-sparkles"></i> ${label}</span><strong>${items.length} món</strong></div>
      <p>${escapeHtml(result.reason || "Bộ phối được chọn từ sản phẩm đang có.")}</p>
      <div class="mix-ai-item-strip">${items.map((item) => `<span>${productImageMarkup(item.thumbnailUrl, item.productName) || '<i class="fa-solid fa-shirt"></i>'}<strong>${escapeHtml(item.productName)}</strong><small>${formatCurrency(item.finalPrice)}</small></span>`).join("")}</div>
      ${result.alternatives?.length ? `<div class="mix-ai-alternatives"><span>Có thể thay bằng:</span> ${result.alternatives.map((item) => escapeHtml(item.productName)).join(" · ")}</div>` : ""}
      ${items.length ? '<button type="button" class="mix-button mix-button-primary" data-mix-ai-use><i class="fa-solid fa-shirt"></i> Chuyển vào phòng phối</button>' : '<span class="mix-ai-empty-note">Chưa có đủ món còn hàng để tạo bộ phối.</span>'}
    </article>`;
}

function productImageMarkup(url, alt) {
  const source = String(url || "").trim();
  if (!source) return "";
  const normalized = resolveMixImageUrl(source);
  const placeholder = globalThis.FASHION_IMAGE_PLACEHOLDER || "";
  return `<img src="${escapeAttr(placeholder)}" data-product-image-src="${escapeAttr(normalized)}" data-product-image alt="${escapeAttr(alt || "Product")}" loading="lazy" decoding="async">`;
}

function resolveMixImageUrl(value) {
  const source = String(value || "").trim();
  if (!source) return "";
  const apiOrigin = String(globalThis.FASHION_API_ORIGIN || API_BASE_URL.replace(/\/api\/v1\/?$/, "")).replace(/\/$/, "");
  return globalThis.normalizeImageUrl?.(source)
    || (/^https?:\/\//i.test(source) || /^(data|blob):/i.test(source) ? source : `${apiOrigin}/${source.replace(/^\/+/, "")}`);
}

function classifyOutfitSlot(product = {}) {
  const text = normalizeText(`${product.name || ""} ${product.categoryName || ""}`);
  if (/\b(dam|vay lien|jumpsuit|romper)\b/.test(text)) return "dress";
  if (/\b(giay|dep|sandal|sneaker|boot|shoe|sabo)\b/.test(text)) return "shoes";
  if (/\b(quan|jean|short|trouser|legging|chan vay|skirt|vay)\b/.test(text)) return "bottom";
  if (/\b(ao khoac|jacket|coat|blazer|cardigan|ao gio|vest|outerwear)\b/.test(text)) return "outer";
  if (/\b(ao|shirt|tee|hoodie|sweater|polo|tank|top)\b/.test(text)) return "top";
  if (/\b(mu|non|cap|hat)\b/.test(text)) return "hat";
  if (/\b(kinh|sunglass|eyewear|glasses)\b/.test(text)) return "glasses";
  if (/\b(day chuyen|vong co|necklace|cravat|ca vat|tie)\b/.test(text)) return "necklace";
  if (/\b(dong ho|watch|vong tay|bracelet)\b/.test(text)) return "wrist";
  if (/\b(tui|balo|backpack|handbag|bag)\b/.test(text)) return "bag";
  return "accessory";
}

function outfitColor(item) {
  const code = String(selectedVariant(item)?.colorCode || "").trim();
  if (/^#[\da-f]{3,8}$/i.test(code)) return code;
  const color = normalizeText(item.color || selectedVariant(item)?.color || "");
  if (color.includes("den") || color.includes("black")) return "#293447";
  if (color.includes("trang") || color.includes("white")) return "#f3f4f6";
  if (color.includes("navy")) return "#24365e";
  if (color.includes("xanh duong") || color.includes("blue")) return "#4779c8";
  if (color.includes("do") || color.includes("red")) return "#ce5364";
  if (color.includes("xanh la") || color.includes("green")) return "#438a70";
  if (color.includes("beige") || color.includes("be")) return "#c9b58e";
  if (color.includes("nau") || color.includes("brown")) return "#845d47";
  if (color.includes("hong") || color.includes("pink")) return "#d98cab";
  if (color.includes("xam") || color.includes("gray")) return "#858c98";
  return "#5675b8";
}

function garmentStyle(product = {}) {
  const text = normalizeText(`${product.name || ""} ${product.categoryName || ""}`);
  return /\b(so mi|blouse|hoodie|sweater|cardigan|ao khoac|jacket|coat|blazer|vest|long sleeve)\b/.test(text)
    ? "long-sleeve"
    : "short-sleeve";
}

function outfitLayerMarkup(item, gender) {
  const slot = classifyOutfitSlot(item.product);
  const style = garmentStyle(item.product);
  const fill = outfitColor(item);
  const productId = Number(item.product.id) || 0;
  const productImage = selectedVariant(item)?.imageUrl || item.product.thumbnailUrl || item.product.galleryUrls?.[0] || "";
  const imageUrl = productImage ? resolveMixImageUrl(productImage) : "";
  const hasGarmentPhoto = Boolean(imageUrl && slot === "top");
  const hasHatPhoto = Boolean(imageUrl && slot === "hat");
  const hatPhotoOffset = gender === "female" ? 20 : 0;
  const photoHatShape = "M166 14c12-1 21 7 25 19l1 6c-13 5-23 9-33 12-14-3-27-7-40-12 6-12 17-21 29-24q10-3 18-1z";
  const paths = {
    top: style === "long-sleeve"
      ? `<path d="M128 113 98 124 76 185l-9 82c-2 14 5 22 16 22 8 0 12-5 14-13l18-112-4 115c27 15 67 15 96 0l-4-115 18 112c2 8 6 13 14 13 11 0 18-8 16-22l-9-82-22-61-30-11-13 17h-39z" fill="${fill}" fill-opacity="${hasGarmentPhoto ? ".34" : ".86"}" stroke="#fff" stroke-opacity=".38" stroke-width="3"/><path d="m143 115 17 17 17-17" fill="none" stroke="#fff" stroke-opacity=".72" stroke-width="3"/><path d="M160 135v144" stroke="#fff" stroke-opacity=".24" stroke-width="2"/><path d="M72 268q8 5 24 0m128 0q16 5 24 0" fill="none" stroke="#fff" stroke-opacity=".62" stroke-width="3"/>`
      : `<path d="M128 113 98 124 77 185l22 13 16-34-3 118c27 15 67 15 96 0l-4-118 17 34 22-13-21-61-30-11-13 17h-39z" fill="${fill}" fill-opacity="${hasGarmentPhoto ? ".34" : ".84"}" stroke="#fff" stroke-opacity=".38" stroke-width="3"/><path d="m143 115 17 17 17-17" fill="none" stroke="#fff" stroke-opacity=".72" stroke-width="3"/><path d="M160 135v144" stroke="#fff" stroke-opacity=".24" stroke-width="2"/><path d="M107 136 93 185m120-49 14 49" stroke="#17243c" stroke-opacity=".18" stroke-width="5" stroke-linecap="round"/>`,
    outer: `<path d="M126 114 98 124 76 186l-8 83c-2 13 5 20 16 20 8 0 12-5 14-13l21-113-1 119h84l-2-119 21 113c2 8 6 13 14 13 11 0 18-7 16-20l-8-83-22-62-29-10-14 18h-39z" fill="${fill}" fill-opacity=".9" stroke="#fff" stroke-opacity=".38" stroke-width="3"/><path d="m142 113 18 23 18-23-8-12h-20z" fill="#f8fafc" fill-opacity=".83"/><path d="m155 133-20 146h25l1-142 1 142h25l-20-146-8 9z" fill="#fff" fill-opacity=".82"/><path d="m137 148-2 125m49-125 2 125m-162-5q8 5 24 0m128 0q16 5 24 0" stroke="#17243c" stroke-opacity=".2" stroke-width="2"/>`,
    bottom: gender === "female"
      ? `<path d="M111 294c28 12 70 12 98 0l-8 127-9 133h-36l3-143h-8l-8 143h-36l-2-133z" fill="${fill}" fill-opacity=".84" stroke="#fff" stroke-opacity=".45" stroke-width="3"/><path d="M113 310h93m-46-2-3 102" stroke="#fff" stroke-opacity=".33" stroke-width="3"/>`
      : `<path d="M109 294c30 10 73 10 102 0l-7 126-7 134h-36l2-143h-8l-5 143h-36l-3-134z" fill="${fill}" fill-opacity=".84" stroke="#fff" stroke-opacity=".45" stroke-width="3"/><path d="M111 310h98m-48-4-2 98" stroke="#fff" stroke-opacity=".33" stroke-width="3"/>`,
    dress: `<path d="m127 113-28 11-20 62 22 14 15-35-5 61c-5 45-18 83-27 126 42 19 108 19 151 0-9-43-23-81-28-126l-4-61 16 35 22-14-21-62-29-11-12 19h-41z" fill="${fill}" fill-opacity=".84" stroke="#fff" stroke-opacity=".5" stroke-width="3"/><path d="M116 230h88" stroke="#fff" stroke-opacity=".33" stroke-width="3"/>`,
    shoes: `<path d="M118 552c11-5 26-4 38 1l-1 19c-14 8-33 9-48 4-6-2-6-9-2-13zM168 553c12-5 26-4 37 1l15 11c5 4 3 10-3 12-16 5-35 3-49-5z" fill="${fill}" stroke="#fff" stroke-width="3"/><path d="M112 570c15 5 29 4 42-2m15 2c14 6 31 7 48 1" stroke="#fff" stroke-opacity=".7" stroke-width="2"/>`,
    hat: hasHatPhoto
      ? `<g transform="translate(0 ${hatPhotoOffset})"><path d="${photoHatShape}" fill="${fill}" fill-opacity=".18" stroke="#fff" stroke-opacity=".45" stroke-width="1.5"/></g>`
      : `<g transform="translate(0 ${hatPhotoOffset})"><path d="M125 44c4-23 17-36 35-36s31 13 35 36c-21-7-49-7-70 0z" fill="${fill}" stroke="#fff" stroke-opacity=".72" stroke-width="2"/><path d="M116 45c17-9 71-9 88 0-4 8-18 12-44 12s-40-4-44-12z" fill="${fill}" stroke="#fff" stroke-opacity=".85" stroke-width="2"/><path d="M138 36q22-10 44-1" fill="none" stroke="#fff" stroke-opacity=".24" stroke-width="2"/></g>`,
    glasses: `<path d="M124 57c8-4 21-4 30 0l-2 11c-6 5-21 5-27 0zM166 57c9-4 22-4 30 0l-1 11c-6 5-21 5-28 0z" fill="${fill}" fill-opacity=".42" stroke="${fill}" stroke-width="3"/><path d="M154 61h12m-30-2 13 6m34-6-13 6" stroke="${fill}" stroke-width="2.5"/>`,
    necklace: `<path d="M140 118c2 25 10 39 20 43 10-4 18-18 20-43" fill="none" stroke="${fill}" stroke-width="4"/><circle cx="160" cy="162" r="7" fill="${fill}" stroke="#fff" stroke-width="2"/><circle cx="160" cy="162" r="2" fill="#fff"/>`,
    wrist: `<path d="M77 289q7-3 15 0l-2 29q-7 3-15 0z" fill="${fill}" fill-opacity=".82" stroke="#fff" stroke-width="2" transform="rotate(8 84 304)"/><rect x="76" y="296" width="16" height="15" rx="5" fill="${fill}" stroke="#fff" stroke-width="2" transform="rotate(8 84 303)"/><circle cx="84" cy="303" r="4.2" fill="#f8fafc" stroke="${fill}" stroke-width="1.4"/><path d="m84 300 0 3 2 1" fill="none" stroke="${fill}" stroke-width="1.1" stroke-linecap="round"/>`,
    bag: `<path d="M207 194h38l7 65h-51z" fill="${fill}" stroke="#fff" stroke-width="3"/><path d="M213 197c0-28 28-28 29 0" fill="none" stroke="${fill}" stroke-width="5"/><path d="M207 208h44" stroke="#fff" stroke-opacity=".55" stroke-width="3"/>`,
    accessory: `<circle cx="183" cy="183" r="8" fill="${fill}" stroke="#fff" stroke-width="3"/><path d="m181 183 2 2 4-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
  };
  const rank = { bottom: 1, dress: 2, top: 2, outer: 3, shoes: 4, bag: 5, necklace: 6, wrist: 6, glasses: 7, hat: 7, accessory: 6 }[slot] || 6;
  const imageId = `mix-product-photo-${productId}`;
  const productPhotoLayer = imageUrl && slot === "top"
    ? `<defs><clipPath id="${imageId}" clipPathUnits="userSpaceOnUse"><path d="M139 148 160 160 181 148 196 153 210 164 208 258Q160 276 112 258L110 164 124 153z"/></clipPath></defs><image class="mix-top-photo" href="${escapeAttr(imageUrl)}" x="12" y="-193.3" width="255" height="772.3" preserveAspectRatio="none" clip-path="url(#${imageId})"/>`
    : imageUrl && slot === "hat"
      ? `<g transform="translate(0 ${hatPhotoOffset})"><defs><clipPath id="${imageId}" clipPathUnits="userSpaceOnUse"><path d="${photoHatShape}"/></clipPath></defs><image class="mix-hat-photo" href="${escapeAttr(imageUrl)}" x="101.5" y="-22.4" width="108.4" height="98.6" preserveAspectRatio="none" clip-path="url(#${imageId})"/></g>`
      : "";
  return { slot, rank, productId, markup: `<g class="mix-outfit-layer mix-slot-${slot}" data-mix-outfit-layer="${slot}" data-garment-style="${style}" data-has-product-photo="${hasGarmentPhoto}" data-product-id="${productId}" data-color="${fill}" aria-label="${escapeAttr(item.product.name)}">${paths[slot]}${productPhotoLayer}</g>` };
}

function mannequinMarkup(gender, items = []) {
  const crop = gender === "female" ? "640 0 640 1280" : "0 0 640 1280";
  const outfitLayers = items.map((item) => outfitLayerMarkup(item, gender))
    .sort((left, right) => left.rank - right.rank)
    .map((layer) => layer.markup)
    .join("");
  return `<svg viewBox="0 0 320 620" class="mix-mannequin-svg" aria-hidden="true" focusable="false">
    <ellipse cx="160" cy="604" rx="72" ry="9" fill="#344666" opacity=".12"/>
    <svg x="10" y="0" width="300" height="620" viewBox="${crop}" preserveAspectRatio="none" class="mix-mannequin-photo" aria-hidden="true">
      <image href="${escapeAttr(MANNEQUIN_SPRITE_URL)}" x="0" y="0" width="1280" height="1280" preserveAspectRatio="none"/>
    </svg>
    <g class="mix-outfit-layers">${outfitLayers}</g>
  </svg>`;
}
async function useAiLook(state) {
  const items = state.aiResult?.items || [];
  const next = [];
  for (const choice of items) {
    const product = await getProduct(state, choice.productId);
    if (!product || product.status !== "active") continue;
    const variant = product.variants.find((item) => String(item.id) === String(choice.variantId) && item.status === "active" && item.stock > 0);
    const variants = product.variants.filter((item) => item.status === "active" && item.stock > 0);
    if ((variants.length && !variant) || (!variants.length && product.stock <= 0)) continue;
    next.push({ product, variantId: variant?.id || null, size: variant?.size || null, color: variant?.color || null });
  }
  state.items = next;
  state.replacingIndex = null;
  state.sourceLook = null;
  state.editingId = null;
  state.root.querySelector("[data-mix-name]").value = `${STYLE_NAMES[state.root.querySelector("[data-mix-style]").value] || "AI"} · ${OCCASION_NAMES[state.root.querySelector("[data-mix-occasion]").value] || "Hằng ngày"}`;
  setStatus(state, "Bộ gợi ý đã được chuyển vào phòng phối đồ.");
  renderBoard(state);
  state.root.querySelector("[data-mix-board]")?.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function useCuratedLook(state, contentKey, lookKey) {
  const collection = state.collections.find((entry) => entry.contentKey === contentKey);
  if (!collection) return setStatus(state, "Bộ phối này không còn được xuất bản.");
  const looks = Array.isArray(collection.content?.looks) ? collection.content.looks : [{ key: "main", productIds: collection.content?.productIds || [] }];
  const lookIndex = looks.findIndex((look, index) => normalizeLookKey(look, index) === lookKey);
  if (lookIndex < 0) return setStatus(state, "Bộ phối này không còn được xuất bản.");
  const look = looks[lookIndex];
  const next = [];
  for (const selection of getLookItems(look)) {
    const product = await getProduct(state, selection.productId);
    if (!product || product.status !== "active") continue;
    const requestedVariant = selection.variantId
      ? product.variants.find((variant) => String(variant.id) === String(selection.variantId) && variant.status === "active" && variant.stock > 0)
      : null;
    const variant = selection.variantId
      ? requestedVariant
      : [...product.variants].filter((item) => item.status === "active" && item.stock > 0).sort((a, b) => finalPrice(a.salePrice, a.price) - finalPrice(b.salePrice, b.price))[0];
    if (product.variants.length && !variant) continue;
    if (!product.variants.length && product.stock <= 0) continue;
    next.push({ product, variantId: variant?.id || null, size: variant?.size || null, color: variant?.color || null });
  }
  if (!next.length) return setStatus(state, "Các sản phẩm trong bộ mẫu hiện không còn hàng.");
  state.items = next;
  state.replacingIndex = null;
  state.sourceLook = { contentKey, lookKey };
  state.editingId = null;
  state.root.querySelector("[data-mix-name]").value = look.name || look.title || collection.title;
  setStatus(state, "Đã tải bộ phối mẫu. Tồn kho sẽ được kiểm tra lại khi thêm vào giỏ.");
  renderBoard(state);
  trackLookEvent(contentKey, lookKey, "view");
  state.root.querySelector("[data-mix-board]")?.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function addOutfitToCart(state) {
  if (!state.items.length) return;
  if (!customerAuth.isAuthenticated()) {
    setStatus(state, "Đăng nhập để thêm trọn bộ vào giỏ hàng.");
    window.location.hash = "#login?redirect=mix-match";
    return;
  }
  const button = state.root.querySelector("[data-mix-cart]");
  button.disabled = true;
  button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang kiểm tra tồn kho';
  try {
    const cart = await customerCart.addItems(state.items.map((item) => ({
      productId: item.product.id,
      variantId: item.variantId,
      size: item.size,
      color: item.color,
      quantity: 1
    })), state.sourceLook);
    state.root.dispatchEvent(new CustomEvent("mix-match:cart-updated", { bubbles: true, detail: { cart } }));
    notifySuccess("Đã thêm trọn bộ vào giỏ hàng.");
    setStatus(state, "Giỏ hàng đã được cập nhật. Giá và tồn kho cuối cùng được xác nhận ở bước thanh toán.");
  } catch (error) {
    notifyError(error.message || "Không thể thêm bộ phối. Tồn kho có thể vừa thay đổi.");
    setStatus(state, error.message || "Một sản phẩm vừa hết hàng. Hãy cập nhật biến thể rồi thử lại.");
  } finally {
    button.disabled = false;
    button.innerHTML = '<i class="fa-solid fa-bag-shopping"></i> Thêm trọn bộ vào giỏ';
    renderBoard(state);
  }
}

function buyOutfit(state) {
  if (!state.items.length) return setStatus(state, "Chọn ít nhất một món trước khi mua cả bộ.");
  if (state.items.some((item) => itemStock(item) <= 0)) return setStatus(state, "Có món vừa hết hàng. Hãy chọn biến thể khác.");
  const items = state.items.map((item) => {
    const variant = selectedVariant(item);
    const image = variant?.imageUrl || item.product.thumbnailUrl || item.product.galleryUrls?.[0] || null;
    return {
      product_id: item.product.id,
      variant_id: variant?.id || null,
      variant_key: variant ? `${item.product.id}|${variant.id}|${variant.size || ""}|${variant.color || ""}` : `${item.product.id}|base`,
      product_name: item.product.name,
      product_sku: variant?.sku || item.product.sku || null,
      quantity: 1,
      unit_price: itemPrice(item),
      size: variant?.size || null,
      color: variant?.color || null,
      product_image_url: image,
      selected_image_url: variant ? null : image
    };
  });
  try {
    if (!customerAuth.isAuthenticated()) {
      sessionStorage.setItem("pending_checkout_intent", JSON.stringify({
        version: 1, action: "BUY_NOW_BUNDLE", items,
        sourceRoute: "#mix-match", returnRoute: "#checkout?mode=buy-now", createdAt: Date.now()
      }));
      notifySuccess("Đăng nhập để tiếp tục mua cả bộ. Bộ phối đã được giữ lại.");
      window.location.hash = "#login";
      return;
    }
    sessionStorage.setItem("buy_now_checkout", JSON.stringify({ mode: "buy_now", items, created_at: Date.now() }));
    window.location.hash = "#checkout?mode=buy-now";
  } catch {
    notifyError("Không thể mở thanh toán ngay lúc này. Bộ phối của bạn vẫn được giữ nguyên.");
  }
}

function saveCurrentLook(state) {
  if (!state.items.length) return setStatus(state, "Thêm ít nhất một món trước khi lưu.");
  const name = state.root.querySelector("[data-mix-name]").value.trim().slice(0, 80) || "Bộ phối của tôi";
  const id = state.editingId || createId();
  const saved = {
    id, name,
    gender: state.gender,
    items: state.items.map((item) => ({ productId: item.product.id, variantId: item.variantId })),
    updatedAt: new Date().toISOString()
  };
  const next = [saved, ...state.saved.filter((entry) => entry.id !== id)].slice(0, SAVE_LIMIT);
  state.saved = next;
  state.editingId = id;
  persistSavedLooks(state.saved);
  renderSavedLooks(state);
  state.root.querySelector("[data-mix-saved-select]").value = id;
  state.root.querySelector("[data-mix-load-saved]").disabled = false;
  state.root.querySelector("[data-mix-duplicate]").disabled = false;
  notifySuccess("Đã lưu bộ phối trên thiết bị này.");
}

async function loadSavedLook(state) {
  const id = state.root.querySelector("[data-mix-saved-select]").value;
  const saved = state.saved.find((entry) => entry.id === id);
  if (!saved) return;
  const items = [];
  for (const selection of saved.items || []) {
    const product = await getProduct(state, selection.productId);
    const variant = selection.variantId
      ? product?.variants?.find((item) => String(item.id) === String(selection.variantId) && item.status === "active")
      : [...(product?.variants || [])].filter((item) => item.status === "active" && item.stock > 0).sort((a, b) => finalPrice(a.salePrice, a.price) - finalPrice(b.salePrice, b.price))[0] || null;
    if (!product || (selection.variantId && !variant)) continue;
    if (product.variants.length && !variant) continue;
    items.push({ product, variantId: variant?.id || null, size: variant?.size || null, color: variant?.color || null });
  }
  state.items = items;
  state.replacingIndex = null;
  state.gender = saved.gender === "female" ? "female" : "male";
  state.editingId = id;
  state.sourceLook = null;
  state.root.querySelector("[data-mix-name]").value = saved.name;
  renderBoard(state);
}

function duplicateCurrentLook(state) {
  const id = state.root.querySelector("[data-mix-saved-select]").value;
  const saved = state.saved.find((entry) => entry.id === id);
  if (!saved) return;
  const copy = { ...saved, id: createId(), name: `${saved.name} · bản sao`, updatedAt: new Date().toISOString() };
  state.saved = [copy, ...state.saved].slice(0, SAVE_LIMIT);
  persistSavedLooks(state.saved);
  renderSavedLooks(state);
  state.root.querySelector("[data-mix-saved-select]").value = copy.id;
  void loadSavedLook(state).then(() => { state.root.querySelector("[data-mix-name]").value = copy.name; });
  setStatus(state, "Đã tạo bản sao để bạn tiếp tục chỉnh sửa.");
}

async function shareCurrentLook(state) {
  if (!state.items.length) return setStatus(state, "Thêm món vào bộ phối trước khi chia sẻ.");
  const content = {
    name: state.root.querySelector("[data-mix-name]").value.slice(0, 80),
    gender: state.gender,
    items: state.items.map((item) => ({ productId: item.product.id, variantId: item.variantId }))
  };
  const url = new URL(window.location.href);
  url.hash = `mix-match?share=${encodeURIComponent(encodeShareData(content))}`;
  try {
    await navigator.clipboard.writeText(url.toString());
    notifySuccess("Đã sao chép liên kết bộ phối.");
  } catch {
    window.prompt("Sao chép liên kết bộ phối:", url.toString());
  }
}

async function loadSharedOutfit(state) {
  const query = new URLSearchParams(String(window.location.hash.split("?")[1] || ""));
  const share = query.get("share");
  if (!share) return;
  try {
    const payload = decodeShareData(share);
    if (!Array.isArray(payload.items) || payload.items.length > 12) return;
    const items = [];
    for (const selection of payload.items) {
      const product = await getProduct(state, selection.productId);
      const variant = selection.variantId
        ? product?.variants?.find((item) => String(item.id) === String(selection.variantId) && item.status === "active" && item.stock > 0)
        : [...(product?.variants || [])].filter((item) => item.status === "active" && item.stock > 0).sort((a, b) => finalPrice(a.salePrice, a.price) - finalPrice(b.salePrice, b.price))[0] || null;
      if (!product || (selection.variantId && !variant) || (product.variants.length && !variant) || (!product.variants.length && product.stock <= 0)) continue;
      items.push({ product, variantId: variant?.id || null, size: variant?.size || null, color: variant?.color || null });
    }
    state.items = items;
    state.replacingIndex = null;
    state.gender = payload.gender === "female" ? "female" : "male";
    state.root.querySelector("[data-mix-name]").value = String(payload.name || "Bộ phối được chia sẻ").slice(0, 80);
  } catch { setStatus(state, "Liên kết bộ phối không hợp lệ hoặc đã thay đổi."); }
}

async function loadRequestedCollection(state) {
  const query = new URLSearchParams(String(window.location.hash.split("?")[1] || ""));
  const contentKey = query.get("collection");
  const lookKey = query.get("lookKey");
  if (contentKey && lookKey) await useCuratedLook(state, contentKey, lookKey);
}

async function getProduct(state, productId) {
  const existing = state.productMap?.get(Number(productId));
  if (existing) return existing;
  const payload = await getCachedPublicJson(`${API_BASE_URL}/products/${encodeURIComponent(productId)}`, {
    ttlMs: 30_000, maxStaleMs: 5 * 60_000,
    fetchOptions: { headers: { Accept: "application/json" }, credentials: "omit", signal: state.signal || undefined }
  });
  const product = normalizeProduct(payload?.data?.product || payload?.product);
  if (product && product.status === "active") {
    state.productMap ||= new Map();
    state.productMap.set(product.id, product);
  }
  return product;
}

async function trackLookEvent(contentKey, lookKey, action) {
  try {
    if (action === "view") {
      const storageKey = `nl-mix-match-view:${contentKey}:${lookKey}`;
      if (sessionStorage.getItem(storageKey)) return;
      sessionStorage.setItem(storageKey, "1");
    }
    await customerApi("/cms/mix-match/events", {
      method: "POST", auth: false, routeScoped: false, body: { action, contentKey, lookKey }, timeout: 8000
    });
  } catch {}
}

function renderSavedLooks(state) {
  const select = state.root.querySelector("[data-mix-saved-select]");
  if (!select) return;
  const selected = select.value;
  select.innerHTML = '<option value="">Chọn bộ phối đã lưu</option>' + state.saved.map((item) => `<option value="${escapeAttr(item.id)}">${escapeHtml(item.name)}</option>`).join("");
  if (state.saved.some((item) => item.id === selected)) select.value = selected;
}

function readSavedLooks() {
  try {
    const value = JSON.parse(localStorage.getItem(savedStorageKey()) || "[]");
    return Array.isArray(value) ? value.filter((item) => item?.id && Array.isArray(item.items)).slice(0, SAVE_LIMIT) : [];
  } catch { return []; }
}

function persistSavedLooks(items) {
  try { localStorage.setItem(savedStorageKey(), JSON.stringify(items.slice(0, SAVE_LIMIT))); } catch {}
}

function savedStorageKey() {
  const user = customerAuth.getUser?.();
  const account = user?.id ? `customer:${user.id}` : "device";
  return `nl-mix-match:v1:${account}`;
}

function selectedColors(state) {
  return [...state.root.querySelectorAll("[data-mix-color][aria-pressed='true']")].map((button) => button.dataset.mixColor);
}

function selectedVariant(item) {
  return item.product.variants.find((variant) => String(variant.id) === String(item.variantId)) || null;
}

function itemPrice(item) {
  const variant = selectedVariant(item);
  return finalPrice(variant?.salePrice ?? item.product.salePrice, variant?.price ?? item.product.price);
}

function itemStock(item) {
  return Number(selectedVariant(item)?.stock ?? item.product.stock ?? 0);
}

function finalPrice(salePrice, price) {
  const sale = Number(salePrice);
  const regular = Number(price || 0);
  return sale > 0 ? sale : regular;
}

function normalizeProduct(raw = {}) {
  if (!raw?.id) return null;
  return {
    id: Number(raw.id),
    name: String(raw.name || "Sản phẩm"),
    sku: raw.sku || "",
    brand: String(raw.brand || ""),
    categoryName: String(raw.categoryName || raw.category_name || "Sản phẩm"),
    price: Number(raw.price || 0),
    salePrice: raw.salePrice == null && raw.sale_price == null ? null : Number(raw.salePrice ?? raw.sale_price),
    stock: Number(raw.stock || 0),
    sold: Number(raw.sold || 0),
    status: raw.status || "active",
    thumbnailUrl: raw.thumbnailUrl || raw.thumbnail_url || null,
    galleryUrls: Array.isArray(raw.galleryUrls) ? raw.galleryUrls : parseArray(raw.gallery_urls),
    variants: (Array.isArray(raw.variants) ? raw.variants : []).map((variant) => ({
      id: Number(variant.id),
      sku: variant.sku || "",
      size: variant.size || null,
      color: variant.color || null,
      colorCode: variant.colorCode || variant.color_code || null,
      imageUrl: variant.imageUrl || variant.image_url || null,
      price: variant.price == null ? null : Number(variant.price),
      salePrice: variant.salePrice == null && variant.sale_price == null ? null : Number(variant.salePrice ?? variant.sale_price),
      stock: Number(variant.stock || 0),
      status: variant.status || "active"
    }))
  };
}

function getLookItems(look = {}) {
  if (Array.isArray(look.items)) return look.items.map((item) => typeof item === "number" ? { productId: item } : item).filter((item) => item?.productId);
  return (Array.isArray(look.productIds) ? look.productIds : []).map((productId) => ({ productId }));
}

function normalizeLookKey(look, index) {
  return String(look?.key || look?.slug || (index === 0 ? "main" : `look-${index + 1}`)).trim().toLowerCase();
}

function listFrom(payload, key) {
  if (Array.isArray(payload?.data?.[key])) return payload.data[key];
  if (Array.isArray(payload?.[key])) return payload[key];
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function parseArray(value) {
  if (Array.isArray(value)) return value;
  try { return JSON.parse(value || "[]"); } catch { return []; }
}

function setStatus(state, message) {
  const target = state.root.querySelector("[data-mix-status]");
  if (target) target.textContent = message;
}

function formatCurrency(value) {
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0));
}

function normalizeText(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function escapeAttr(value) { return escapeHtml(value); }

function createId() {
  return globalThis.crypto?.randomUUID?.() || `look-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function encodeShareData(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeShareData(value) {
  const binary = atob(String(value).replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
