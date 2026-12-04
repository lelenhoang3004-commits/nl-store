import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const state = { root: null, rows: [], stats: {}, shippers: [], pagination: null, detail: null, query: { page: 1, limit: 20, status: "all", requestType: "all", search: "" }, loading: false };
const STATUS = Object.freeze({ requested: "Chờ tiếp nhận", approved: "Đã duyệt", rejected: "Từ chối", pickup_assigned: "Đã phân công nhận hàng", pickup_accepted: "Shipper đã nhận nhiệm vụ", pickup_in_progress: "Đang nhận hàng", pickup_failed: "Nhận hàng chưa thành công", awaiting_warehouse: "Đang chuyển về cửa hàng", inspected: "Đã kiểm tra", refund_prepared: "Chờ hoàn tiền", exchange_delivery_assigned: "Đã phân công giao hàng đổi", exchange_delivery_in_progress: "Đang giao hàng đổi", exchange_delivery_failed: "Giao hàng đổi chưa thành công", resolved: "Đã xử lý xong", cancelled: "Đã hủy yêu cầu" });
const REASONS = Object.freeze({ wrong_item: "Nhận sai sản phẩm", damaged: "Sản phẩm hư hỏng", not_as_described: "Không đúng mô tả", size: "Không vừa kích cỡ", quality: "Vấn đề chất lượng", other: "Lý do khác" });

export async function createReturnsPage() { return loadTemplate(new URL("./index.html?v=20261205-return-refund-v1", import.meta.url)); }

