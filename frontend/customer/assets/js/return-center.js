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
  content.innerHTML = `${eligibility.eligible && available ? '<button type="button" class="customer-return-start" data-return-start><i class="fa-solid fa-arrow-rotate-left"></i> Tạo yêu cầu đổi trả</button>' : `<p class="customer-return-muted">${!eligibility.eligible ? "Đơn đã hết thời hạn đổi trả 7 ngày hoặc chưa đủ điều kiện." : "Các sản phẩm trong đơn đã được gửi yêu cầu đổi trả."}</p>`}${requests.length ? `<div class="customer-return-request-list">${requests.map((request) => `<article><div><strong>${escapeHtml(request.requestCode)}</strong><span class="customer-return-status is-${escapeHtml(request.status)}">${escapeHtml(STATUS[request.status] || request.status)}</span></div><small>${request.requestType === "exchange" ? "Đổi sản phẩm" : "Trả hàng / hoàn tiền"} · ${escapeHtml(REASONS[request.reasonCode] || request.reasonCode)}${Number(request.refundedAmount) > 0 ? ` · Đã hoàn ${formatCurrency(request.refundedAmount)}` : ""}${Number(request.exchangeDueAmount) > 0 ? ` · Cần trả thêm ${formatCurrency(request.exchangeDueAmount)}` : ""}${Number(request.exchangeSurplusAmount) > 0 ? ` · Dư ${formatCurrency(request.exchangeSurplusAmount)} (${escapeHtml(exchangeSurplusStatusLabel(request.exchangeSurplusStatus))})` : ""}</small><button type="button" data-return-track="${request.id}">Theo dõi tiến trình <i class="fa-solid fa-chevron-right"></i></button></article>`).join("")}</div>` : ""}`;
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
  attachExchangeSettlementControls(overlay, eligibility);
  typeSelect.addEventListener("change", () => {
    overlay.querySelector("[data-return-exchange]").hidden = typeSelect.value !== "exchange";
    updateExchangeSettlementPreview(overlay, eligibility);
  });
  form.querySelectorAll("[data-return-item]").forEach((checkbox) => checkbox.addEventListener("change", () => {
    const quantity = form.querySelector(`[data-return-quantity="${checkbox.dataset.returnItem}"]`);
    quantity.disabled = !checkbox.checked;
    if (typeSelect.value === "exchange" && checkbox.checked) form.querySelectorAll("[data-return-item]").forEach((other) => { if (other !== checkbox) { other.checked = false; form.querySelector(`[data-return-quantity="${other.dataset.returnItem}"]`).disabled = true; } });
    updateExchangeSettlementPreview(overlay, eligibility);
  }));
  form.querySelectorAll("[data-return-quantity]").forEach((input) => input.addEventListener("input", () => updateExchangeSettlementPreview(overlay, eligibility)));
  form.elements.replacementOption.addEventListener("change", () => updateExchangeSettlementPreview(overlay, eligibility));
  form.elements.exchangeSurplusMethod.addEventListener("change", () => syncExchangeSurplusDetails(overlay));
  overlay.querySelector("[data-return-catalog-load]").addEventListener("click", () => void searchCatalog(overlay));
  overlay.querySelector("[data-return-catalog-search]").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); void searchCatalog(overlay); } });
  form.addEventListener("submit", (event) => void submitReturnRequest(event, orderId, eligibility, panel));
}

