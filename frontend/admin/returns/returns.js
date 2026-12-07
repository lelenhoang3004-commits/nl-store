import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";
import { rankShippersByArea } from "../shipping/shipping-area-match.js";

const state = { root: null, rows: [], stats: {}, shippers: [], pagination: null, detail: null, rejectingRequestId: null, query: { page: 1, limit: 20, status: "all", requestType: "all", search: "" }, loading: false };
const STATUS = Object.freeze({ requested: "Chờ tiếp nhận", approved: "Đã duyệt", rejected: "Từ chối", pickup_assigned: "Đã phân công nhận hàng", pickup_accepted: "Shipper đã nhận nhiệm vụ", pickup_in_progress: "Đang nhận hàng", pickup_failed: "Nhận hàng chưa thành công", awaiting_warehouse: "Đang chuyển về cửa hàng", inspected: "Đã kiểm tra", refund_prepared: "Chờ hoàn tiền", exchange_delivery_assigned: "Đã phân công giao hàng đổi", exchange_delivery_in_progress: "Đang giao hàng đổi", exchange_delivery_failed: "Giao hàng đổi chưa thành công", resolved: "Đã xử lý xong", cancelled: "Đã hủy yêu cầu" });
const REASONS = Object.freeze({ wrong_item: "Nhận sai sản phẩm", damaged: "Sản phẩm hư hỏng", not_as_described: "Không đúng mô tả", size: "Không vừa kích cỡ", quality: "Vấn đề chất lượng", other: "Lý do khác" });

export async function createReturnsPage() { return loadTemplate(new URL("./index.html?v=20261207-exchange-queue-v2", import.meta.url)); }

export function initReturnsPage(root) {
  state.root = root;
  state.shippers = [];
  state.query = { page: 1, limit: 20, status: "all", requestType: "all", search: "" };
  bindEvents(root);
  void loadDashboard(root);
  void loadList(root);
  return () => closeDetail(root);
}

function bindEvents(root) {
  root.querySelector("[data-returns-refresh]")?.addEventListener("click", () => { void loadDashboard(root); void loadList(root); });
  root.querySelector("[data-returns-filters]")?.addEventListener("submit", (event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    state.query = { ...state.query, page: 1, search: String(data.get("search") || "").trim(), status: String(data.get("status") || "all"), requestType: String(data.get("requestType") || "all") };
    void loadList(root);
  });
  root.addEventListener("click", (event) => void handleClick(event, root));
  root.addEventListener("submit", (event) => {
    if (event.target.matches("[data-return-reject-form]")) { event.preventDefault(); void rejectRequestFromForm(event, root); }
    else if (event.target.matches("[data-return-action-form]")) { event.preventDefault(); void handleActionForm(event, root); }
  });
}

async function loadDashboard(root) {
  try {
    const response = await apiClient.get("/returns/admin/dashboard", silent());
    if (!root.isConnected) return;
    state.stats = response.data?.stats || {};
    const entries = { requested: state.stats.requested || 0, inProgress: state.stats.inProgress || 0, completedRefundAmount: formatCurrency(state.stats.completedRefundAmount || 0), resolved: state.stats.resolved || 0 };
    for (const [key, value] of Object.entries(entries)) root.querySelector(`[data-return-stat="${key}"]`).textContent = String(value);
  } catch (error) { if (root.isConnected) { for (const node of root.querySelectorAll("[data-return-stat]")) node.textContent = "—"; notifyError(error.message || "Không thể tải thống kê đổi trả."); } }
}

async function loadList(root) {
  if (state.loading) return;
  state.loading = true;
  const rows = root.querySelector("[data-return-rows]");
  if (!state.rows.length) rows.innerHTML = '<tr><td colspan="7" class="returns-empty">Đang tải yêu cầu…</td></tr>';
  try {
    const response = await apiClient.get("/returns/admin", { ...silent(), params: state.query });
    if (!root.isConnected) return;
    state.rows = response.data?.items || [];
    state.pagination = response.data?.pagination || response.meta?.pagination || null;
    renderRows(root); renderPagination(root);
  } catch (error) {
    if (!root.isConnected) return;
    rows.innerHTML = `<tr><td colspan="7" class="returns-empty is-error">${escape(error.message || "Không thể tải danh sách yêu cầu.")} <button type="button" class="returns-row-button" data-returns-retry>Thử lại</button></td></tr>`;
  } finally { state.loading = false; }
}

