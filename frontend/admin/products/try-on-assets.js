import { notifyError, notifySuccess } from "../../assets/js/notify.js";
import { productService } from "../services/product.service.js";
import { uploadService } from "../services/upload.service.js";

const FITTING_MODEL_URL = new URL("../../assets/images/mix-match-models-v2.png", import.meta.url).href;
const ZONES = Object.freeze({
  head: { label: "Đầu / mũ", box: [37, 1, 26, 8, 60], fit: [50, 4.5, 26, 9] },
  neck: { label: "Cổ / dây chuyền", box: [43, 14, 14, 8, 70], fit: [50, 15, 16, 8] },
  top: { label: "Áo / thân trên", box: [25, 18, 50, 25, 20], fit: [50, 28, 48, 36] },
  outer: { label: "Áo khoác", box: [22, 16, 56, 29, 30], fit: [50, 29, 54, 40] },
  bottom: { label: "Quần / chân váy", box: [29, 40, 42, 41, 20], fit: [50, 62, 44, 45] },
  dress: { label: "Đầm / đồ liền", box: [23, 18, 54, 63, 20], fit: [50, 48, 54, 64] },
  "wrist-left": { label: "Cổ tay trái", box: [13, 37, 8, 9, 60], fit: [17, 43, 8, 10] },
  "wrist-right": { label: "Cổ tay phải", box: [79, 37, 8, 9, 60], fit: [83, 43, 8, 10] },
  shoes: { label: "Giày / bàn chân", box: [29, 83, 42, 13, 25], fit: [50, 92, 34, 12] },
  bag: { label: "Túi xách", box: [65, 27, 23, 48, 45], fit: [69, 47, 22, 36] },
  accessory: { label: "Phụ kiện khác", box: [39, 16, 22, 24, 50], fit: [50, 35, 20, 24] }
});
const CLIP_WIDTH = 512 * (620 / 1536);
const CLIP_X = (320 - CLIP_WIDTH) / 2;

