import { customerApi } from "./customer-auth.js?v=20261207-customer-session-v1";
import { notifyError, notifySuccess } from "../../../assets/js/notify.js";

const REASONS = Object.freeze({ wrong_item: "Nhận sai sản phẩm", damaged: "Sản phẩm bị hư hỏng", not_as_described: "Không đúng mô tả", size: "Không vừa kích cỡ", quality: "Vấn đề chất lượng", other: "Lý do khác" });
const STATUS = Object.freeze({ requested: "Đã gửi yêu cầu", approved: "Đã duyệt", rejected: "Không được chấp nhận", pickup_assigned: "Đã phân công nhận hàng", pickup_accepted: "Shipper đã nhận nhiệm vụ", pickup_in_progress: "Shipper đang nhận hàng", pickup_failed: "Chưa thể nhận hàng", awaiting_warehouse: "Đang chuyển về cửa hàng", inspected: "Đã kiểm tra hàng", refund_prepared: "Đang chuẩn bị hoàn tiền", exchange_delivery_assigned: "Đã phân công giao hàng đổi", exchange_delivery_in_progress: "Đang giao hàng đổi", exchange_delivery_failed: "Đang xử lý giao hàng đổi", resolved: "Đã xử lý xong", cancelled: "Đã hủy yêu cầu" });

export function mountCustomerReturnCenter(root, order) {
  if (!root || !order || String(order.status || "").toLowerCase() !== "completed") return;
  const shipmentPanel = root.querySelector(".customer-shipment-panel");
  if (!shipmentPanel || root.querySelector("[data-customer-return-center]")) return;
  const panel = document.createElement("section");
  panel.className = "customer-order-panel customer-return-center";
  panel.dataset.customerReturnCenter = String(order.id || "");
  panel.innerHTML = `<div class="customer-order-panel-title">Đổi trả &amp; hoàn tiền</div><p class="customer-return-intro">Bạn có thể gửi yêu cầu trong vòng 7 ngày sau khi nhận hàng.</p><div class="customer-return-panel-content" data-return-panel-content><span class="customer-return-muted">Đang kiểm tra điều kiện đổi trả…</span></div>`;
  shipmentPanel.insertAdjacentElement("afterend", panel);
  panel.addEventListener("click", (event) => {
    const create = event.target.closest("[data-return-start]");
    if (create) { void openCreateModal(order.id, panel.__eligibility, panel); return; }
    const track = event.target.closest("[data-return-track]");
    if (track) void openRequestDetail(track.dataset.returnTrack);
  });
  void loadPanel(order, panel);
}

async function loadPanel(order, panel) {
  const content = panel.querySelector("[data-return-panel-content]");
  try {
    const orderId = encodeURIComponent(order.id || order.orderId || "");
    const [eligibilityResponse, listResponse] = await Promise.all([
      customerApi(`/returns/order/${orderId}/eligibility`, { routeScoped: false }),
      customerApi(`/returns/order/${orderId}`, { routeScoped: false })
    ]);
    if (!panel.isConnected) return;
    const eligibility = eligibilityResponse?.data || {};
    const requests = listResponse?.data?.requests || [];
    panel.__eligibility = eligibility;
    const available = eligibility.items?.some((item) => Number(item.eligibleQuantity) > 0);
    content.innerHTML = `${eligibility.eligible && available ? '<button type="button" class="customer-return-start" data-return-start><i class="fa-solid fa-arrow-rotate-left"></i> Tạo yêu cầu đổi trả</button>' : `<p class="customer-return-muted">${!eligibility.eligible ? "Đơn đã hết thời hạn đổi trả 7 ngày hoặc chưa đủ điều kiện." : "Các sản phẩm trong đơn đã được gửi yêu cầu đổi trả."}</p>`}${requests.length ? `<div class="customer-return-request-list">${requests.map((request) => `<article><div><strong>${escapeHtml(request.requestCode)}</strong><span class="customer-return-status is-${escapeHtml(request.status)}">${escapeHtml(STATUS[request.status] || request.status)}</span></div><small>${request.requestType === "exchange" ? "Đổi sản phẩm" : "Trả hàng / hoàn tiền"} · ${escapeHtml(REASONS[request.reasonCode] || request.reasonCode)}${Number(request.refundedAmount) > 0 ? ` · Đã hoàn ${formatCurrency(request.refundedAmount)}` : ""}</small><button type="button" data-return-track="${request.id}">Theo dõi tiến trình <i class="fa-solid fa-chevron-right"></i></button></article>`).join("")}</div>` : ""}`;
  } catch (error) {
    if (!panel.isConnected) return;
    content.innerHTML = `<p class="customer-return-error">${escapeHtml(error.message || "Chưa thể tải thông tin đổi trả.")}</p>`;
  }
}