function renderRows(root) {
  const target = root.querySelector("[data-return-rows]");
  if (!state.rows.length) { target.innerHTML = '<tr><td colspan="7" class="returns-empty">Chưa có yêu cầu nào phù hợp với bộ lọc.</td></tr>'; return; }
  target.innerHTML = state.rows.map((row) => `<tr><td><button type="button" class="returns-link" data-return-open="${row.id}">${escape(row.requestCode)}</button><small>Đơn ${escape(row.orderCode)}</small></td><td><strong>${escape(row.customerName || "Khách hàng")}</strong><small>${escape(row.customerPhone || "")}</small></td><td><span class="returns-kind ${row.requestType === "exchange" ? "is-exchange" : ""}">${row.requestType === "exchange" ? "Đổi sản phẩm" : "Trả hàng / hoàn tiền"}</span></td><td>${Number(row.itemCount || 0)} dòng</td><td><span class="returns-status is-${escape(row.status)}">${escape(STATUS[row.status] || row.status)}</span>${Number(row.refundedAmount) ? `<small>${formatCurrency(row.refundedAmount)} đã hoàn</small>` : ""}</td><td>${formatDate(row.requestedAt)}</td><td><button type="button" class="returns-row-button" data-return-open="${row.id}">Xem &amp; xử lý</button></td></tr>`).join("");
}

function renderPagination(root) {
  const host = root.querySelector("[data-return-pagination]"); const page = state.pagination;
  if (!page) { host.innerHTML = ""; return; }
  const pages = Number(page.pages || page.totalPages || 0); const current = Number(page.page || 1); const total = Number(page.total || page.totalItems || 0);
  host.innerHTML = `<span>${number(total)} yêu cầu</span>${pages > 1 ? `<div><button type="button" data-return-page="${current - 1}" ${current <= 1 ? "disabled" : ""}>Trước</button><strong>${current} / ${pages}</strong><button type="button" data-return-page="${current + 1}" ${current >= pages ? "disabled" : ""}>Sau</button></div>` : ""}`;
}

async function loadShippers(shippingAddress) {
  const address = addressObject(shippingAddress);
  const params = { limit: 250 };
  const wardCode = String(address.wardCode || address.ward_code || "").trim();
  const provinceCode = String(address.provinceCode || address.province_code || "").trim();
  if (/^\d{1,16}$/.test(wardCode)) params.wardCode = wardCode;
  if (/^\d{1,16}$/.test(provinceCode)) params.provinceCode = provinceCode;
  try {
    const response = await apiClient.get("/returns/admin/shippers", { ...silent(), params });
    return response.data?.items || [];
  } catch { return []; }
}

async function handleClick(event, root) {
  if (event.target.closest("[data-returns-retry]")) { void loadList(root); return; }
  const pageButton = event.target.closest("[data-return-page]");
  if (pageButton && !pageButton.disabled) { state.query.page = Number(pageButton.dataset.returnPage); void loadList(root); return; }
  const closeButton = event.target.closest(".returns-modal-close");
  const backdrop = event.target.closest(".returns-modal-backdrop");
  if (closeButton || event.target === backdrop) { closeDetail(root); return; }
  if (event.target.closest("[data-return-reject-cancel]")) {
    state.rejectingRequestId = null;
    if (state.detail) renderDetail(root.querySelector("[data-return-modal-host]"), state.detail);
    return;
  }
  const open = event.target.closest("[data-return-open]");
  if (open) { await openDetail(root, open.dataset.returnOpen); return; }
  const decision = event.target.closest("[data-return-decision]");
  if (decision) {
    if (decision.dataset.returnDecision === "reject") {
      state.rejectingRequestId = String(decision.dataset.requestId);
      renderDetail(root.querySelector("[data-return-modal-host]"), state.detail);
    } else {
      await decideRequest(root, decision.dataset.requestId, decision.dataset.returnDecision, "", decision);
    }
    return;
  }
  const receive = event.target.closest("[data-exchange-receive]");
  if (receive) { await receiveExchangeReturn(root, receive.dataset.exchangeReceive); return; }
}

async function openDetail(root, requestId) {
  const host = root.querySelector("[data-return-modal-host]");
  host.innerHTML = `<div class="returns-modal-backdrop"><section class="returns-modal" role="dialog" aria-modal="true" aria-labelledby="returns-modal-title"><header class="returns-modal-loading-header"><div><span class="returns-overline">N&amp;L · HỒ SƠ ĐỔI TRẢ</span><h2 id="returns-modal-title">Đang mở yêu cầu…</h2></div><button class="returns-modal-close" type="button" aria-label="Đóng">×</button></header><div class="returns-modal-content"><div class="returns-loading-card"><span class="returns-loading-mark"><i class="fa-solid fa-arrows-rotate"></i></span><strong>Đang tải hồ sơ</strong><small>Thông tin đơn hàng và tiến trình xử lý sẽ xuất hiện tại đây.</small></div></div></section></div>`;
  try {
    const response = await apiClient.get(`/returns/admin/${encodeURIComponent(requestId)}`, silent());
    const request = response.data?.request || null;
    state.detail = request;
    state.shippers = request ? await loadShippers(request.shippingAddress) : [];
    if (!host.isConnected || state.detail !== request) return;
    if (request) renderDetail(host, request);
    else host.querySelector(".returns-modal-content").innerHTML = `<div class="returns-loading-card is-error"><strong>Không tìm thấy yêu cầu</strong><small>Danh sách có thể đã thay đổi. Hãy làm mới rồi thử lại.</small></div>`;
  } catch (error) { host.querySelector(".returns-modal-content").innerHTML = `<div class="returns-loading-card is-error"><strong>Không thể tải hồ sơ</strong><small>${escape(error.message || "Đã xảy ra lỗi khi tải yêu cầu.")}</small></div>`; }
}