export function renderProductTryOnSection(product) {
  if (!product?.id) return `<section class="admin-product-form-section admin-tryon-setup-note"><div class="admin-product-form-section-title"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><div><h3>Ảnh thử đồ</h3><p>Cài ảnh riêng cho từng màu, size và mẫu người.</p></div></div><p>Lưu sản phẩm trước để mở phòng cấu hình ảnh thử đồ ngay trong phần sửa sản phẩm.</p></section>`;
  const zones = Object.entries(ZONES).map(([key, value]) => `<option value="${key}">${value.label}</option>`).join("");
  return `<section class="admin-product-form-section admin-product-tryon" data-product-tryon data-product-id="${Number(product.id)}">
    <div class="admin-product-form-section-title"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><div><h3>Ảnh thử đồ</h3><p>Ảnh PNG/WebP trong suốt, liên kết chính xác với biến thể và mẫu người.</p></div><span class="admin-tryon-count" data-tryon-count>Đang tải ảnh đã cài…</span></div>
    <p class="admin-tryon-save-note" data-tryon-save-note role="note"><i class="fa-solid fa-circle-info" aria-hidden="true"></i><span><strong>Ảnh thử đồ có nút lưu riêng.</strong> Chọn đúng biến thể, tải ảnh lên rồi nhấn <strong>Lưu ảnh thử đồ</strong>. Nút ở cuối form chỉ lưu thông tin sản phẩm.</span></p>
    <div class="admin-tryon-layout">
      <div class="admin-tryon-controls">
        <div class="admin-tryon-select-grid">
          <label><span>Biến thể / màu / size</span><select data-tryon-variant><option value="">Đang tải biến thể…</option></select></label>
          <label><span>Mẫu người</span><select data-tryon-gender><option value="male">Nam</option><option value="female">Nữ</option></select></label>
          <label class="admin-tryon-zone"><span>Vùng cơ thể</span><select data-tryon-zone>${zones}</select></label>
        </div>
        <div class="admin-tryon-upload" data-tryon-dropzone>
          <input type="file" accept="image/png,image/webp" data-tryon-file hidden>
          <span class="admin-tryon-upload-icon"><i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i></span>
          <div><strong data-tryon-upload-title>Chọn ảnh thử đồ đã tách nền</strong><small>PNG/WebP nền trong suốt · tự cắt viền và căn theo vùng · tối đa 5 MB</small></div>
          <button type="button" data-tryon-choose>Chọn ảnh</button>
        </div>
        <div class="admin-tryon-size-grid">
          <label><span>Ngang (%)</span><input type="number" min="0" max="100" step="0.1" data-tryon-x></label>
          <label><span>Dọc (%)</span><input type="number" min="0" max="100" step="0.1" data-tryon-y></label>
          <label><span>Rộng (%)</span><input type="number" min="0.1" max="100" step="0.1" data-tryon-width></label>
          <label><span>Cao (%)</span><input type="number" min="0.1" max="100" step="0.1" data-tryon-height></label>
          <label><span>Xoay (°)</span><input type="number" min="-180" max="180" step="0.5" data-tryon-rotation></label>
          <label><span>Lớp hiển thị</span><input type="number" min="-10" max="100" step="1" data-tryon-z-index></label>
        </div>
        <div class="admin-tryon-actions"><button type="button" class="admin-tryon-reset" data-tryon-defaults><i class="fa-solid fa-crosshairs" aria-hidden="true"></i> Tự căn theo vùng</button><button type="button" class="admin-tryon-delete" data-tryon-delete hidden><i class="fa-regular fa-trash-can" aria-hidden="true"></i> Gỡ ảnh</button><button type="button" class="admin-tryon-save" data-tryon-save disabled><i class="fa-regular fa-floppy-disk" aria-hidden="true"></i> Lưu ảnh thử đồ</button></div>
        <p class="admin-tryon-status" data-tryon-status aria-live="polite">Chọn biến thể và ảnh PNG/WebP nền trong suốt để bắt đầu.</p>
      </div>
      <div class="admin-tryon-preview-card"><div class="admin-tryon-preview-heading"><div><strong>Xem trước trực tiếp</strong><small>Kéo ảnh trên mẫu để căn vị trí; dùng nút góc để chỉnh kích thước.</small></div><span data-tryon-preview-gender>Nam</span></div><div class="admin-tryon-canvas" data-tryon-canvas aria-label="Kéo ảnh thử đồ để căn vị trí"></div></div>
    </div>
  </section>`;
}