function attachExchangeSettlementControls(overlay, eligibility) {
  const exchange = overlay.querySelector("[data-return-exchange]");
  exchange.insertAdjacentHTML("beforeend", `<section class="customer-return-settlement" data-exchange-settlement>
    <div class="customer-return-settlement-heading"><span><i class="fa-solid fa-scale-balanced"></i></span><div><strong>Đối chiếu giá trị đổi</strong><small>Hệ thống tự tính theo giá đơn hàng và sản phẩm thay thế.</small></div></div>
    <div class="customer-return-settlement-result" data-exchange-settlement-result><span>Chọn sản phẩm và mẫu muốn đổi để xem chênh lệch.</span></div>
    <div class="customer-return-settlement-choice" data-exchange-due-row hidden><label class="customer-return-field">Cách thanh toán thêm<select name="exchangePaymentMethod" disabled><option value="">Chọn phương thức</option><option value="bank_transfer">Chuyển khoản ngân hàng</option><option value="momo">MoMo</option></select></label><small>Đơn hàng đổi chỉ được giao sau khi cửa hàng xác nhận khoản chênh lệch.</small></div>
    <div class="customer-return-settlement-choice" data-exchange-surplus-row hidden><label class="customer-return-field">Nhận lại phần tiền thừa<select name="exchangeSurplusMethod" disabled><option value="">Chọn cách nhận</option><option value="bank_transfer">Chuyển khoản ngân hàng</option><option value="momo">MoMo</option>${isCreditCardPayment(eligibility.paymentMethod) ? '<option value="credit_card">Hoàn về thẻ tín dụng đã thanh toán</option>' : ""}<option value="store_credit">Số dư N&amp;L · dùng cho đơn sau</option></select></label>
      <div class="customer-return-payout-details" data-surplus-bank hidden><label class="customer-return-field">Tên chủ tài khoản<input type="text" maxlength="120" data-payout-account-name placeholder="Nguyễn Văn A" disabled></label><label class="customer-return-field">Ngân hàng<input type="text" maxlength="120" data-payout-bank-name placeholder="Tên ngân hàng" disabled></label><label class="customer-return-field">Số tài khoản<input type="text" inputmode="numeric" maxlength="40" data-payout-account-number placeholder="Số tài khoản nhận tiền" disabled></label></div>
      <div class="customer-return-payout-details" data-surplus-momo hidden><label class="customer-return-field">Số điện thoại MoMo<input type="tel" inputmode="tel" maxlength="20" data-payout-momo-phone placeholder="09xx xxx xxx" disabled></label></div>
      <p class="customer-return-payout-note" data-surplus-wallet hidden><i class="fa-solid fa-wallet"></i> Tiền thừa sẽ được cộng vào số dư N&amp;L sau khi giao hàng đổi thành công; số dư này dùng trực tiếp khi thanh toán đơn tiếp theo.</p>
      <p class="customer-return-payout-note" data-surplus-card hidden><i class="fa-solid fa-credit-card"></i> Cửa hàng sẽ hoàn khoản chênh lệch về phương thức thẻ đã dùng cho đơn gốc.</p>
    </div>
  </section>`);
  updateExchangeSettlementPreview(overlay, eligibility);
}

function updateExchangeSettlementPreview(overlay, eligibility) {
  const form = overlay.querySelector("[data-return-create-form]");
  const active = form?.elements.requestType.value === "exchange";
  const checked = form?.querySelector("[data-return-item]:checked");
  const replacement = form?.elements.replacementOption;
  const option = replacement?.selectedOptions?.[0];
  const result = overlay.querySelector("[data-exchange-settlement-result]");
  const dueRow = overlay.querySelector("[data-exchange-due-row]");
  const surplusRow = overlay.querySelector("[data-exchange-surplus-row]");
  const dueSelect = form?.elements.exchangePaymentMethod;
  const surplusSelect = form?.elements.exchangeSurplusMethod;
  if (!active || !checked || !option?.dataset.price) {
    result.innerHTML = '<span>Chọn sản phẩm và mẫu muốn đổi để xem chênh lệch.</span>';
    dueRow.hidden = true; surplusRow.hidden = true;
    dueSelect.disabled = true; dueSelect.required = false;
    surplusSelect.disabled = true; surplusSelect.required = false;
    syncExchangeSurplusDetails(overlay);
    return;
  }
  const original = eligibility.items.find((item) => Number(item.orderDetailId) === Number(checked.dataset.returnItem));
  const quantity = Math.max(1, Number(form.querySelector(`[data-return-quantity="${checked.dataset.returnItem}"]`).value) || 1);
  const subtotal = Number(eligibility.subtotal || 0);
  const factor = subtotal > 0 ? Math.max(0, (Number(eligibility.grandTotal || 0) - Number(eligibility.shippingFee || 0)) / subtotal) : 1;
  const originalAmount = Math.round(Number(original?.unitPrice || 0) * quantity * factor);
  const replacementAmount = Math.round(Number(option.dataset.price || 0) * quantity);
  const difference = replacementAmount - originalAmount;
  result.innerHTML = `<div><span>Giá trị sản phẩm cũ</span><strong>${formatCurrency(originalAmount)}</strong></div><i class="fa-solid fa-arrow-right-long" aria-hidden="true"></i><div><span>Giá trị sản phẩm đổi</span><strong>${formatCurrency(replacementAmount)}</strong></div><b class="${difference > 0 ? "is-due" : difference < 0 ? "is-surplus" : "is-even"}">${difference > 0 ? `Cần thanh toán thêm ${formatCurrency(difference)}` : difference < 0 ? `Bạn được nhận lại ${formatCurrency(Math.abs(difference))}` : "Hai sản phẩm có giá trị tương đương"}</b>`;
  dueRow.hidden = difference <= 0;
  surplusRow.hidden = difference >= 0;
  dueSelect.disabled = difference <= 0;
  dueSelect.required = difference > 0;
  surplusSelect.disabled = difference >= 0;
  surplusSelect.required = difference < 0;
  if (difference <= 0) dueSelect.value = "";
  if (difference >= 0) surplusSelect.value = "";
  syncExchangeSurplusDetails(overlay);
}