function renderDetail(host, request) {
  const address = addressText(request.shippingAddress);
  const rankedShippers = rankShippersByArea(state.shippers, request.shippingAddress)
    .sort((a, b) => b.score - a.score || Number(a.shipper.activeShipments || 0) - Number(b.shipper.activeShipments || 0) || a.index - b.index);
  const recommended = rankedShippers.find((item) => item.score > 0);
  const recommendedId = recommended?.shipper.id;
  const shipperOptions = rankedShippers.map(({ shipper, score }) => `<option value="${shipper.id}" ${Number(shipper.id) === Number(recommendedId) ? "selected" : ""}>${escape(shipper.fullName || shipper.name)}${shipper.phone ? ` · ${escape(shipper.phone)}` : ""}${score ? " · Khớp khu vực" : ""}${shipper.activeShipments ? ` · ${number(shipper.activeShipments)} đơn đang xử lý` : ""}</option>`).join("");
  const shipperSuggestion = recommended
    ? `<div class="returns-shipper-suggestion"><span><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i></span><div><small>GỢI Ý THEO KHU VỰC</small><strong>${escape(recommended.shipper.fullName || recommended.shipper.name)}</strong><p>${escape(recommended.matchedArea)} khớp với ${escape(recommended.matchedLocation)}${recommended.shipper.activeShipments ? ` · ${number(recommended.shipper.activeShipments)} đơn đang xử lý` : ""}</p></div><b><i class="fa-solid fa-check" aria-hidden="true"></i> Phù hợp</b></div>`
    : `<div class="returns-shipper-suggestion is-unmatched"><span><i class="fa-solid fa-map-location-dot" aria-hidden="true"></i></span><div><small>GỢI Ý ĐIỀU PHỐI</small><strong>Chưa có shipper khớp khu vực</strong><p>${state.shippers.length ? "Bạn vẫn có thể chọn shipper và điều phối thủ công." : "Chưa có shipper đang hoạt động để phân công."}</p></div></div>`;
  const isExchange = request.requestType === "exchange";
  const canCorrectExchangeInspection = isExchange && request.status === "inspected"
    && !request.tasks?.some((task) => task.taskType === "exchange_delivery")
    && request.items?.length === 1 && Number(request.items[0].quantityReceived || 0) === 0;
  const itemRows = (request.items || []).map((item) => {
    const variant = [item.size, item.color].filter(Boolean).join(" · ");
    const image = item.imageUrl ? `<img src="${escape(item.imageUrl)}" alt="${escape(item.productName)}" loading="lazy">` : `<span class="returns-product-placeholder"><i class="fa-solid fa-shirt"></i></span>`;
    const replacement = request.requestType === "exchange" ? `<div class="returns-item-replacement"><small>Sản phẩm khách muốn đổi</small><strong>${escape(item.replacementName || "Chưa chọn sản phẩm thay thế")}</strong><span>${escape([item.replacementSize, item.replacementColor].filter(Boolean).join(" · ") || "—")}</span></div>` : "";
    const showReceived = ["awaiting_warehouse", "inspected"].includes(request.status) || Number(item.quantityReceived) > 0;
    return `<article class="returns-item-row"><div class="returns-item-product">${image}<div><strong>${escape(item.productName || "Sản phẩm")}</strong><span>${escape([item.productSku, variant].filter(Boolean).join(" · ") || "Chưa có thông tin biến thể")}</span></div></div><div class="returns-item-quantity"><small>Số lượng yêu cầu</small><strong>${number(item.quantityRequested)}</strong></div><div class="returns-item-quantity"><small>Được duyệt</small><strong>${number(item.quantityApproved)}</strong></div>${showReceived ? `<div class="returns-item-quantity"><small>Đã nhận · nhập kho</small><strong>${number(item.quantityReceived)} · ${number(item.quantityRestockable)}</strong></div>` : ""}${replacement}</article>`;
  }).join("") || `<div class="returns-no-items">Không có dòng sản phẩm trong yêu cầu này.</div>`;
  const evidence = request.media?.length ? `<div class="returns-evidence">${request.media.map((item) => item.mediaType === "video" ? `<a class="returns-evidence-video" href="${escape(item.url)}" target="_blank" rel="noopener"><i class="fa-solid fa-circle-play"></i><span>Xem video minh chứng</span></a>` : `<a href="${escape(item.url)}" target="_blank" rel="noopener"><img src="${escape(item.url)}" alt="Ảnh khách gửi" loading="lazy"></a>`).join("")}</div>` : `<div class="returns-no-evidence"><i class="fa-regular fa-image"></i><span>Khách chưa đính kèm hình ảnh hoặc video.</span></div>`;
  const requestTypeLabel = isExchange ? "Đổi sản phẩm" : "Trả hàng · hoàn tiền";
  const initials = String(request.customerName || "KH").trim().split(/\s+/).slice(-2).map((part) => part[0] || "").join("").toUpperCase();
  const isRejecting = state.rejectingRequestId === String(request.id);
  const rejectForm = isRejecting ? `<form class="returns-reject-form" data-return-reject-form data-request-id="${request.id}"><label for="return-reject-note">Lý do từ chối <span>Bắt buộc · ít nhất 5 ký tự</span></label><textarea id="return-reject-note" name="note" minlength="5" maxlength="1000" required placeholder="Nêu rõ lý do để khách hàng hiểu quyết định…"></textarea><div><button class="returns-secondary" type="button" data-return-reject-cancel>Quay lại</button><button class="returns-danger" type="submit"><i class="fa-solid fa-xmark"></i> Xác nhận từ chối</button></div></form>` : "";
  const decision = request.status === "requested" ? `<section class="returns-decision-panel"><div><span class="returns-decision-icon"><i class="fa-solid fa-list-check"></i></span><div><strong>Yêu cầu đang chờ bạn xem xét</strong><small>Duyệt để bắt đầu quy trình nhận hàng; thao tác này chưa hoàn tiền và chưa cộng lại tồn kho.</small></div></div>${isRejecting ? rejectForm : `<div class="returns-action-row"><button class="returns-primary" type="button" data-return-decision="approve" data-request-id="${request.id}"><i class="fa-solid fa-check"></i> Duyệt yêu cầu</button><button class="returns-danger" type="button" data-return-decision="reject" data-request-id="${request.id}"><i class="fa-solid fa-xmark"></i> Từ chối</button></div>`}</section>` : "";
  const pickup = ["approved", "pickup_failed"].includes(request.status) ? actionForm("pickup", "Phân công shipper nhận hàng", shipperOptions, shipperSuggestion, !state.shippers.length) : "";
  const inspection = request.status === "awaiting_warehouse" || canCorrectExchangeInspection
    ? `<form class="returns-form" data-return-action-form="inspection"><strong>${canCorrectExchangeInspection ? "Cập nhật số lượng hàng đổi đã nhận" : "Nhận và kiểm tra hàng trả"}</strong>${canCorrectExchangeInspection ? `<small>Yêu cầu cũ ghi nhận 0 sản phẩm nhận được. Nhập đúng số lượng shop đã nhận để hệ thống tính lại chênh lệch và tạo chặng giao hàng đổi.</small>` : ""}${request.items.map((item) => { const defaultReceived = Number(item.quantityReceived) > 0 ? item.quantityReceived : item.quantityApproved; return `<label>${escape(item.productName)} · ${item.quantityApproved} được duyệt<input class="returns-inspection-input" type="number" min="0" max="${item.quantityApproved}" value="${defaultReceived}" data-inspection-received="${item.id}" aria-label="Số lượng đã nhận"><input class="returns-inspection-input" type="number" min="0" max="${item.quantityApproved}" value="${item.quantityRestockable}" data-inspection-restockable="${item.id}" aria-label="Số lượng nhập kho"></label>`; }).join("")}<label>Ghi chú kiểm hàng<input name="note" maxlength="1000" placeholder="Tình trạng sản phẩm"></label><button class="returns-primary" type="submit">${canCorrectExchangeInspection ? "Cập nhật kiểm hàng" : "Xác nhận nhận &amp; kiểm tra"}</button><small>Chỉ số lượng đủ điều kiện bán lại mới được cộng tồn kho.</small></form>` : "";
  const refundAction = request.status === "inspected" && request.requestType === "refund" ? `<form class="returns-form" data-return-action-form="prepare-refund"><strong>Chuẩn bị khoản hoàn</strong><label>Số tiền hoàn (₫)<input name="amount" type="number" min="1" step="1" required placeholder="Nhập số tiền đã duyệt"></label><label>Hình thức<select name="method"><option value="bank_transfer">Chuyển khoản ngân hàng</option></select></label><label>Ghi chú<input name="note" maxlength="500" placeholder="Tùy chọn"></label><button class="returns-primary" type="submit">Tạo phiếu hoàn tiền</button><small>Trạng thái mới chỉ là chuẩn bị. Hệ thống chỉ báo đã hoàn khi nhập mã giao dịch và tải chứng từ sau khi chuyển thật.</small></form>` : "";
  const exchangeSettlement = isExchange ? renderExchangeSettlement(request) : "";
  const exchangePaymentAction = isExchange && ["inspected", "exchange_delivery_failed"].includes(request.status)
    && Number(request.exchangeDueAmount || 0) > 0 && request.exchangePaymentStatus === "pending"
    ? `<form class="returns-form" data-return-action-form="exchange-payment"><strong>Xác nhận đã nhận khoản thanh toán thêm</strong><div class="returns-payment-line"><span>Khách cần thanh toán</span><strong>${formatCurrency(request.exchangeDueAmount)}</strong></div><div class="returns-payment-line"><span>Phương thức khách chọn</span><strong>${escape(refundMethod(request.exchangePaymentMethod))}</strong></div><label>Mã giao dịch / mã xác nhận<input name="reference" minlength="4" maxlength="120" required placeholder="Nhập mã giao dịch đã đối soát"></label><button class="returns-primary" type="submit">Xác nhận khoản tiền đã nhận</button><small>Sau khi xác nhận, bạn có thể phân công shipper giao sản phẩm đổi.</small></form>` : "";
  const receivedForExchange = Number(request.items?.[0]?.quantityReceived || 0) > 0;
  const exchangeAction = ["inspected", "exchange_delivery_failed"].includes(request.status) && request.requestType === "exchange" && receivedForExchange
    ? Number(request.exchangeDueAmount || 0) > 0 && request.exchangePaymentStatus !== "paid"
      ? `<div class="returns-decision-panel"><strong>Chưa thể phân công giao hàng</strong><small>Hãy xác nhận khoản chênh lệch ${formatCurrency(request.exchangeDueAmount)} đã được thanh toán trước.</small></div>`
      : actionForm("exchange-delivery", "Phân công shipper giao sản phẩm đổi", shipperOptions, shipperSuggestion, !state.shippers.length)
    : "";
  const refundRecords = (request.refunds || []).map((refund) => `<div class="returns-refund-record"><strong>${formatCurrency(refund.amount)} · ${escape(refundMethod(refund.method))} · ${escape(refund.status)}</strong>${refund.transactionReference ? `<small>Mã giao dịch: ${escape(refund.transactionReference)}</small>` : ""}${refund.proofUrl ? `<a href="${escape(refund.proofUrl)}" target="_blank" rel="noopener">Xem chứng từ chuyển tiền</a>` : ""}${refund.status === "prepared" ? `<form class="returns-form" data-return-action-form="complete-refund" data-refund-id="${refund.id}"><label>Mã giao dịch chuyển tiền<input name="transactionReference" minlength="4" maxlength="120" required></label><label>Ảnh chứng từ<input name="proof" type="file" accept="image/jpeg,image/png,image/webp" required></label><label>Ghi chú<input name="note" maxlength="500"></label><button class="returns-primary" type="submit">Xác nhận đã chuyển tiền</button></form>` : ""}</div>`).join("");
  const returnedExchangeTask = request.tasks?.find((task) => task.taskType === "exchange_delivery" && task.status === "returned_to_store");
  const receiveExchange = returnedExchangeTask ? `<div class="returns-action-row"><button class="returns-secondary" type="button" data-exchange-receive="${returnedExchangeTask.id}">Xác nhận nhận lại hàng đổi &amp; cộng kho</button></div>` : "";
  const tasks = request.tasks?.length ? `<section class="returns-detail-card"><h3><i class="fa-solid fa-truck-fast"></i> Điều phối vận chuyển</h3><div class="returns-task-list">${request.tasks.map((task) => `<article><span class="returns-task-icon"><i class="fa-solid fa-${task.taskType === "pickup" ? "box-open" : "truck-fast"}"></i></span><div><strong>${task.taskType === "pickup" ? "Nhận hàng hoàn" : "Giao sản phẩm đổi"}</strong><small>${escape(task.shipperName || "Chưa phân công")} · ${escape(task.status)}${task.failureReason ? ` · ${escape(task.failureReason)}` : ""}</small>${task.proofImageUrl ? `<a href="${escape(task.proofImageUrl)}" target="_blank" rel="noopener">Xem ảnh bàn giao</a>` : ""}</div></article>`).join("")}</div></section>` : "";
  const timeline = `<section class="returns-detail-card returns-history-card"><div class="returns-section-heading"><div><span class="returns-section-kicker">NHẬT KÝ</span><h3>Lịch sử xử lý</h3></div><span class="returns-history-count">${number(request.events?.length || 0)} cập nhật</span></div><ol class="returns-events">${(request.events || []).map((event) => `<li><span class="returns-event-dot"></span><div><strong>${escape(eventLabel(event.type, event.to))}${event.actorName ? ` <small>· ${escape(event.actorName)}</small>` : ""}</strong>${event.note ? `<p>${escape(event.note)}</p>` : ""}</div><time>${formatDate(event.createdAt)}</time></li>`).join("") || "<li class=\"returns-event-empty\">Chưa có cập nhật xử lý.</li>"}</ol></section>`;
  const refundHistory = request.refunds?.length ? `<section class="returns-detail-card"><h3><i class="fa-solid fa-wallet"></i> Lịch sử hoàn tiền</h3><div class="returns-refund-list">${refundRecords}</div></section>` : "";
  const modal = host.querySelector(".returns-modal");
  modal.innerHTML = `<header class="returns-modal-header"><div class="returns-modal-title-group"><span class="returns-overline"><i class="fa-solid fa-arrow-rotate-left"></i> YÊU CẦU ${escape(request.requestCode)}</span><h2 id="returns-modal-title">Đổi trả từ đơn <span>${escape(request.orderCode)}</span></h2><div class="returns-header-tags"><span class="returns-status is-${escape(request.status)}">${escape(STATUS[request.status] || request.status)}</span><span class="returns-kind ${isExchange ? "is-exchange" : ""}">${requestTypeLabel}</span><span class="returns-reason-tag">${escape(REASONS[request.reasonCode] || request.reasonCode)}</span></div></div><button class="returns-modal-close" type="button" aria-label="Đóng">×</button></header><div class="returns-modal-content"><div class="returns-detail-layout"><section class="returns-customer-banner"><span class="returns-customer-avatar">${escape(initials || "KH")}</span><div class="returns-customer-main"><span class="returns-section-kicker">KHÁCH HÀNG</span><strong>${escape(request.customerName || "Khách hàng")}</strong><div><a href="tel:${escape(request.customerPhone || "")}"><i class="fa-solid fa-phone"></i> ${escape(request.customerPhone || "Chưa có số điện thoại")}</a><a href="mailto:${escape(request.customerEmail || "")}"><i class="fa-regular fa-envelope"></i> ${escape(request.customerEmail || "Chưa có email")}</a></div><small><i class="fa-solid fa-location-dot"></i> ${escape(address)}</small></div><div class="returns-order-summary"><span>Giá trị đơn hàng</span><strong>${formatCurrency(request.grandTotal)}</strong><small>Đã thanh toán ${formatCurrency(request.paidAmount)}</small></div></section><div class="returns-detail-grid"><article class="returns-detail-card returns-note-card"><div class="returns-section-heading"><div><span class="returns-section-kicker">LỜI NHẮN</span><h3>Nội dung yêu cầu</h3></div><span class="returns-note-icon"><i class="fa-regular fa-message"></i></span></div><p>${escape(request.customerNote || "Khách không để lại ghi chú.")}</p><div class="returns-when"><i class="fa-regular fa-clock"></i> Gửi lúc ${formatDate(request.requestedAt)}</div></article><article class="returns-detail-card returns-payment-card"><div class="returns-section-heading"><div><span class="returns-section-kicker">ĐƠN HÀNG</span><h3>Thanh toán</h3></div><span class="returns-note-icon"><i class="fa-solid fa-shield-halved"></i></span></div><div class="returns-payment-line"><span>Phương thức</span><strong>${escape(request.paymentMethod || "—")}</strong></div><div class="returns-payment-line"><span>Trạng thái</span><strong>${escape(request.paymentStatus || "—")}</strong></div></article></div>${exchangeSettlement}<section class="returns-detail-card returns-items-section"><div class="returns-section-heading"><div><span class="returns-section-kicker">CHI TIẾT SẢN PHẨM</span><h3>Sản phẩm trong yêu cầu</h3></div><span class="returns-item-count">${number(request.items?.length || 0)} sản phẩm</span></div><div class="returns-item-list">${itemRows}</div></section>${evidence ? `<section class="returns-detail-card returns-evidence-card"><div class="returns-section-heading"><div><span class="returns-section-kicker">TỆP ĐÍNH KÈM</span><h3>Minh chứng từ khách hàng</h3></div></div>${evidence}</section>` : ""}${decision}${pickup}${inspection}${refundAction}${exchangePaymentAction}${exchangeAction}${receiveExchange}${refundHistory}${tasks}${timeline}</div></div>`;
}