export function initReturnsPage(root) {
  state.root = root;
  state.query = { page: 1, limit: 20, status: "all", requestType: "all", search: "" };
  bindEvents(root);
  void loadDashboard(root);
  void loadList(root);
  void loadShippers();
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
  root.addEventListener("submit", (event) => { if (event.target.matches("[data-return-action-form]")) { event.preventDefault(); void handleActionForm(event, root); } });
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

async function loadShippers() {
  try { const response = await apiClient.get("/returns/admin/shippers", { ...silent(), params: { limit: 150 } }); state.shippers = response.data?.items || []; }
  catch { state.shippers = []; }
}

async function handleClick(event, root) {
  if (event.target.closest("[data-returns-retry]")) { void loadList(root); return; }
  const pageButton = event.target.closest("[data-return-page]");
  if (pageButton && !pageButton.disabled) { state.query.page = Number(pageButton.dataset.returnPage); void loadList(root); return; }
  if (event.target.closest("[data-return-modal-close]")) { closeDetail(root); return; }
  const open = event.target.closest("[data-return-open]");
  if (open) { await openDetail(root, open.dataset.returnOpen); return; }
  const decision = event.target.closest("[data-return-decision]");
  if (decision) { await decideRequest(root, decision.dataset.requestId, decision.dataset.returnDecision); return; }
  const receive = event.target.closest("[data-exchange-receive]");
  if (receive) { await receiveExchangeReturn(root, receive.dataset.exchangeReceive); return; }
}

async function openDetail(root, requestId) {
  const host = root.querySelector("[data-return-modal-host]");
  host.innerHTML = `<div class="returns-modal-backdrop" data-return-modal-close><section class="returns-modal" role="dialog" aria-modal="true" aria-labelledby="returns-modal-title"><header><div><h2 id="returns-modal-title">Yêu cầu đổi trả</h2><p>Đang tải hồ sơ, bằng chứng và lịch sử xử lý…</p></div><button class="returns-modal-close" type="button" data-return-modal-close aria-label="Đóng">×</button></header><div class="returns-modal-content"><div class="returns-empty">Đang tải…</div></div></section></div>`;
  try {
    const response = await apiClient.get(`/returns/admin/${encodeURIComponent(requestId)}`, silent());
    state.detail = response.data?.request || null;
    if (state.detail) renderDetail(host, state.detail);
  } catch (error) { host.querySelector(".returns-modal-content").innerHTML = `<p class="returns-empty">${escape(error.message || "Không thể tải yêu cầu.")}</p>`; }
}

function renderDetail(host, request) {
  const address = addressText(request.shippingAddress);
  const shipperOptions = state.shippers.map((shipper) => `<option value="${shipper.id}">${escape(shipper.name)}${shipper.phone ? ` · ${escape(shipper.phone)}` : ""}</option>`).join("");
  const itemsTable = `<div class="returns-table-wrap"><table class="returns-items-table"><thead><tr><th>Sản phẩm gốc</th><th>SL yêu cầu</th><th>Được duyệt</th><th>Đã nhận</th><th>Nhập lại kho</th>${request.requestType === "exchange" ? "<th>Sản phẩm đổi</th>" : ""}</tr></thead><tbody>${(request.items || []).map((item) => `<tr><td><strong>${escape(item.productName)}</strong><small>${escape([item.productSku, item.size, item.color].filter(Boolean).join(" · ") || "")}</small></td><td>${item.quantityRequested}</td><td>${item.quantityApproved}</td><td>${item.quantityReceived}</td><td>${item.quantityRestockable}</td>${request.requestType === "exchange" ? `<td>${escape([item.replacementName, item.replacementSize, item.replacementColor].filter(Boolean).join(" · ") || "—")}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
  const evidence = request.media?.length ? `<div class="returns-evidence">${request.media.map((item) => item.mediaType === "video" ? `<a href="${escape(item.url)}" target="_blank" rel="noopener">Xem video minh chứng</a>` : `<a href="${escape(item.url)}" target="_blank" rel="noopener"><img src="${escape(item.url)}" alt="Ảnh khách gửi" loading="lazy"></a>`).join("")}</div>` : `<p>Khách không đính kèm minh chứng.</p>`;
  const decision = request.status === "requested" ? `<div class="returns-action-row"><button class="returns-primary" type="button" data-return-decision="approve" data-request-id="${request.id}"><i class="fa-solid fa-check"></i> Duyệt yêu cầu</button><button class="returns-danger" type="button" data-return-decision="reject" data-request-id="${request.id}"><i class="fa-solid fa-xmark"></i> Từ chối</button></div>` : "";
  const pickup = ["approved", "pickup_failed"].includes(request.status) ? actionForm("pickup", "Phân công shipper nhận hàng", shipperOptions) : "";
  const inspection = request.status === "awaiting_warehouse" ? `<form class="returns-form" data-return-action-form="inspection"><strong>Nhận và kiểm tra hàng trả</strong>${request.items.map((item) => `<label>${escape(item.productName)} · ${item.quantityApproved} được duyệt<input class="returns-inspection-input" type="number" min="0" max="${item.quantityApproved}" value="${item.quantityReceived}" data-inspection-received="${item.id}" aria-label="Số lượng đã nhận"><input class="returns-inspection-input" type="number" min="0" max="${item.quantityApproved}" value="${item.quantityRestockable}" data-inspection-restockable="${item.id}" aria-label="Số lượng nhập kho"></label>`).join("")}<label>Ghi chú kiểm hàng<input name="note" maxlength="1000" placeholder="Tình trạng sản phẩm"></label><button class="returns-primary" type="submit">Xác nhận nhận &amp; kiểm tra</button><small>Chỉ số lượng đủ điều kiện bán lại mới được cộng tồn kho.</small></form>` : "";
  const refundAction = request.status === "inspected" && request.requestType === "refund" ? `<form class="returns-form" data-return-action-form="prepare-refund"><strong>Chuẩn bị khoản hoàn</strong><label>Số tiền hoàn (₫)<input name="amount" type="number" min="1" step="1" required placeholder="Nhập số tiền đã duyệt"></label><label>Hình thức<select name="method"><option value="bank_transfer">Chuyển khoản ngân hàng</option></select></label><label>Ghi chú<input name="note" maxlength="500" placeholder="Tùy chọn"></label><button class="returns-primary" type="submit">Tạo phiếu hoàn tiền</button><small>Trạng thái mới chỉ là chuẩn bị. Hệ thống chỉ báo đã hoàn khi nhập mã giao dịch và tải chứng từ sau khi chuyển thật.</small></form>` : "";
  const exchangeAction = ["inspected", "exchange_delivery_failed"].includes(request.status) && request.requestType === "exchange" ? actionForm("exchange-delivery", "Phân công shipper giao sản phẩm đổi", shipperOptions) : "";
  const refundRecords = (request.refunds || []).map((refund) => `<div class="returns-refund-record"><strong>${formatCurrency(refund.amount)} · ${escape(refundMethod(refund.method))} · ${escape(refund.status)}</strong>${refund.transactionReference ? `<small>Mã giao dịch: ${escape(refund.transactionReference)}</small>` : ""}${refund.proofUrl ? `<a href="${escape(refund.proofUrl)}" target="_blank" rel="noopener">Xem chứng từ chuyển tiền</a>` : ""}${refund.status === "prepared" ? `<form class="returns-form" data-return-action-form="complete-refund" data-refund-id="${refund.id}"><label>Mã giao dịch chuyển tiền<input name="transactionReference" minlength="4" maxlength="120" required></label><label>Ảnh chứng từ<input name="proof" type="file" accept="image/jpeg,image/png,image/webp" required></label><label>Ghi chú<input name="note" maxlength="500"></label><button class="returns-primary" type="submit">Xác nhận đã chuyển tiền</button></form>` : ""}</div>`).join("");
  const returnedExchangeTask = request.tasks?.find((task) => task.taskType === "exchange_delivery" && task.status === "returned_to_store");
  const receiveExchange = returnedExchangeTask ? `<div class="returns-action-row"><button class="returns-secondary" type="button" data-exchange-receive="${returnedExchangeTask.id}">Xác nhận nhận lại hàng đổi &amp; cộng kho</button></div>` : "";
  host.querySelector(".returns-modal").innerHTML = `<header><div><h2 id="returns-modal-title">${escape(request.requestCode)} · Đơn ${escape(request.orderCode)}</h2><p><span class="returns-status is-${escape(request.status)}">${escape(STATUS[request.status] || request.status)}</span> · ${request.requestType === "exchange" ? "Đổi sản phẩm" : "Trả hàng / hoàn tiền"} · ${escape(REASONS[request.reasonCode] || request.reasonCode)}</p></div><button class="returns-modal-close" type="button" data-return-modal-close aria-label="Đóng">×</button></header><div class="returns-modal-content"><div class="returns-detail-grid"><article class="returns-detail-card"><h3>Thông tin khách hàng</h3><p><strong>${escape(request.customerName || "Khách hàng")}</strong></p><p>${escape(request.customerPhone || "—")} · ${escape(request.customerEmail || "")}</p><p>${escape(address)}</p><p>Thanh toán: ${escape(request.paymentMethod || "—")} · ${escape(request.paymentStatus || "—")} · Đã trả ${formatCurrency(request.paidAmount)}</p><p>Gửi lúc ${formatDate(request.requestedAt)}</p></article><article class="returns-detail-card"><h3>Nội dung yêu cầu</h3><p>${escape(request.customerNote || "Khách không để lại ghi chú.")}</p>${evidence}</article></div>${itemsTable}${decision}${pickup}${inspection}${refundAction}${exchangeAction}${receiveExchange}${request.refunds?.length ? `<article class="returns-detail-card"><h3>Lịch sử hoàn tiền</h3>${refundRecords}</article>` : ""}${request.tasks?.length ? `<article class="returns-detail-card"><h3>Điều phối shipper</h3>${request.tasks.map((task) => `<p><strong>${task.taskType === "pickup" ? "Nhận hàng hoàn" : "Giao hàng đổi"}</strong> · ${escape(task.shipperName || "Chưa phân công")} · ${escape(task.status)}${task.failureReason ? ` · ${escape(task.failureReason)}` : ""}${task.proofImageUrl ? ` · <a href="${escape(task.proofImageUrl)}" target="_blank" rel="noopener">Xem ảnh</a>` : ""}</p>`).join("")}</article>` : ""}<article class="returns-detail-card"><h3>Lịch sử xử lý</h3><ol class="returns-events">${(request.events || []).map((event) => `<li><span></span><strong>${escape(eventLabel(event.type, event.to))}${event.actorName ? ` · ${escape(event.actorName)}` : ""}</strong><small>${formatDate(event.createdAt)}</small>${event.note ? `<p>${escape(event.note)}</p>` : ""}</li>`).join("") || "<li>Chưa có cập nhật.</li>"}</ol></article></div>`;
}

function actionForm(kind, title, shipperOptions) {
  return `<form class="returns-form" data-return-action-form="${kind}"><strong>${escape(title)}</strong><label>Nhân viên giao hàng<select name="shipperId" required><option value="">Chọn shipper</option>${shipperOptions}</select></label><button class="returns-primary" type="submit">Phân công</button></form>`;
}

async function decideRequest(root, requestId, decision) {
  let note = "";
  if (decision === "reject") { note = window.prompt("Nhập lý do từ chối (tối thiểu 5 ký tự):", "")?.trim() || ""; if (note.length < 5) return; }
  try { await apiClient.post(`/returns/admin/${requestId}/decision`, { decision, note }, silent()); notifySuccess(decision === "approve" ? "Đã duyệt yêu cầu đổi trả." : "Đã từ chối yêu cầu."); await refreshAfterAction(root, requestId); }
  catch (error) { notifyError(error.message || "Không thể cập nhật yêu cầu."); }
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

function closeDetail(root) { const host = root?.querySelector("[data-return-modal-host]"); if (host) host.innerHTML = ""; state.detail = null; }
function eventLabel(type, to) { return ({ requested: "Khách gửi yêu cầu", approved: "Duyệt yêu cầu", rejected: "Từ chối yêu cầu", pickup_assigned: "Phân công nhận hàng", pickup_accepted: "Shipper nhận nhiệm vụ", pickup_in_progress: "Shipper đã lấy hàng", awaiting_warehouse: "Shipper bàn giao hàng tại cửa hàng", inspected: "Kiểm tra hàng trả", refund_prepared: "Tạo phiếu hoàn tiền chờ thực hiện", refund_completed: "Xác nhận đã chuyển tiền", exchange_delivery_assigned: "Phân công giao hàng đổi", exchange_delivery_in_progress: "Shipper đang giao hàng đổi", exchange_delivery_failed: "Giao hàng đổi chưa thành công", exchange_delivered: "Giao hàng đổi thành công", return_received: "Cửa hàng nhận lại hàng đổi" })[type] || STATUS[to] || to || type; }
function refundMethod(value) { return ({ bank_transfer: "Chuyển khoản", momo: "MoMo", cash: "Tiền mặt", original_payment: "Phương thức ban đầu" })[value] || value; }
function addressText(value) { const address = typeof value === "string" ? parseJson(value) : value || {}; return [address.fullAddress, address.detailAddress || address.detail_address, address.wardName || address.ward_name, address.provinceName || address.province_name, address.city].filter(Boolean).join(", ") || "Chưa có địa chỉ"; }
function parseJson(value) { try { return JSON.parse(value); } catch { return {}; } }
function cryptoKey() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function formatCurrency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date); }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character])); }
function silent() { return { showLoading: false, showErrorToast: false }; }