function syncExchangeSurplusDetails(overlay) {
  const method = overlay.querySelector("[name='exchangeSurplusMethod']")?.value || "";
  const panels = [
    ["[data-surplus-bank]", method === "bank_transfer", ["[data-payout-account-name]", "[data-payout-bank-name]", "[data-payout-account-number]"]],
    ["[data-surplus-momo]", method === "momo", ["[data-payout-momo-phone]"]],
    ["[data-surplus-wallet]", method === "store_credit", []],
    ["[data-surplus-card]", method === "credit_card", []]
  ];
  for (const [selector, visible, fields] of panels) {
    const panel = overlay.querySelector(selector);
    if (!panel) continue;
    panel.hidden = !visible;
    for (const fieldSelector of fields) {
      const field = panel.querySelector(fieldSelector);
      if (field) { field.disabled = !visible; field.required = visible; }
    }
  }
}

function bodyPayoutDetails(form, body) {
  if (form.elements.exchangeSurplusMethod?.disabled) return;
  const method = form.elements.exchangeSurplusMethod?.value;
  if (!method) return;
  const details = method === "bank_transfer"
    ? { accountName: form.querySelector("[data-payout-account-name]")?.value || "", bankName: form.querySelector("[data-payout-bank-name]")?.value || "", accountNumber: form.querySelector("[data-payout-account-number]")?.value || "" }
    : method === "momo" ? { momoPhone: form.querySelector("[data-payout-momo-phone]")?.value || "" } : {};
  body.set("exchangeSurplusDetails", JSON.stringify(details));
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
    select.innerHTML = `<option value="">${items.length ? "Chọn sản phẩm, size, màu" : "Không có sản phẩm phù hợp"}</option>${items.map((item, index) => `<option value="${index}" data-product-id="${item.productId}" data-variant-id="${item.variantId || ""}" data-price="${Number(item.price || 0)}">${escapeHtml([item.productName, item.size, item.color].filter(Boolean).join(" · "))} · ${formatCurrency(item.price)} · Còn ${Number(item.stock)}</option>`).join("")}`;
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
  bodyPayoutDetails(form, body);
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
    const settlementCard = request.requestType === "exchange" ? renderExchangeSettlementDetail(request) : "";
    const paymentGuide = request.requestType === "exchange" ? renderExchangePaymentGuide(request) : "";
    const deliveryCard = request.requestType === "exchange" ? renderExchangeDeliveryDetail(request) : "";
    overlay.querySelector("[data-return-detail-content]").innerHTML = `<div class="customer-return-detail-code"><strong>${escapeHtml(request.requestCode)}</strong><span class="customer-return-status is-${escapeHtml(request.status)}">${escapeHtml(STATUS[request.status] || request.status)}</span></div><p class="customer-return-detail-subtitle">${request.requestType === "exchange" ? "Đổi sản phẩm" : "Trả hàng / hoàn tiền"} · ${escapeHtml(REASONS[request.reasonCode] || request.reasonCode)}</p>${deliveryCard}${settlementCard}${paymentGuide}${request.refunds?.length ? `<div class="customer-return-refund-result"><strong>Kết quả hoàn tiền</strong>${request.refunds.map((refund) => `<span>${formatCurrency(refund.amount)} · ${refund.status === "completed" ? "Đã chuyển" : refund.status === "prepared" ? "Chưa chuyển" : "Đang xử lý"}${refund.transactionReference ? ` · Mã ${escapeHtml(refund.transactionReference)}` : ""}</span>`).join("")}</div>` : ""}<ol class="customer-return-timeline">${(request.events || []).map((item) => `<li><span></span><div><strong>${escapeHtml(returnEventLabel(item.type, item.to))}</strong><time>${escapeHtml(formatDate(item.createdAt))}</time>${item.note ? `<p>${escapeHtml(item.note)}</p>` : ""}</div></li>`).join("")}</ol>${request.media?.length ? `<div class="customer-return-media">${request.media.map((media) => media.mediaType === "video" ? `<a href="${escapeHtml(media.url)}" target="_blank" rel="noopener">Xem video minh chứng</a>` : `<a href="${escapeHtml(media.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(media.url)}" alt="Ảnh minh chứng" loading="lazy"></a>`).join("")}</div>` : ""}`;
    overlay.querySelectorAll("[data-return-copy]").forEach((button) => button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.returnCopy || "");
        const label = button.textContent;
        button.textContent = "Đã sao chép";
        window.setTimeout(() => { if (button.isConnected) button.textContent = label; }, 1400);
      } catch { notifyError("Không thể sao chép nội dung chuyển khoản."); }
    }));
  } catch (error) { if (overlay.isConnected) overlay.querySelector("[data-return-detail-content]").innerHTML = `<p class="customer-return-error">${escapeHtml(error.message || "Chưa thể tải tiến trình.")}</p>`; }
}