async function openCreateModal(orderId, eligibility = {}, panel) {
  if (!eligibility.eligible) return;
  closeModal();
  const overlay = document.createElement("div");
  overlay.className = "customer-checkout-modal-backdrop customer-return-backdrop";
  overlay.dataset.returnRequestModal = "true";
  overlay.innerHTML = `<section class="customer-return-modal" role="dialog" aria-modal="true" aria-labelledby="customer-return-title"><header><div><span class="customer-return-modal-icon"><i class="fa-solid fa-arrow-rotate-left"></i></span><div><p>RETURN &amp; EXCHANGE</p><h3 id="customer-return-title">Tạo yêu cầu đổi trả</h3></div></div><button type="button" data-return-close aria-label="Đóng">×</button></header><p class="customer-return-deadline">Gửi trước ${escapeHtml(formatDate(eligibility.deadlineAt))} · Chọn sản phẩm và số lượng cần xử lý.</p><form data-return-create-form><label class="customer-return-field">Bạn muốn<select name="requestType"><option value="refund">Trả hàng và hoàn tiền</option><option value="exchange">Đổi sản phẩm</option></select></label><fieldset class="customer-return-lines"><legend>Sản phẩm trong đơn</legend>${(eligibility.items || []).map((item) => `<label class="customer-return-line ${Number(item.eligibleQuantity) ? "" : "is-disabled"}"><input type="checkbox" data-return-item="${item.orderDetailId}" ${Number(item.eligibleQuantity) ? "" : "disabled"}><img src="${escapeHtml(item.productImageUrl || globalThis.FASHION_IMAGE_PLACEHOLDER || "")}" alt="" loading="lazy"><span><strong>${escapeHtml(item.productName)}</strong><small>${escapeHtml([item.productSku ? `SKU ${item.productSku}` : "", item.size, item.color].filter(Boolean).join(" · ") || "Sản phẩm")}</small><small>Còn có thể gửi: ${Number(item.eligibleQuantity)} / ${Number(item.quantity)}</small></span><input class="customer-return-quantity" type="number" min="1" max="${Number(item.eligibleQuantity)}" value="1" data-return-quantity="${item.orderDetailId}" disabled aria-label="Số lượng"></label>`).join("")}</fieldset><div class="customer-return-exchange" data-return-exchange hidden><label class="customer-return-field">Tìm sản phẩm thay thế<div class="customer-return-search"><input type="search" maxlength="80" data-return-catalog-search placeholder="Tên sản phẩm"><button type="button" data-return-catalog-load>Tìm</button></div></label><select name="replacementOption" data-return-replacement disabled><option value="">Tìm và chọn sản phẩm, size, màu</option></select><p class="customer-return-muted" data-return-catalog-message>Chỉ hiển thị sản phẩm và biến thể đang còn hàng.</p></div><label class="customer-return-field">Lý do<select name="reasonCode" required><option value="">Chọn lý do</option>${Object.entries(REASONS).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label><label class="customer-return-field">Ghi chú thêm<textarea name="customerNote" maxlength="1000" rows="3" placeholder="Mô tả ngắn tình trạng sản phẩm hoặc mong muốn của bạn"></textarea></label><label class="customer-return-field">Ảnh / video minh chứng<input name="media" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple><small>Tối đa 5 ảnh (5 MB mỗi ảnh) và 1 video MP4/WebM (20 MB).</small></label><p class="customer-return-form-error" data-return-error></p><footer><button type="button" class="customer-return-secondary" data-return-close>Để sau</button><button type="submit" class="customer-return-submit"><i class="fa-solid fa-paper-plane"></i> Gửi yêu cầu</button></footer></form></section>`;
  document.body.appendChild(overlay);
  document.body.classList.add("modal-open", "customer-modal-open");
  document.body.style.overflow = "hidden";
  overlay.querySelectorAll("[data-return-close]").forEach((button) => button.addEventListener("click", closeModal));
  const form = overlay.querySelector("[data-return-create-form]");
  const typeSelect = form.elements.requestType;
  typeSelect.addEventListener("change", () => { overlay.querySelector("[data-return-exchange]").hidden = typeSelect.value !== "exchange"; });
  form.querySelectorAll("[data-return-item]").forEach((checkbox) => checkbox.addEventListener("change", () => {
    const quantity = form.querySelector(`[data-return-quantity="${checkbox.dataset.returnItem}"]`);
    quantity.disabled = !checkbox.checked;
    if (typeSelect.value === "exchange" && checkbox.checked) form.querySelectorAll("[data-return-item]").forEach((other) => { if (other !== checkbox) { other.checked = false; form.querySelector(`[data-return-quantity="${other.dataset.returnItem}"]`).disabled = true; } });
  }));
  overlay.querySelector("[data-return-catalog-load]").addEventListener("click", () => void searchCatalog(overlay));
  overlay.querySelector("[data-return-catalog-search]").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); void searchCatalog(overlay); } });
  form.addEventListener("submit", (event) => void submitReturnRequest(event, orderId, eligibility, panel));
}