export function bindProductTryOnSection(modal, product) {
  const root = modal.querySelector("[data-product-tryon]");
  if (!root || !product?.id) return;
  const controls = {
    variant: root.querySelector("[data-tryon-variant]"), gender: root.querySelector("[data-tryon-gender]"), zone: root.querySelector("[data-tryon-zone]"),
    x: root.querySelector("[data-tryon-x]"), y: root.querySelector("[data-tryon-y]"), width: root.querySelector("[data-tryon-width]"),
    height: root.querySelector("[data-tryon-height]"), rotation: root.querySelector("[data-tryon-rotation]"), zIndex: root.querySelector("[data-tryon-z-index]")
  };
  const status = root.querySelector("[data-tryon-status]");
  const canvas = root.querySelector("[data-tryon-canvas]");
  const saveButton = root.querySelector("[data-tryon-save]");
  const deleteButton = root.querySelector("[data-tryon-delete]");
  let variants = [];
  let records = [];
  let variantsLoadFailed = false;
  let assetsLoadFailed = false;
  let currentRecord = null;
  let imageUrl = "";
  let imageAspect = null;
  let interaction = null;

  const getVariantId = () => controls.variant.value === "base" ? null : Number(controls.variant.value) || null;
  const getBox = () => Object.fromEntries(Object.entries(controls).filter(([key]) => ["x", "y", "width", "height", "rotation", "zIndex"].includes(key)).map(([key, input]) => [key, Number(input.value)]));
  const getKey = () => ({ variantId: getVariantId(), gender: controls.gender.value });
  const setStatus = (text, kind = "") => { status.textContent = text; status.className = `admin-tryon-status${kind ? ` is-${kind}` : ""}`; };

  function fillDefaults(zoneKey = inferZone(product)) {
    const values = ZONES[zoneKey]?.box || ZONES.accessory.box;
    [controls.x, controls.y, controls.width, controls.height, controls.zIndex].forEach((input, index) => { input.value = values[index]; });
    controls.rotation.value = "0";
    controls.zone.value = zoneKey;
  }

  function fitImageToZone(zoneKey = controls.zone.value, aspectRatio = imageAspect) {
    const zone = ZONES[zoneKey] || ZONES.accessory;
    const [centerX, centerY, maxWidth, maxHeight] = zone.fit;
    if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) return fillDefaults(zoneKey);
    let width = maxWidth;
    let height = width * 3.2 / (aspectRatio * 6.2);
    if (height > maxHeight) {
      height = maxHeight;
      width = height * aspectRatio * 6.2 / 3.2;
    }
    width = Math.min(width, centerX * 2, (100 - centerX) * 2);
    height = Math.min(height, centerY * 2, (100 - centerY) * 2);
    controls.x.value = round(clamp(centerX - width / 2, 0, 100 - width));
    controls.y.value = round(clamp(centerY - height / 2, 0, 100 - height));
    controls.width.value = round(width);
    controls.height.value = round(height);
    controls.rotation.value = "0";
    controls.zIndex.value = zone.box[4];
    controls.zone.value = zoneKey;
  }

  function renderPreview() {
    const gender = controls.gender.value;
    const box = getBox();
    const scaleX = 3.2, scaleY = 6.2;
    const x = box.x * scaleX, y = box.y * scaleY, width = box.width * scaleX, height = box.height * scaleY;
    const centerX = x + width / 2, centerY = y + height / 2;
    const clipId = `admin-tryon-clip-${Number(product.id)}-${gender}`;
    const spriteX = gender === "female" ? CLIP_X - CLIP_WIDTH : CLIP_X;
    const layer = imageUrl ? `<g data-tryon-move transform="rotate(${box.rotation} ${centerX} ${centerY})"><image href="${escapeAttr(imageUrl)}" x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none"/><rect class="admin-tryon-selection" x="${x}" y="${y}" width="${width}" height="${height}"/><circle class="admin-tryon-resize" data-tryon-resize cx="${x + width}" cy="${y + height}" r="5"/></g>` : "";
    const empty = imageUrl ? "" : '<div class="admin-tryon-empty">Ảnh đang chờ cấu hình</div><span class="admin-tryon-canvas-hint">Ảnh quảng cáo không dùng thay ảnh thử đồ</span>';
    canvas.innerHTML = `<svg viewBox="0 0 320 620" role="img" aria-label="Mẫu ${gender === "female" ? "nữ" : "nam"} xem trước ảnh thử đồ"><defs><clipPath id="${clipId}" clipPathUnits="userSpaceOnUse"><rect x="${CLIP_X}" y="0" width="${CLIP_WIDTH}" height="620"/></clipPath></defs><ellipse cx="160" cy="604" rx="72" ry="9" fill="#344666" opacity=".12"/><g clip-path="url(#${clipId})"><image x="${spriteX}" y="0" width="${CLIP_WIDTH * 2}" height="620" href="${escapeAttr(FITTING_MODEL_URL)}" preserveAspectRatio="none"/></g>${layer}</svg>${empty}`;
    root.querySelector("[data-tryon-preview-gender]").textContent = gender === "female" ? "Mẫu nữ" : "Mẫu nam";
  }

  function refreshCount() {
    const configured = records.filter((record) => record?.type === "mix_match_tryon" && record.imageUrl).length;
    root.querySelector("[data-tryon-count]").textContent = `${configured} ảnh đã cài`;
  }

  function loadCurrentRecord() {
    const key = getKey();
    if (variants.length && !key.variantId) {
      currentRecord = null;
      imageUrl = "";
      deleteButton.hidden = true;
      saveButton.disabled = true;
      fillDefaults(inferZone(product));
      setStatus("Chọn đúng màu và size trước khi cấu hình ảnh thử đồ.", "warning");
      renderPreview();
      return;
    }
    currentRecord = records.find((record) => record?.type === "mix_match_tryon"
      && Number(record.content?.productId) === Number(product.id)
      && (record.content?.variantId == null ? key.variantId == null : Number(record.content.variantId) === key.variantId)
      && record.content?.gender === key.gender) || null;
    if (currentRecord) {
      const config = currentRecord.content || {};
      controls.zone.value = ZONES[config.zone] ? config.zone : inferZone(product);
      controls.x.value = config.x ?? ZONES[controls.zone.value].box[0];
      controls.y.value = config.y ?? ZONES[controls.zone.value].box[1];
      controls.width.value = config.width ?? ZONES[controls.zone.value].box[2];
      controls.height.value = config.height ?? ZONES[controls.zone.value].box[3];
      controls.rotation.value = config.rotation ?? 0;
      controls.zIndex.value = config.zIndex ?? ZONES[controls.zone.value].box[4];
      imageUrl = currentRecord.imageUrl || "";
      imageAspect = Number(config.imageAspect) > 0 ? Number(config.imageAspect) : null;
      if (imageUrl && !imageAspect) {
        const selectedUrl = imageUrl;
        loadImageAspect(selectedUrl).then((aspect) => {
          if (aspect && root.isConnected && imageUrl === selectedUrl) imageAspect = aspect;
        });
      }
      root.querySelector("[data-tryon-upload-title]").textContent = imageUrl ? "Ảnh thử đồ đã được tải lên" : "Chọn ảnh thử đồ đã tách nền";
      deleteButton.hidden = !currentRecord.id;
      saveButton.disabled = !imageUrl;
      setStatus(imageUrl ? "Đã tìm thấy ảnh đúng biến thể. Bạn có thể kéo ảnh trên mẫu để căn lại." : "Bản ghi chưa có ảnh. Hãy tải ảnh PNG/WebP nền trong suốt.", imageUrl ? "success" : "warning");
    } else {
      imageUrl = "";
      imageAspect = null;
      deleteButton.hidden = true;
      saveButton.disabled = true;
      root.querySelector("[data-tryon-upload-title]").textContent = "Chọn ảnh thử đồ đã tách nền";
      fillDefaults(inferZone(product));
      setStatus("Chưa có ảnh cho lựa chọn này. Tải ảnh riêng; ảnh quảng cáo không được dùng thay thế.", "warning");
    }
    renderPreview();
  }

  function setGeometryFromPointer(event) {
    if (!interaction) return;
    const svg = canvas.querySelector("svg");
    const bounds = svg?.getBoundingClientRect();
    if (!bounds?.width || !bounds?.height) return;
    const deltaX = (event.clientX - interaction.startX) / bounds.width * 100;
    const deltaY = (event.clientY - interaction.startY) / bounds.height * 100;
    const original = interaction.box;
    if (interaction.mode === "resize") {
      const maxWidth = Math.max(1, 100 - original.x);
      const maxHeight = Math.max(1, 100 - original.y);
      controls.width.value = round(clamp(original.width + deltaX, 1, maxWidth));
      controls.height.value = round(clamp(original.height + deltaY, 1, maxHeight));
    } else {
      controls.x.value = round(clamp(original.x + deltaX, 0, 100 - original.width));
      controls.y.value = round(clamp(original.y + deltaY, 0, 100 - original.height));
    }
    renderPreview();
  }

  root.querySelector("[data-tryon-choose]").addEventListener("click", () => root.querySelector("[data-tryon-file]").click());
  const fileInput = root.querySelector("[data-tryon-file]");
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      if (!/^(?:image\/png|image\/webp)$/i.test(file.type)) throw new Error("Chỉ nhận ảnh PNG hoặc WebP có nền trong suốt.");
      if (file.size > 5 * 1024 * 1024) throw new Error("Ảnh thử đồ không được vượt quá 5 MB.");
      const prepared = await trimTransparentPadding(file);
      if (prepared.file.size > 5 * 1024 * 1024) throw new Error("Ảnh sau khi căn viền trong suốt vượt quá 5 MB.");
      setStatus("Đang tải ảnh thử đồ lên kho ảnh N&L…");
      const response = await uploadService.uploadProductImage(prepared.file, { showLoading: false, showErrorToast: false });
      const uploaded = response.data?.url ? response.data : response.data?.files?.[0] || response.data?.images?.[0] || response.data?.image || response.data?.file || response.data?.items?.[0] || response.data?.data?.files?.[0] || response.data?.data?.image;
      if (!uploaded?.url) throw new Error("Kho ảnh không trả về đường dẫn hợp lệ.");
      imageUrl = uploaded.url;
      imageAspect = prepared.aspectRatio;
      fitImageToZone(controls.zone.value, imageAspect);
      root.querySelector("[data-tryon-upload-title]").textContent = file.name;
      saveButton.disabled = false;
      renderPreview();
      setStatus("Ảnh đã tải lên tạm thời, chưa hiển thị cho khách. Hãy nhấn Lưu ảnh thử đồ để lưu cấu hình.", "warning");
    } catch (error) { setStatus(error.message || "Không thể tải ảnh thử đồ.", "error"); notifyError(error.message || "Không thể tải ảnh thử đồ."); }
    finally { fileInput.value = ""; }
  });
  const dropzone = root.querySelector("[data-tryon-dropzone]");
  ["dragenter", "dragover"].forEach((name) => dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.add("is-dragging"); }));
  ["dragleave", "drop"].forEach((name) => dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.remove("is-dragging"); }));
  dropzone.addEventListener("drop", (event) => { const [file] = event.dataTransfer?.files || []; if (file) { const transfer = new DataTransfer(); transfer.items.add(file); fileInput.files = transfer.files; fileInput.dispatchEvent(new Event("change")); } });
  controls.variant.addEventListener("change", loadCurrentRecord);
  controls.gender.addEventListener("change", loadCurrentRecord);
  controls.zone.addEventListener("change", () => { fitImageToZone(controls.zone.value); renderPreview(); });
  Object.entries(controls).filter(([key]) => ["x", "y", "width", "height", "rotation", "zIndex"].includes(key)).forEach(([, input]) => input.addEventListener("input", renderPreview));
  root.querySelector("[data-tryon-defaults]").addEventListener("click", () => { fitImageToZone(controls.zone.value); renderPreview(); setStatus(imageAspect ? "Đã tự căn tỷ lệ và vị trí theo mẫu người." : "Đã căn vị trí mặc định cho vùng đã chọn.", "success"); });
  canvas.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest("[data-tryon-resize]");
    const moveLayer = event.target.closest("[data-tryon-move]");
    if (!handle && !moveLayer) return;
    const box = getBox();
    interaction = { mode: handle ? "resize" : "move", startX: event.clientX, startY: event.clientY, box };
    event.preventDefault();
    try { canvas.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional for old touch browsers. */ }
  });
  canvas.addEventListener("pointermove", setGeometryFromPointer);
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((name) => canvas.addEventListener(name, () => { interaction = null; }));
  root.querySelector("[data-tryon-save]").addEventListener("click", saveAsset);
  root.querySelector("[data-tryon-delete]").addEventListener("click", deleteAsset);

  async function saveAsset() {
    if (assetsLoadFailed || (variantsLoadFailed && !Array.isArray(product.variants))) return setStatus("Không tải được danh sách biến thể/ảnh đã cài. Hãy đóng và mở lại form để tránh lưu sai liên kết.", "error");
    const variantId = getVariantId();
    if (variants.length && !variantId) return setStatus("Chọn đúng màu và size của ảnh thử đồ.", "error");
    if (!imageUrl) return setStatus("Tải ảnh PNG/WebP nền trong suốt trước khi lưu.", "error");
    const box = getBox();
    if (Object.values(box).some((value) => !Number.isFinite(value)) || box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0 || box.x + box.width > 100 || box.y + box.height > 100 || box.rotation < -180 || box.rotation > 180 || box.zIndex < -10 || box.zIndex > 100) return setStatus("Tọa độ hoặc lớp hiển thị chưa hợp lệ.", "error");
    const key = `tryon-p${Number(product.id)}-${variantId || "base"}-${controls.gender.value}`;
    const payload = { contentKey: key, type: "mix_match_tryon", title: `Ảnh thử đồ · ${product.name}`, status: "published", sortOrder: 0, imageUrl, content: { productId: Number(product.id), variantId, gender: controls.gender.value, zone: controls.zone.value, ...(imageAspect ? { imageAspect } : {}), ...box } };
    const button = saveButton;
    button.disabled = true;
    setStatus("Đang xác minh ảnh và lưu cấu hình…");
    try {
      const response = currentRecord?.id
        ? await productService.updateTryOnAsset(product.id, currentRecord.id, payload, { showLoading: false, showErrorToast: false })
        : await productService.createTryOnAsset(product.id, payload, { showLoading: false, showErrorToast: false });
      const saved = response.data?.content || response.data?.item || response.data;
      records = records.filter((record) => record.id !== saved.id && record.contentKey !== key);
      records.push(saved);
      currentRecord = saved;
      refreshCount();
      deleteButton.hidden = !saved.id;
      setStatus("Đã lưu và liên kết ảnh với đúng biến thể, mẫu người. Khách hàng có thể dùng ngay.", "success");
      notifySuccess("Đã lưu ảnh thử đồ cho sản phẩm.");
    } catch (error) {
      setStatus(error.message || "Không thể lưu ảnh thử đồ.", "error");
      notifyError(error.message || "Không thể lưu ảnh thử đồ.");
    } finally { button.disabled = !imageUrl; }
  }

  async function deleteAsset() {
    if (!currentRecord?.id || !window.confirm("Gỡ cấu hình ảnh thử đồ này khỏi sản phẩm? Ảnh quảng cáo và dữ liệu sản phẩm sẽ được giữ nguyên.")) return;
    deleteButton.disabled = true;
    try {
      await productService.deleteTryOnAsset(product.id, currentRecord.id, { showLoading: false, showErrorToast: false });
      records = records.filter((record) => record.id !== currentRecord.id);
      refreshCount();
      loadCurrentRecord();
      notifySuccess("Đã gỡ ảnh thử đồ khỏi biến thể.");
    } catch (error) { setStatus(error.message || "Không thể gỡ ảnh thử đồ.", "error"); notifyError(error.message || "Không thể gỡ ảnh thử đồ."); }
    finally { deleteButton.disabled = false; }
  }

  Promise.all([
    productService.getVariants(product.id, { showLoading: false, showErrorToast: false }).then((response) => { variants = response.data?.variants || response.data?.items || []; }).catch(() => { variantsLoadFailed = true; variants = Array.isArray(product.variants) ? product.variants : []; }),
    productService.listTryOnAssets(product.id, { showLoading: false, showErrorToast: false }).then((response) => { records = response.data?.items || []; }).catch(() => { assetsLoadFailed = true; records = []; })
  ]).then(() => {
    if (!root.isConnected) return;
    if (assetsLoadFailed || (variantsLoadFailed && !Array.isArray(product.variants))) {
      refreshCount();
      controls.variant.disabled = true;
      controls.gender.disabled = true;
      controls.zone.disabled = true;
      root.querySelector("[data-tryon-file]").disabled = true;
      root.querySelector("[data-tryon-choose]").disabled = true;
      root.querySelector("[data-tryon-defaults]").disabled = true;
      saveButton.disabled = true;
      setStatus("Không tải được danh sách biến thể hoặc ảnh đã cài. Hãy đóng và mở lại form trước khi tiếp tục.", "error");
      renderPreview();
      return;
    }
    controls.variant.innerHTML = variants.length
      ? `<option value="">Chọn màu và size</option>${variants.map((variant) => `<option value="${Number(variant.id)}">${escape([variant.color, variant.size, variant.sku].filter(Boolean).join(" · ") || `Biến thể ${variant.id}`)}</option>`).join("")}`
      : '<option value="base">Sản phẩm không có biến thể</option>';
    controls.variant.value = variants.length ? "" : "base";
    controls.variant.disabled = !variants.length;
    refreshCount();
    loadCurrentRecord();
  });
}