function actionForm(kind, title, shipperOptions, shipperSuggestion, noShippers) {
  return `<form class="returns-form" data-return-action-form="${kind}"><strong>${escape(title)}</strong>${shipperSuggestion}<label>Nhân viên giao hàng<select name="shipperId" required><option value="">Chọn shipper</option>${shipperOptions}</select></label><button class="returns-primary" type="submit" ${noShippers ? "disabled" : ""}>Phân công vào vận chuyển</button></form>`;
}

function renderExchangeSettlement(request) {
  const due = Number(request.exchangeDueAmount || 0);
  const surplus = Number(request.exchangeSurplusAmount || 0);
  const payout = request.exchangeSurplusDetails || {};
  const items = request.items || [];
  const item = items[0] || {};
  const priceSummary = `<div class="returns-payment-line"><span>Giá SP gốc / SP đổi</span><strong>${formatCurrency(item.unitPrice)} → ${formatCurrency(item.replacementUnitPrice)}</strong></div>`;
  const dueSummary = due > 0 ? `<div class="returns-payment-line"><span>Khách cần trả thêm</span><strong>${formatCurrency(due)} · ${escape(request.exchangePaymentStatus === "paid" ? "Đã xác nhận" : "Đang chờ thanh toán")}</strong></div><div class="returns-payment-line"><span>Hình thức</span><strong>${escape(refundMethod(request.exchangePaymentMethod))}</strong></div>${request.exchangePaymentReference ? `<small>Mã thanh toán: ${escape(request.exchangePaymentReference)}</small>` : ""}` : `<div class="returns-payment-line"><span>Khoản thu thêm</span><strong>Không phát sinh</strong></div>`;
  const surplusSummary = surplus > 0 ? `<div class="returns-payment-line"><span>Hoàn khách</span><strong>${formatCurrency(surplus)} · ${escape(request.exchangeSurplusStatus === "paid" || request.exchangeSurplusStatus === "credited" ? "Đã xử lý" : "Chờ xử lý")}</strong></div><div class="returns-payment-line"><span>Phương thức nhận</span><strong>${escape(refundMethod(request.exchangeSurplusMethod))}</strong></div>${payout.accountName ? `<small>${escape(payout.accountName)} · ${escape(payout.bankName || "")} · TK ${escape(payout.accountNumber || "")}</small>` : ""}${payout.momoPhone ? `<small>MoMo: ${escape(payout.momoPhone)}</small>` : ""}` : `<div class="returns-payment-line"><span>Tiền thừa</span><strong>Không phát sinh</strong></div>`;
  return `<section class="returns-detail-card returns-payment-card"><div class="returns-section-heading"><div><span class="returns-section-kicker">ĐỐI SOÁT ĐỔI HÀNG</span><h3>Giá trị và chênh lệch</h3></div><span class="returns-note-icon"><i class="fa-solid fa-scale-balanced"></i></span></div>${priceSummary}${dueSummary}${surplusSummary}</section>`;
}