async function searchCatalog(overlay) {
  const input = overlay.querySelector("[data-return-catalog-search]");
  const select = overlay.querySelector("[data-return-replacement]");
  const message = overlay.querySelector("[data-return-catalog-message]");
  const term = input.value.trim();
  if (term.length < 2) { message.textContent = "Nhập ít nhất 2 ký tự để tìm sản phẩm."; return; }
  message.textContent = "Đang tìm sản phẩm…";
  try {
    const response = await customerApi(`/returns/catalog?search=${encodeURIComponent(term)}`, { routeScoped: false });
    const items = response?.data?.items || [];
    select.innerHTML = `<option value="">${items.length ? "Chọn sản phẩm, size, màu" : "Không có sản phẩm phù hợp"}</option>${items.map((item, index) => `<option value="${index}" data-product-id="${item.productId}" data-variant-id="${item.variantId || ""}">${escapeHtml([item.productName, item.size, item.color].filter(Boolean).join(" · "))} · Còn ${Number(item.stock)}</option>`).join("")}`;
    select.disabled = !items.length;
    select._returnOptions = items;
    message.textContent = items.length ? `${items.length} lựa chọn đang còn hàng.` : "Thử từ khóa khác hoặc sản phẩm khác.";
  } catch (error) { message.textContent = error.message || "Không tìm được sản phẩm."; }
}

async function submitReturnRequest(event, orderId, eligibility, panel) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const type = form.elements.requestType.value;
  const selected = [...form.querySelectorAll("[data-return-item]:checked")];
  const errorNode = form.querySelector("[data-return-error]");
  errorNode.textContent = "";
  if (!selected.length) { errorNode.textContent = "Chọn ít nhất một sản phẩm."; return; }
  if (type === "exchange" && selected.length !== 1) { errorNode.textContent = "Mỗi yêu cầu đổi hàng áp dụng cho một sản phẩm."; return; }
  const items = selected.map((checkbox) => ({ orderDetailId: Number(checkbox.dataset.returnItem), quantity: Number(form.querySelector(`[data-return-quantity="${checkbox.dataset.returnItem}"]`).value) }));
  for (const item of items) {
    const original = eligibility.items.find((row) => Number(row.orderDetailId) === item.orderDetailId);
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > Number(original?.eligibleQuantity || 0)) { errorNode.textContent = "Kiểm tra lại số lượng sản phẩm."; return; }
  }
  if (type === "exchange") {
    const replacement = form.elements.replacementOption;
    if (!replacement.value) { errorNode.textContent = "Chọn sản phẩm thay thế, size và màu."; return; }
    const option = replacement.selectedOptions[0];
    items[0].replacementProductId = Number(option.dataset.productId);
    items[0].replacementVariantId = option.dataset.variantId ? Number(option.dataset.variantId) : null;
  }
  if (!form.elements.reasonCode.value) { errorNode.textContent = "Chọn lý do đổi trả."; return; }
  const body = new FormData(form);
  body.set("orderId", String(orderId)); body.set("requestType", type); body.set("items", JSON.stringify(items));
  body.set("requestKey", globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  button.disabled = true; button.setAttribute("aria-busy", "true");
  try {
    await customerApi("/returns", { method: "POST", body, routeScoped: false });
    closeModal(); notifySuccess("Đã gửi yêu cầu. Bạn có thể theo dõi tiến trình tại chi tiết đơn hàng.");
    await loadPanel({ id: orderId }, panel);
  } catch (error) { errorNode.textContent = error.message || "Không thể gửi yêu cầu đổi trả."; }
  finally { if (button.isConnected) { button.disabled = false; button.removeAttribute("aria-busy"); } }
}