function renderExchangeSettlementDetail(request) {
  const due = Number(request.exchangeDueAmount || 0);
  const surplus = Number(request.exchangeSurplusAmount || 0);
  const rows = [];
  if (due > 0) rows.push(`<div><span>Thanh toán thêm</span><strong>${formatCurrency(due)}</strong><small>${request.exchangePaymentStatus === "paid" ? `Đã xác nhận${request.exchangePaymentReference ? ` · mã ${escapeHtml(request.exchangePaymentReference)}` : ""}` : "Đang chờ cửa hàng xác nhận; sản phẩm đổi sẽ được giao sau bước này."}</small></div>`);
  if (surplus > 0) rows.push(`<div><span>Tiền thừa</span><strong>${formatCurrency(surplus)}</strong><small>${escapeHtml(exchangeSurplusMethodLabel(request.exchangeSurplusMethod))} · ${escapeHtml(exchangeSurplusStatusLabel(request.exchangeSurplusStatus))}</small></div>`);
  if (!rows.length) rows.push(`<div><span>Chênh lệch</span><strong>Không phát sinh</strong><small>Hai sản phẩm có giá trị tương đương theo kết quả kiểm hàng.</small></div>`);
  return `<section class="customer-return-settlement-detail"><div class="customer-return-settlement-heading"><span><i class="fa-solid fa-scale-balanced"></i></span><div><strong>Đối chiếu đổi hàng</strong><small>Khoản chênh lệch được chốt sau khi cửa hàng kiểm tra sản phẩm.</small></div></div>${rows.join("")}</section>`;
}
function renderExchangeDeliveryDetail(request) {
  const item = (request.items || []).find((entry) => entry.replacementName);
  if (!item) return "";
  const task = (request.tasks || []).find((entry) => entry.taskType === "exchange_delivery");
  const status = task?.status === "unassigned" ? "Đã tạo chặng giao · chờ shop phân công shipper"
    : task?.status === "assigned" ? "Đã phân công shipper"
      : task?.status === "accepted" ? "Shipper đã nhận giao hàng"
        : task?.status === "picked_up" ? "Sản phẩm đổi đang trên đường giao"
          : task?.status === "delivered" ? "Đã giao sản phẩm đổi"
            : task?.status === "failed" || task?.status === "returning" || task?.status === "returned_to_store" ? "Đang xử lý lại chặng giao"
              : Number(request.exchangeDueAmount || 0) > 0 && request.exchangePaymentStatus !== "paid" ? "Chờ xác nhận khoản chênh lệch trước khi giao"
                : Number(item.quantityReceived || 0) <= 0 ? "Chờ cửa hàng cập nhật số lượng đã nhận"
                  : "Đang chuẩn bị chặng giao sản phẩm đổi";
  const variant = [item.replacementSize, item.replacementColor].filter(Boolean).join(" · ");
  return `<section class="customer-return-settlement-detail customer-return-exchange-delivery"><div class="customer-return-settlement-heading"><span><i class="fa-solid fa-truck-fast"></i></span><div><strong>Sản phẩm đổi của bạn</strong><small>${escapeHtml(status)}</small></div></div><div><span>Sản phẩm thay thế</span><strong>${escapeHtml(item.replacementName)}</strong><small>${escapeHtml(variant || "Sản phẩm đã chọn")} · Số lượng giao ${Number(item.quantityReceived || 0)}</small></div>${request.exchangeOrder?.id ? `<div><span>Đơn đổi đã tạo</span><strong>${escapeHtml(request.exchangeOrder.orderCode || request.exchangeOrder.id)}</strong><a href="#orders/${encodeURIComponent(request.exchangeOrder.id)}">Mở đơn đổi <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a></div>` : ""}</section>`;
}
function renderExchangePaymentGuide(request) {
  if (Number(request.exchangeDueAmount || 0) <= 0 || request.exchangePaymentStatus !== "pending" || request.status !== "inspected") return "";
  const method = request.exchangePaymentMethod;
  const qr = method === "momo"
    ? "./assets/images/payments/momo-personal-qr-crop.75ab63ae843c37c2.png"
    : method === "bank_transfer" ? "./assets/images/payments/bank-personal-qr.652d95dcd1730fad.png" : "";
  if (!qr) return "";
  const transferContent = `NL ${String(request.requestCode || "").replace(/[^a-zA-Z0-9]/g, "").slice(-18).toUpperCase()}`;
  return `<section class="customer-return-exchange-payment"><img src="${qr}" alt="QR ${method === "momo" ? "MoMo" : "chuyển khoản ngân hàng"}" loading="lazy"><div><span class="customer-return-payment-kicker">THANH TOÁN PHẦN CHÊNH LỆCH</span><strong>${formatCurrency(request.exchangeDueAmount)}</strong><p>Quét QR, nhập đúng số tiền và nội dung chuyển khoản bên dưới. Cửa hàng sẽ xác nhận sau khi đối soát.</p><div class="customer-return-payment-reference"><span>${escapeHtml(transferContent)}</span><button type="button" data-return-copy="${escapeHtml(transferContent)}" aria-label="Sao chép nội dung chuyển khoản"><i class="fa-regular fa-copy"></i> Sao chép</button></div><small>Phương thức: ${escapeHtml(exchangeSurplusMethodLabel(method))}</small></div></section>`;
}
function exchangeSurplusMethodLabel(value) { return ({ bank_transfer: "Chuyển khoản ngân hàng", momo: "MoMo", credit_card: "Hoàn về thẻ tín dụng", store_credit: "Số dư N&L" })[value] || "Phương thức nhận tiền"; }
function exchangeSurplusStatusLabel(value) { return ({ not_required: "không phát sinh", pending: "đang chờ xử lý", credited: "đã cộng vào số dư N&L", paid: "đã hoàn" })[value] || "đang cập nhật"; }
function isCreditCardPayment(value) { return String(value || "").toLowerCase().includes("credit_card"); }
function returnEventLabel(type, status) { return ({ requested: "Đã gửi yêu cầu", approved: "Yêu cầu được duyệt", rejected: "Yêu cầu bị từ chối", pickup_assigned: "Đã phân công shipper nhận hàng", accepted: "Shipper đã nhận nhiệm vụ", picked_up: "Shipper đã nhận hàng", delivered: "Đã bàn giao hàng", awaiting_warehouse: "Hàng đang chuyển về cửa hàng", inspected: "Cửa hàng đã kiểm tra", exchange_inspection_corrected: "Đã cập nhật lại số lượng hàng nhận", exchange_delivery_ready: "Sản phẩm đổi đã được tạo, chờ phân công giao hàng", refund_prepared: "Đang chuẩn bị chuyển khoản hoàn tiền", refund_completed: "Đã xác nhận chuyển khoản hoàn tiền", exchange_accepted: "Shipper nhận giao sản phẩm đổi", exchange_picked_up: "Shipper đã nhận sản phẩm đổi", exchange_delivered: "Đã giao sản phẩm đổi", exchange_payment_confirmed: "Cửa hàng xác nhận đã nhận khoản thanh toán thêm", exchange_surplus_pending: "Tiền thừa đang chờ hoàn", exchange_surplus_refunded: "Đã hoàn tiền thừa", exchange_surplus_credited: "Đã cộng tiền vào số dư N&L", failed: "Giao nhận chưa thành công", returning: "Đang mang hàng về cửa hàng", returned_to_store: "Đã bàn giao lại hàng cho cửa hàng", return_received: "Cửa hàng đã nhận lại sản phẩm đổi", resolved: "Yêu cầu đã hoàn tất" })[type] || STATUS[status] || status || type; }
function closeModal() { document.querySelectorAll(".customer-return-backdrop").forEach((node) => node.remove()); document.body.classList.remove("modal-open", "customer-modal-open"); document.body.style.overflow = ""; }
function formatCurrency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "short", year: "numeric" }).format(date); }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character])); }