function inferZone(product) {
  const text = normalize(`${product?.name || ""} ${product?.categoryName || product?.category_name || ""} ${product?.category?.name || ""}`);
  if (/mu|non|hat/.test(text)) return "head";
  if (/day chuyen|vong co|necklace/.test(text)) return "neck";
  if (/dong ho|watch|vong tay/.test(text)) return "wrist-left";
  if (/giay|sneaker|dep|boot/.test(text)) return "shoes";
  if (/tui xach|tui deo|bag/.test(text)) return "bag";
  if (/dam|do lien|jumpsuit/.test(text)) return "dress";
  if (/ao khoac|jacket|coat|blazer/.test(text)) return "outer";
  if (/quan|chan vay|short|jean|skirt/.test(text)) return "bottom";
  if (/ao|shirt|hoodie|sweater/.test(text)) return "top";
  return "accessory";
}
function normalize(value) { return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
function round(value) { return Math.round(value * 10) / 10; }
function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" })[character]); }
function escapeAttr(value) { return escape(value); }

async function trimTransparentPadding(file) {
  if (!globalThis.createImageBitmap) throw new Error("Trình duyệt không hỗ trợ căn ảnh tự động. Hãy dùng Chrome hoặc Edge mới.");
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width > 8192 || bitmap.height > 8192) throw new Error("Kích thước ảnh thử đồ không hợp lệ.");
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const scan = document.createElement("canvas");
    scan.width = Math.max(1, Math.round(bitmap.width * scale));
    scan.height = Math.max(1, Math.round(bitmap.height * scale));
    const scanContext = scan.getContext("2d", { willReadFrequently: true });
    scanContext.drawImage(bitmap, 0, 0, scan.width, scan.height);
    const pixels = scanContext.getImageData(0, 0, scan.width, scan.height).data;
    let transparent = 0, minX = scan.width, minY = scan.height, maxX = -1, maxY = -1;
    for (let y = 0; y < scan.height; y++) {
      for (let x = 0; x < scan.width; x++) {
        const alpha = pixels[(y * scan.width + x) * 4 + 3];
        if (alpha < 250) transparent++;
        if (alpha > 16) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
      }
    }
    if (transparent / (scan.width * scan.height) < .005 || maxX < minX || maxY < minY) {
      throw new Error("Ảnh chưa có vùng nền trong suốt đủ lớn. Hãy tải ảnh trang phục đã tách nền riêng.");
    }
    const scaleX = bitmap.width / scan.width, scaleY = bitmap.height / scan.height;
    const sourceX = Math.max(0, Math.floor(minX * scaleX));
    const sourceY = Math.max(0, Math.floor(minY * scaleY));
    const sourceRight = Math.min(bitmap.width, Math.ceil((maxX + 1) * scaleX));
    const sourceBottom = Math.min(bitmap.height, Math.ceil((maxY + 1) * scaleY));
    const sourceWidth = sourceRight - sourceX, sourceHeight = sourceBottom - sourceY;
    const padding = Math.max(2, Math.round(Math.min(sourceWidth, sourceHeight) * .03));
    const trimmed = document.createElement("canvas");
    trimmed.width = sourceWidth + padding * 2;
    trimmed.height = sourceHeight + padding * 2;
    const context = trimmed.getContext("2d");
    context.clearRect(0, 0, trimmed.width, trimmed.height);
    context.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, padding, padding, sourceWidth, sourceHeight);
    const blob = await new Promise((resolve) => trimmed.toBlob(resolve, file.type, file.type === "image/webp" ? .98 : undefined));
    if (!blob) throw new Error("Không thể xử lý ảnh trong suốt trên trình duyệt này.");
    const extension = blob.type === "image/webp" ? ".webp" : ".png";
    const name = `${file.name.replace(/\.(?:png|webp)$/i, "")}-fitting${extension}`;
    return { file: new File([blob], name, { type: blob.type, lastModified: file.lastModified }), aspectRatio: trimmed.width / trimmed.height };
  } finally { bitmap.close?.(); }
}

function loadImageAspect(url) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth && image.naturalHeight ? image.naturalWidth / image.naturalHeight : null);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}