async function rejectRequestFromForm(event, root) {
  const form = event.target;
  const note = String(new FormData(form).get("note") || "").trim();
  if (note.length < 5) { form.elements.note.setCustomValidity("Vui lòng nhập lý do từ 5 ký tự trở lên."); form.reportValidity(); return; }
  await decideRequest(root, form.dataset.requestId, "reject", note, form.querySelector('[type="submit"]'));
}

async function decideRequest(root, requestId, decision, note = "", button = null) {
  if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
  try {
    await apiClient.post(`/returns/admin/${requestId}/decision`, { decision, note }, silent());
    state.rejectingRequestId = null;
    notifySuccess(decision === "approve" ? "Đã duyệt yêu cầu đổi trả." : "Đã từ chối yêu cầu.");
    await refreshAfterAction(root, requestId);
  } catch (error) {
    if (button) { button.disabled = false; button.removeAttribute("aria-busy"); }
    notifyError(error.message || "Không thể cập nhật yêu cầu.");
  }
}

async function handleActionForm(event, root) {
  const form = event.target; const kind = form.dataset.returnActionForm; const data = new FormData(form); const button = form.querySelector('[type="submit"]');
  if (kind === "complete-refund") {
    const proof = form.elements.proof.files?.[0];
    if (!proof || !/^image\/(jpeg|png|webp)$/.test(proof.type) || proof.size > 5 * 1024 * 1024) { notifyError("Chọn ảnh chứng từ JPEG, PNG hoặc WEBP tối đa 5 MB."); return; }
    const upload = new FormData(); upload.append("transactionReference", data.get("transactionReference")); upload.append("note", data.get("note") || ""); upload.append("proof", proof);
    button.disabled = true;
    try { await apiClient.upload(`/returns/admin/refunds/${form.dataset.refundId}/complete`, upload, { ...silent(), showLoading: false }); notifySuccess("Đã lưu xác nhận giao dịch hoàn tiền."); await refreshAfterAction(root, state.detail?.id); }
    catch (error) { notifyError(error.message || "Không thể xác nhận giao dịch hoàn tiền."); button.disabled = false; }
    return;
  }
  if (kind === "exchange-payment") {
    button.disabled = true;
    try {
      await apiClient.post(`/returns/admin/${state.detail?.id}/exchange-payment`, { reference: data.get("reference") }, silent());
      notifySuccess("Đã xác nhận khoản thanh toán thêm. Có thể phân công shipper giao hàng đổi.");
      await refreshAfterAction(root, state.detail?.id);
    } catch (error) { notifyError(error.message || "Không thể xác nhận khoản thanh toán thêm."); button.disabled = false; }
    return;
  }
  button.disabled = true;
  try {
    const requestId = state.detail?.id;
    if (kind === "pickup") await apiClient.post(`/returns/admin/${requestId}/assign-pickup`, { shipperId: Number(data.get("shipperId")) }, silent());
    else if (kind === "exchange-delivery") await apiClient.post(`/returns/admin/${requestId}/assign-exchange-delivery`, { shipperId: Number(data.get("shipperId")) }, silent());
    else if (kind === "inspection") {
      const items = state.detail.items.map((item) => ({ returnItemId: item.id, received: Number(form.querySelector(`[data-inspection-received="${item.id}"]`).value), restockable: Number(form.querySelector(`[data-inspection-restockable="${item.id}"]`).value) }));
      await apiClient.post(`/returns/admin/${requestId}/inspect`, { items, note: data.get("note") || "" }, silent());
    } else if (kind === "prepare-refund") {
      await apiClient.post(`/returns/admin/${requestId}/refunds`, { amount: Number(data.get("amount")), method: data.get("method"), note: data.get("note") || "", idempotencyKey: cryptoKey() }, silent());
    }
    notifySuccess(kind === "inspection" ? "Đã lưu kết quả kiểm tra hàng." : kind === "prepare-refund" ? "Đã tạo phiếu chuẩn bị hoàn tiền." : "Đã phân công shipper.");
    await refreshAfterAction(root, requestId);
  } catch (error) { notifyError(error.message || "Không thể lưu thao tác."); button.disabled = false; }
}