async function openRequestDetail(requestId) {
  closeModal();
  const overlay = document.createElement("div"); overlay.className = "customer-checkout-modal-backdrop customer-return-backdrop";
  overlay.innerHTML = '<section class="customer-return-modal customer-return-detail" role="dialog" aria-modal="true" aria-labelledby="customer-return-detail-title"><header><div><span class="customer-return-modal-icon"><i class="fa-solid fa-clock-rotate-left"></i></span><div><p>RETURN TRACKING</p><h3 id="customer-return-detail-title">Tiến trình đổi trả</h3></div></div><button type="button" data-return-close aria-label="Đóng">×</button></header><div data-return-detail-content><span class="customer-return-muted">Đang tải tiến trình…</span></div><footer><button type="button" class="customer-return-secondary" data-return-close>Đóng</button></footer></section>';
  document.body.appendChild(overlay); document.body.classList.add("modal-open", "customer-modal-open"); document.body.style.overflow = "hidden";
  overlay.querySelectorAll("[data-return-close]").forEach((button) => button.addEventListener("click", closeModal));
  try {
    const response = await customerApi(`/returns/${encodeURIComponent(requestId)}`, { routeScoped: false });
    const request = response?.data?.request;
    if (!request || !overlay.isConnected) return;
    overlay.querySelector("[data-return-detail-content]").innerHTML = `<div class="customer-return-detail-code"><strong>${escapeHtml(request.requestCode)}</strong><span class="customer-return-status is-${escapeHtml(request.status)}">${escapeHtml(STATUS[request.status] || request.status)}</span></div><p class="customer-return-detail-subtitle">${request.requestType === "exchange" ? "Đổi sản phẩm" : "Trả hàng / hoàn tiền"} · ${escapeHtml(REASONS[request.reasonCode] || request.reasonCode)}</p>${request.refunds?.length ? `<div class="customer-return-refund-result"><strong>Kết quả hoàn tiền</strong>${request.refunds.map((refund) => `<span>${formatCurrency(refund.amount)} · ${refund.status === "completed" ? "Đã chuyển" : refund.status === "prepared" ? "Chưa chuyển" : "Đang xử lý"}${refund.transactionReference ? ` · Mã ${escapeHtml(refund.transactionReference)}` : ""}</span>`).join("")}</div>` : ""}<ol class="customer-return-timeline">${(request.events || []).map((item) => `<li><span></span><div><strong>${escapeHtml(returnEventLabel(item.type, item.to))}</strong><time>${escapeHtml(formatDate(item.createdAt))}</time>${item.note ? `<p>${escapeHtml(item.note)}</p>` : ""}</div></li>`).join("")}</ol>${request.media?.length ? `<div class="customer-return-media">${request.media.map((media) => media.mediaType === "video" ? `<a href="${escapeHtml(media.url)}" target="_blank" rel="noopener">Xem video minh chứng</a>` : `<a href="${escapeHtml(media.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(media.url)}" alt="Ảnh minh chứng" loading="lazy"></a>`).join("")}</div>` : ""}`;
  } catch (error) { if (overlay.isConnected) overlay.querySelector("[data-return-detail-content]").innerHTML = `<p class="customer-return-error">${escapeHtml(error.message || "Chưa thể tải tiến trình.")}</p>`; }
}

function returnEventLabel(type, status) { return ({ requested: "Đã gửi yêu cầu", approved: "Yêu cầu được duyệt", rejected: "Yêu cầu bị từ chối", pickup_assigned: "Đã phân công shipper nhận hàng", accepted: "Shipper đã nhận nhiệm vụ", picked_up: "Shipper đã nhận hàng", delivered: "Đã bàn giao hàng", awaiting_warehouse: "Hàng đang chuyển về cửa hàng", inspected: "Cửa hàng đã kiểm tra", refund_prepared: "Đang chuẩn bị chuyển khoản hoàn tiền", refund_completed: "Đã xác nhận chuyển khoản hoàn tiền", exchange_accepted: "Shipper nhận giao sản phẩm đổi", exchange_picked_up: "Shipper đã nhận sản phẩm đổi", exchange_delivered: "Đã giao sản phẩm đổi", failed: "Giao nhận chưa thành công", returning: "Đang mang hàng về cửa hàng", returned_to_store: "Đã bàn giao lại hàng cho cửa hàng", return_received: "Cửa hàng đã nhận lại sản phẩm đổi", resolved: "Yêu cầu đã hoàn tất" })[type] || STATUS[status] || status || type; }
function closeModal() { document.querySelectorAll(".customer-return-backdrop").forEach((node) => node.remove()); document.body.classList.remove("modal-open", "customer-modal-open"); document.body.style.overflow = ""; }
function formatCurrency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "short", year: "numeric" }).format(date); }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character])); }