async function receiveExchangeReturn(root, taskId) {
  try { await apiClient.post(`/returns/admin/tasks/${taskId}/receive-exchange-return`, {}, silent()); notifySuccess("Đã xác nhận nhận lại sản phẩm đổi và cập nhật tồn kho."); await refreshAfterAction(root, state.detail?.id); }
  catch (error) { notifyError(error.message || "Không thể nhận lại sản phẩm đổi."); }
}

async function refreshAfterAction(root, requestId) {
  await Promise.all([loadDashboard(root), loadList(root)]);
  if (requestId) await openDetail(root, requestId); else closeDetail(root);
}

function closeDetail(root) { const host = root?.querySelector("[data-return-modal-host]"); if (host) host.innerHTML = ""; state.detail = null; state.rejectingRequestId = null; }
function eventLabel(type, to) { return ({ requested: "Khách gửi yêu cầu", approved: "Duyệt yêu cầu", rejected: "Từ chối yêu cầu", pickup_assigned: "Phân công nhận hàng", pickup_accepted: "Shipper nhận nhiệm vụ", pickup_in_progress: "Shipper đã lấy hàng", awaiting_warehouse: "Shipper bàn giao hàng tại cửa hàng", inspected: "Kiểm tra hàng trả", exchange_inspection_corrected: "Cập nhật số lượng hàng đổi đã nhận", exchange_delivery_ready: "Tạo chặng giao sản phẩm đổi", refund_prepared: "Tạo phiếu hoàn tiền chờ thực hiện", refund_completed: "Xác nhận đã chuyển tiền", exchange_delivery_assigned: "Phân công giao hàng đổi", exchange_delivery_in_progress: "Shipper đang giao hàng đổi", exchange_delivery_failed: "Giao hàng đổi chưa thành công", exchange_delivered: "Giao hàng đổi thành công", return_received: "Cửa hàng nhận lại hàng đổi" })[type] || STATUS[to] || to || type; }
function refundMethod(value) { return ({ bank_transfer: "Chuyển khoản", momo: "MoMo", credit_card: "Thẻ tín dụng", store_credit: "Số dư N&L", cash: "Tiền mặt", original_payment: "Phương thức ban đầu" })[value] || value; }
function addressObject(value) { const address = typeof value === "string" ? parseJson(value) : value; return address && typeof address === "object" ? address : {}; }
function addressText(value) { const address = addressObject(value); return [address.fullAddress, address.detailAddress || address.detail_address, address.wardName || address.ward_name, address.provinceName || address.province_name, address.city].filter(Boolean).join(", ") || "Chưa có địa chỉ"; }
function parseJson(value) { try { return JSON.parse(value); } catch { return {}; } }
function cryptoKey() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function formatCurrency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date); }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character])); }
function silent() { return { showLoading: false, showErrorToast: false }; }
