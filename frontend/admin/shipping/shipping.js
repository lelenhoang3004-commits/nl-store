import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { hasPermission } from "../permissions/access-control.js";
import { PERMISSIONS } from "../permissions/permissions.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";
import { rankShippersByArea } from "./shipping-area-match.js";
import { generateShipperPassword } from "./shipping-password.js";

const state = { tab: "orders", orders: [], returnTasks: [], shippers: [], assignmentShippers: [], assignmentShippersLoaded: false, pagination: null, query: { page: 1, limit: 20, status: "all", search: "" }, busy: { orders: false, returns: false } };
let assignmentShippersPromise = null;
const ORDER_SHIPPING_FILTERS = [
  ["all", "Tất cả trạng thái"], ["unassigned", "Chưa phân công"], ["assigned", "Đã phân công"],
  ["accepted", "Shipper đã nhận"], ["picked_up", "Đã lấy hàng"], ["in_transit", "Đang giao"],
  ["delivered", "Đã giao"], ["failed", "Giao thất bại"], ["returning", "Đang hoàn về cửa hàng"], ["returned", "Đã nhận hàng hoàn"]
];
const RETURN_TASK_FILTERS = [
  ["all", "Tất cả luồng đổi trả"], ["unassigned", "Chờ phân công"], ["assigned", "Đã phân công"], ["accepted", "Shipper đã nhận"],
  ["picked_up", "Đã lấy hàng"], ["delivered", "Đã bàn giao / giao xong"], ["failed", "Thất bại"],
  ["returning", "Đang hoàn về cửa hàng"], ["returned_to_store", "Đã trả về cửa hàng"], ["returned", "Đã tiếp nhận"]
];
const SHIPPER_ACCOUNT_FILTERS = [["all", "Tất cả tài khoản"], ["active", "Đang hoạt động"], ["inactive", "Đã khóa"]];
const canManage = () => hasPermission(PERMISSIONS.SHIPPING_MANAGE);
const canManageShippers = () => hasPermission(PERMISSIONS.SHIPPER_MANAGE);

export async function createShippingPage() { return loadTemplate(new URL("./index.html?v=20261208-exchange-orders-v1", import.meta.url)); }

export function initShippingPage(root) {
  state.tab = "orders"; state.query = { page: 1, limit: 20, status: "all", search: "" };
  state.assignmentShippers = []; state.assignmentShippersLoaded = false; assignmentShippersPromise = null;
  bindEvents(root); void loadDashboard(root); void loadShippers(root); void loadOrders(root);
  return () => closeModal(root);
}

function bindEvents(root) {
  root.querySelectorAll("[data-shipping-tab]").forEach((tab) => tab.addEventListener("click", () => setTab(root, tab.dataset.shippingTab)));
  root.querySelector("[data-open-shippers]")?.addEventListener("click", (event) => { event.preventDefault(); setTab(root, "shippers"); });
  root.querySelector("[data-shipping-filters]")?.addEventListener("submit", (event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    state.query = { ...state.query, page: 1, search: String(data.get("search") || "").trim(), status: String(data.get("status") || "all") };
    if (state.tab === "orders") void loadOrders(root); else if (state.tab === "returns") void loadReturnTasks(root); else void loadShippers(root);
  });
  root.querySelector("[data-shipping-pagination]")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-page]"); if (!button || button.disabled) return;
    state.query.page = Number(button.dataset.page); if (state.tab === "orders") void loadOrders(root); else if (state.tab === "returns") void loadReturnTasks(root); else void loadShippers(root);
  });
  root.querySelector("[data-shipper-create]")?.addEventListener("click", () => canManageShippers() ? openShipperForm(root) : notifyError("Bạn chưa có quyền quản lý tài khoản shipper."));
  root.querySelector("[data-shipping-orders]")?.addEventListener("click", (event) => handleOrderAction(root, event));
  root.querySelector("[data-shipping-return-tasks]")?.addEventListener("click", (event) => handleReturnTaskAction(root, event));
  root.querySelector("[data-shipping-shippers]")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-shipper-edit]"); if (!button) return;
    const shipper = state.shippers.find((item) => String(item.id) === button.dataset.shipperEdit); if (shipper && canManageShippers()) openShipperForm(root, shipper);
  });
}

async function loadDashboard(root) {
  try {
    const response = await apiClient.get("/admin/shipping/dashboard", { showLoading: false, showErrorToast: false });
    const stats = response.data || {};
    for (const [key, value] of Object.entries({ active: stats.active, delivered: stats.delivered, successRate: `${Number(stats.successRate || 0)}%`, codPendingAmount: formatCurrency(stats.codPendingAmount) })) root.querySelector(`[data-shipping-stat="${key}"]`).textContent = key === "successRate" || key === "codPendingAmount" ? value : formatNumber(value || 0);
    const codCount = `${formatNumber(stats.codPendingCount || 0)} khoản cần kiểm tra`;
    root.querySelector("[data-shipping-cod-count]").textContent = codCount; root.querySelector("[data-shipping-cod-count2]").textContent = formatNumber(stats.codPendingCount || 0);
    root.querySelector("[data-shipping-cod-collected]").textContent = formatCurrency(stats.codCollectedAmount || 0);
    root.querySelector("[data-shipping-performance]").innerHTML = stats.shippers?.length ? stats.shippers.slice(0, 6).map((item, index) => `<div class="shipping-performance-row"><span class="shipping-performance-rank">${String(index + 1).padStart(2,"0")}</span><span><strong>${escapeHtml(item.name)}</strong><small>${formatNumber(item.delivered)} giao thành công · ${formatNumber(item.failed)} thất bại</small></span><b>${Number(item.successRate)}%</b><i style="--performance:${Number(item.successRate)}%"></i></div>`).join("") : '<div class="shipping-admin-empty">Chưa có dữ liệu hiệu suất.</div>';
  } catch (error) { root.querySelector("[data-shipping-performance]").innerHTML = `<div class="shipping-admin-empty is-error">${escapeHtml(error.message || "Không thể tải thống kê.")}</div>`; }
}

async function loadShippers(root) {
  try {
    const response = await apiClient.get("/admin/shipping/shippers", { params: { page: state.query.page, limit: 20, search: state.tab === "shippers" ? state.query.search : "", status: state.tab === "shippers" ? state.query.status : "all" }, showLoading: false, showErrorToast: false });
    state.shippers = response.data?.items || [];
    renderShippers(root);
    if (state.tab === "shippers") { state.pagination = response.data?.pagination || response.meta?.pagination; renderPagination(root); }
  } catch (error) { root.querySelector("[data-shipping-shippers]").innerHTML = `<tr><td colspan="8" class="shipping-admin-empty">${escapeHtml(error.message || "Không thể tải danh sách shipper.")}</td></tr>`; }
}

async function loadAssignmentShippers(order = null, force = false) {
  const address = parseShippingAddress(order?.shippingAddress);
  const wardCode = regionCode(address.wardCode || address.ward_code);
  const provinceCode = regionCode(address.provinceCode || address.province_code);
  if (wardCode || provinceCode) {
    try {
      const response = await apiClient.get("/admin/shipping/shippers", {
        params: { page: 1, limit: 100, status: "active", ...(wardCode ? { wardCode } : {}), ...(provinceCode ? { provinceCode } : {}) },
        showLoading: false,
        showErrorToast: false
      });
      const matchedShippers = response.data?.items || [];
      if (matchedShippers.length) return matchedShippers;
    } catch { /* Keep manual assignment available if the regional lookup is unavailable. */ }
  }
  if (assignmentShippersPromise) {
    const current = await assignmentShippersPromise;
    if (!force) return current;
  }
  if (!force && state.assignmentShippersLoaded) return state.assignmentShippers;
  const request = apiClient.get("/admin/shipping/shippers", { params: { page: 1, limit: 100, status: "active" }, showLoading: false, showErrorToast: false })
    .then((response) => {
      state.assignmentShippers = response.data?.items || [];
      state.assignmentShippersLoaded = true;
      return state.assignmentShippers;
    })
    .catch(() => state.shippers.filter((shipper) => shipper.status === "active"));
  assignmentShippersPromise = request;
  try { return await request; }
  finally { if (assignmentShippersPromise === request) assignmentShippersPromise = null; }
}

async function loadOrders(root) {
  if (state.busy.orders) return; state.busy.orders = true;
  try {
    const response = await apiClient.get("/admin/shipping/orders", { params: state.query, showLoading: false, showErrorToast: false });
    if (!root.isConnected) return;
    state.orders = response.data?.items || []; state.pagination = response.data?.pagination || response.meta?.pagination;
    renderOrders(root); renderPagination(root);
  } catch (error) { if (root.isConnected) root.querySelector("[data-shipping-orders]").innerHTML = `<tr><td colspan="7" class="shipping-admin-empty is-error">${escapeHtml(error.message || "Không thể tải đơn vận chuyển.")}</td></tr>`; }
  finally { state.busy.orders = false; }
}

async function loadReturnTasks(root) {
  if (state.busy.returns) return; state.busy.returns = true;
  try {
    const response = await apiClient.get("/admin/shipping/return-tasks", { params: state.query, showLoading: false, showErrorToast: false });
    if (!root.isConnected) return;
    state.returnTasks = response.data?.items || []; state.pagination = response.data?.pagination || response.meta?.pagination;
    renderReturnTasks(root); renderPagination(root);
  } catch (error) {
    if (root.isConnected) root.querySelector("[data-shipping-return-tasks]").innerHTML = `<tr><td colspan="7" class="shipping-admin-empty is-error">${escapeHtml(error.message || "Không thể tải luồng vận chuyển đổi trả.")}</td></tr>`;
  } finally { state.busy.returns = false; }
}

function renderOrders(root) {
  const target = root.querySelector("[data-shipping-orders]");
  if (!state.orders.length) { target.innerHTML = '<tr><td colspan="7" class="shipping-admin-empty">Không tìm thấy đơn vận chuyển.</td></tr>'; return; }
  target.innerHTML = state.orders.map((order) => `<tr><td><a class="shipping-order-code" href="#orders/${order.orderId}" data-page="orders/${order.orderId}">${escapeHtml(order.orderCode)}</a><strong>${escapeHtml(order.customerName || "Khách hàng")}</strong><small>${escapeHtml(order.customerPhone || "—")} · ${escapeHtml(order.orderStatus || "")}</small></td><td><span class="shipping-address-cell">${escapeHtml(addressText(order.shippingAddress))}</span></td><td>${order.shipperName ? `<strong>${escapeHtml(order.shipperName)}</strong><small>${escapeHtml(order.shipperPhone || "")}</small>` : '<span class="shipping-unassigned">Chưa phân công</span>'}</td><td>${shipmentBadge(order.status)}${shipmentMeta(order)}${order.failureReason ? `<small class="shipping-failure-reason">${escapeHtml(order.failureReason)}</small>` : ""}</td><td>${Number(order.codExpected) > 0 ? `<strong>${formatCurrency(order.codExpected)}</strong><small class="shipping-cod-status is-${escapeHtml(order.codStatus || "pending")}">${codLabel(order.codStatus)}</small>` : '<span class="shipping-no-cod">Không thu COD</span>'}</td><td>${formatDate(order.updatedAt || order.createdAt)}</td><td><div class="shipping-row-actions">${order.status === "unassigned" || order.status === "assigned" || order.status === "accepted" ? `<button type="button" data-assign-order="${order.orderId}">${order.shipperId ? "Đổi shipper" : "Phân công"}</button>` : ""}${order.shipmentId ? `<button type="button" class="is-quiet" data-shipment-detail="${order.shipmentId}">Chi tiết</button>` : ""}${order.codStatus === "collected" ? `<button type="button" class="is-green" data-cod-reconcile="${order.shipmentId}">Đối soát COD</button>` : ""}${order.status === "returning" ? `<button type="button" class="is-amber" data-receive-return="${order.shipmentId}">Nhận hàng hoàn</button>` : ""}</div></td></tr>`).join("");
}

function renderReturnTasks(root) {
  const target = root.querySelector("[data-shipping-return-tasks]");
  if (!state.returnTasks.length) { target.innerHTML = '<tr><td colspan="7" class="shipping-admin-empty">Chưa có chặng vận chuyển đổi trả nào được phân công.</td></tr>'; return; }
  target.innerHTML = state.returnTasks.map((task) => `<tr class="shipping-return-task-row"><td><strong class="shipping-order-code">${escapeHtml(task.requestCode)}</strong>${task.taskType === "exchange_delivery" && task.parentOrderCode ? `<small>Đơn gốc <a href="#orders/${task.parentOrderId || task.orderId}" data-page="orders/${task.parentOrderId || task.orderId}">${escapeHtml(task.parentOrderCode)}</a></small>` : ""}<small>${task.taskType === "exchange_delivery" ? "Đơn đổi" : "Đơn"} <a href="#orders/${task.orderId}" data-page="orders/${task.orderId}">${escapeHtml(task.orderCode)}</a></small><small>${task.requestType === "exchange" ? "Đổi sản phẩm" : "Trả hàng / hoàn tiền"}</small>${task.taskType === "exchange_delivery" && task.replacementName ? `<small>Giao: ${escapeHtml(task.replacementName)}${task.replacementVariant ? ` · ${escapeHtml(task.replacementVariant)}` : ""} · SL ${formatNumber(task.replacementQuantity)}</small>` : ""}</td><td><strong>${escapeHtml(task.customerName || "Khách hàng")}</strong><small>${escapeHtml(task.customerPhone || "—")}</small><span class="shipping-address-cell">${escapeHtml(addressText(task.shippingAddress))}</span></td><td>${task.shipperName ? `<strong>${escapeHtml(task.shipperName)}</strong><small>${escapeHtml(task.shipperPhone || "")}</small>` : '<span class="shipping-unassigned">Chưa phân công</span>'}</td><td>${returnTaskBadge(task.status)}${Number(task.attemptCount) > 1 ? `<small>Lần phân công ${formatNumber(task.attemptCount)}</small>` : ""}${task.failureReason ? `<small class="shipping-failure-reason">${escapeHtml(task.failureReason)}</small>` : ""}</td><td><span class="shipping-return-task-type is-${task.taskType === "pickup" ? "pickup" : "exchange"}"><i class="fa-solid ${task.taskType === "pickup" ? "fa-box-open" : "fa-truck-fast"}" aria-hidden="true"></i>${task.taskType === "pickup" ? "Nhận hàng hoàn" : "Giao hàng đổi"}</span></td><td>${formatDate(task.updatedAt || task.assignedAt)}</td><td><div class="shipping-row-actions"><button type="button" class="is-quiet" data-return-task-detail="${task.taskId}">Theo dõi</button></div></td></tr>`).join("");
}

function renderShippers(root) {
  const target = root.querySelector("[data-shipping-shippers]");
  if (!state.shippers.length) { target.innerHTML = '<tr><td colspan="9" class="shipping-admin-empty">Chưa có tài khoản shipper. Tạo tài khoản đầu tiên để bắt đầu phân công.</td></tr>'; return; }
  target.innerHTML = state.shippers.map((shipper) => `<tr><td><div class="shipping-shipper-cell"><span><i class="fa-solid fa-user"></i></span><div><strong>${escapeHtml(shipper.fullName)}</strong><small>${escapeHtml(shipper.email)}</small></div></div></td><td>${escapeHtml(serviceAreaSummary(shipper))}</td><td>${escapeHtml(shipper.phone || "—")}</td><td>${escapeHtml([shipper.vehicleType, shipper.vehiclePlate].filter(Boolean).join(" · ") || "Chưa khai báo")}</td><td>${formatNumber(shipper.activeShipments)}</td><td>${formatNumber(shipper.delivered)}</td><td><strong>${Number(shipper.successRate)}%</strong></td><td><span class="shipping-account-status ${shipper.status === "active" ? "is-active" : "is-inactive"}">${shipper.status === "active" ? "Đang hoạt động" : "Đã khóa"}</span></td><td>${canManageShippers() ? `<button type="button" class="shipping-edit-button" data-shipper-edit="${shipper.id}"><i class="fa-regular fa-pen-to-square"></i> Quản lý</button>` : ""}</td></tr>`).join("");
}

function renderPagination(root) {
  const host = root.querySelector("[data-shipping-pagination]"); const p = state.pagination;
  if (!p) { host.innerHTML = ""; return; }
  if (p.totalPages <= 1) { host.innerHTML = `<span>${formatNumber(p.totalItems)} kết quả</span>`; return; }
  host.innerHTML = `<span>${formatNumber(p.totalItems)} kết quả</span><div><button type="button" data-page="${p.page - 1}" ${p.page <= 1 ? "disabled" : ""}>Trước</button><strong>${p.page} / ${p.totalPages}</strong><button type="button" data-page="${p.page + 1}" ${p.page >= p.totalPages ? "disabled" : ""}>Sau</button></div>`;
}

function setTab(root, tab) {
  state.tab = tab; state.query.page = 1; state.query.status = "all"; state.query.search = "";
  const statusFilter = root.querySelector("[data-shipment-filter]");
  const statusSelect = statusFilter?.querySelector('[name="status"]');
  const statusLabel = statusFilter?.querySelector("span");
  const filterOptions = tab === "orders" ? ORDER_SHIPPING_FILTERS : tab === "returns" ? RETURN_TASK_FILTERS : SHIPPER_ACCOUNT_FILTERS;
  if (statusSelect) {
    statusSelect.replaceChildren(...filterOptions.map(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      return option;
    }));
  }
  if (statusLabel) statusLabel.textContent = tab === "orders" ? "Trạng thái giao" : tab === "returns" ? "Tiến trình đổi trả" : "Trạng thái tài khoản";
  const searchInput = root.querySelector('[name="search"]');
  if (searchInput) searchInput.value = "";
  root.querySelectorAll("[data-shipping-tab]").forEach((button) => { const active = button.dataset.shippingTab === tab; button.classList.toggle("is-active", active); button.setAttribute("aria-selected", String(active)); });
  root.querySelector("[data-shipping-orders-panel]").hidden = tab !== "orders";
  root.querySelector("[data-shipping-returns-panel]").hidden = tab !== "returns";
  root.querySelector("[data-shipping-shippers-panel]").hidden = tab !== "shippers";
  root.querySelector("[data-shipper-create]").hidden = tab !== "shippers" || !canManageShippers();
  root.querySelector("[data-shipping-list-title]").textContent = tab === "orders" ? "Danh sách đơn" : tab === "returns" ? "Luồng vận chuyển đổi trả" : "Tài khoản shipper";
  root.querySelector("[data-shipping-list-subtitle]").textContent = tab === "orders" ? "Phân công, theo dõi tiến trình, thu và đối soát COD." : tab === "returns" ? "Theo dõi nhận hàng hoàn và giao sản phẩm đổi cùng đội shipper." : "Tài khoản đăng nhập riêng, thông tin liên hệ và hiệu suất giao hàng.";
  root.querySelector("[name=search]").placeholder = tab === "orders" ? "Mã đơn, người nhận, số điện thoại..." : tab === "returns" ? "Mã yêu cầu, mã đơn, khách hàng, shipper..." : "Tên, email, điện thoại, biển số, khu vực...";
  if (tab === "orders") void loadOrders(root); else if (tab === "returns") void loadReturnTasks(root); else void loadShippers(root);
}

async function handleOrderAction(root, event) {
  const assign = event.target.closest("[data-assign-order]");
  if (assign) {
    const orderId = Number(assign.dataset.assignOrder);
    const order = state.orders.find((item) => Number(item.orderId) === orderId);
    const shippers = await loadAssignmentShippers(order);
    openAssignModal(root, orderId, shippers);
    return;
  }
  const detail = event.target.closest("[data-shipment-detail]");
  if (detail) { await openShipmentDetail(root, Number(detail.dataset.shipmentDetail)); return; }
  const reconcile = event.target.closest("[data-cod-reconcile]");
  if (reconcile) { await mutateAdmin(root, `/admin/shipping/shipments/${reconcile.dataset.codReconcile}/reconcile-cod`, "Đã đối soát khoản COD."); return; }
  const receive = event.target.closest("[data-receive-return]");
  if (receive) { openReturnConfirm(root, Number(receive.dataset.receiveReturn)); }
}

async function handleReturnTaskAction(root, event) {
  const detail = event.target.closest("[data-return-task-detail]");
  if (detail) await openReturnTaskDetail(root, Number(detail.dataset.returnTaskDetail));
}

function openAssignModal(root, orderId, availableShippers = state.assignmentShippers) {
  const activeShippers = (availableShippers.length ? availableShippers : state.shippers).filter((person) => person.status === "active");
  if (!activeShippers.length) { notifyError("Cần có tài khoản shipper đang hoạt động trước khi phân công."); setTab(root, "shippers"); return; }
  const order = state.orders.find((item) => Number(item.orderId) === orderId);
  const rankedShippers = rankShippersByArea(activeShippers, order?.shippingAddress);
  const recommended = rankedShippers.find((item) => item.score > 0);
  const currentShipper = activeShippers.find((person) => Number(person.id) === Number(order?.shipperId));
  const selectedShipperId = currentShipper?.id ?? recommended?.shipper.id ?? "";
  const recommendationMarkup = recommended
    ? `<div class="shipping-area-recommendation"><span class="shipping-area-recommendation-icon"><i class="fa-solid fa-location-dot"></i></span><span><strong>Gợi ý theo khu vực</strong><small>${escapeHtml(recommended.shipper.fullName)} · ${escapeHtml(recommended.matchedArea)} khớp với ${escapeHtml(recommended.matchedLocation)}</small></span><b>Phù hợp</b></div>`
    : `<div class="shipping-area-recommendation is-empty"><span class="shipping-area-recommendation-icon"><i class="fa-solid fa-map-location-dot"></i></span><span><strong>Chưa có khu vực trùng khớp</strong><small>Bạn có thể chọn shipper khác hoặc cập nhật khu vực phụ trách trong hồ sơ.</small></span></div>`;
  const host = root.querySelector("[data-shipping-modal]");
  host.innerHTML = `<div class="shipping-modal-backdrop" data-modal-backdrop><section class="shipping-modal" role="dialog" aria-modal="true"><header><div><p class="shipping-eyebrow">ASSIGN DELIVERY</p><h2>Phân công shipper</h2><small>Đơn ${escapeHtml(order?.orderCode || orderId)}</small></div><button type="button" data-modal-close>×</button></header><div class="shipping-assignment-destination"><div><small>KHU VỰC GIAO</small><strong>${escapeHtml(addressAreaText(order?.shippingAddress))}</strong></div><p>${escapeHtml(addressText(order?.shippingAddress))}</p></div>${recommendationMarkup}<form data-assign-form><input type="hidden" name="orderId" value="${orderId}"><label><span>Nhân viên giao hàng</span><select name="shipperId" required><option value="">Chọn nhân viên giao hàng</option>${rankedShippers.map(({ shipper, score }) => `<option value="${shipper.id}" ${String(shipper.id) === String(selectedShipperId) ? "selected" : ""}>${escapeHtml(shipper.fullName)}${shipper.serviceArea ? ` · ${escapeHtml(shipper.serviceArea)}` : ""}${score ? " · Khớp khu vực" : ""}${shipper.activeShipments ? ` · ${shipper.activeShipments} đơn đang giao` : ""}</option>`).join("")}</select></label><label><span>Ghi chú điều phối</span><textarea name="note" rows="3" maxlength="500" placeholder="Ghi chú cho nhân viên giao hàng (không bắt buộc)"></textarea></label><p data-modal-error></p><footer><button type="button" class="shipping-admin-secondary" data-modal-close>Đóng</button><button class="shipping-admin-primary" type="submit">Xác nhận phân công</button></footer></form></section></div>`;
  bindModalClose(root); host.querySelector("[data-assign-form]").addEventListener("submit", async (event) => {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); const button = form.querySelector('[type="submit"]'); button.disabled = true;
    try { await apiClient.post(`/admin/shipping/orders/${orderId}/assign`, { shipperId: Number(data.get("shipperId")), note: String(data.get("note") || "") }, { showLoading: false, showErrorToast: false }); closeModal(root); notifySuccess("Đã phân công shipper cho đơn hàng."); await Promise.all([loadOrders(root), loadDashboard(root)]); }
    catch (error) { form.querySelector("[data-modal-error]").textContent = error.message || "Không thể phân công shipper."; button.disabled = false; }
  });
}

async function openShipperForm(root, shipper = null) {
  const editing = Boolean(shipper); const host = root.querySelector("[data-shipping-modal]");
  const initialAreas = Array.isArray(shipper?.serviceAreas) ? shipper.serviceAreas : [];
  const legacyServiceArea = shipper?.serviceArea || "";
  host.innerHTML = `<div class="shipping-modal-backdrop" data-modal-backdrop><section class="shipping-modal" role="dialog" aria-modal="true"><header><span class="shipping-modal-icon"><i class="fa-solid fa-user-shield"></i></span><div><p class="shipping-eyebrow">SHIPPER ACCESS</p><h2>${editing ? "Quản lý tài khoản" : "Tạo tài khoản shipper"}</h2><small>Quyền truy cập chỉ giới hạn trong ứng dụng giao hàng.</small></div><button type="button" data-modal-close>×</button></header><form data-shipper-form><label><span>Họ và tên</span><input name="fullName" required maxlength="150" value="${escapeHtml(shipper?.fullName || "")}" placeholder="Tên nhân viên"></label><label><span>Email đăng nhập</span><input name="email" type="email" required value="${escapeHtml(shipper?.email || "")}" placeholder="shipper@nlstore.vn" ${editing ? "readonly" : ""}></label><label><span>Số điện thoại</span><input name="phone" value="${escapeHtml(shipper?.phone || "")}" placeholder="090..." autocomplete="tel"></label><label><span>Loại phương tiện</span><input name="vehicleType" value="${escapeHtml(shipper?.vehicleType || "")}" placeholder="Xe máy, xe tải..."></label><label><span>Biển số xe</span><input name="vehiclePlate" value="${escapeHtml(shipper?.vehiclePlate || "")}" placeholder="51A-123.45"></label><div class="shipping-service-area-picker" data-service-area-picker><div class="shipping-area-picker-loading"><i class="fa-solid fa-spinner fa-spin"></i> Đang tải danh mục tỉnh/thành và phường/xã...</div></div><input type="hidden" name="serviceArea" value="${escapeHtml(legacyServiceArea)}"><label class="shipping-field-wide"><span>${editing ? "Mật khẩu mới (để trống nếu giữ nguyên)" : "Mật khẩu tạm thời"}</span><input name="password" type="password" minlength="8" ${editing ? "" : "required"} autocomplete="new-password"></label>${editing ? `<label class="shipping-toggle"><input name="status" type="checkbox" ${shipper.status === "active" ? "checked" : ""}><span>Tài khoản đang hoạt động</span></label>` : ""}<p data-modal-error></p><footer><button class="shipping-admin-primary" type="submit" disabled>${editing ? "Lưu thay đổi" : "Tạo tài khoản"}</button></footer></form></section></div>`;
  bindModalClose(root, { closeOnBackdrop: false });
  const form = host.querySelector("[data-shipper-form]");
  const passwordInput = host.querySelector("[name=password]");
  const passwordWrap = document.createElement("span"); passwordWrap.className = "shipping-password-field";
  const passwordToggle = document.createElement("button"); passwordToggle.type = "button"; passwordToggle.className = "shipping-password-toggle";
  passwordToggle.setAttribute("aria-label", "Hiện mật khẩu"); passwordToggle.setAttribute("aria-pressed", "false");
  const passwordIcon = document.createElement("i"); passwordIcon.className = "fa-regular fa-eye"; passwordIcon.setAttribute("aria-hidden", "true");
  passwordToggle.append(passwordIcon); passwordInput.before(passwordWrap); passwordWrap.append(passwordInput, passwordToggle);
  const passwordActions = document.createElement("div"); passwordActions.className = "shipping-password-actions";
  passwordActions.innerHTML = '<button type="button" data-password-generate><i class="fa-solid fa-shuffle" aria-hidden="true"></i> Tạo mật khẩu riêng</button><button type="button" data-password-copy><i class="fa-regular fa-copy" aria-hidden="true"></i> Sao chép</button><small data-password-help></small>';
  passwordWrap.after(passwordActions);
  const passwordHelp = passwordActions.querySelector("[data-password-help]");
  const generatePassword = () => {
    try { passwordInput.value = generateShipperPassword(); passwordHelp.textContent = "Mật khẩu ngẫu nhiên chỉ hiển thị trong biểu mẫu này. Hãy sao chép trước khi lưu."; }
    catch (error) { passwordHelp.textContent = error.message; }
  };
  if (!editing) generatePassword();
  passwordActions.querySelector("[data-password-generate]").addEventListener("click", generatePassword);
  passwordActions.querySelector("[data-password-copy]").addEventListener("click", async () => {
    if (!passwordInput.value) { passwordHelp.textContent = "Hãy tạo mật khẩu trước khi sao chép."; return; }
    try { await navigator.clipboard.writeText(passwordInput.value); passwordHelp.textContent = "Đã sao chép. Hãy gửi riêng cho đúng nhân viên."; }
    catch { passwordHelp.textContent = "Không sao chép được trên trình duyệt này. Hãy hiện mật khẩu và lưu an toàn."; }
  });
  passwordToggle.addEventListener("click", () => {
    const showPassword = passwordInput.type === "password";
    passwordInput.type = showPassword ? "text" : "password";
    passwordToggle.setAttribute("aria-label", showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu");
    passwordToggle.setAttribute("aria-pressed", String(showPassword));
    passwordIcon.className = showPassword ? "fa-regular fa-eye-slash" : "fa-regular fa-eye";
  });

  let readServiceAreas = null;
  try {
    const { VIETNAM_ADMINISTRATIVE_2025 } = await import("../../assets/data/vietnam-administrative-2025.js");
    if (!form.isConnected) return;
    readServiceAreas = bindServiceAreaPicker(host.querySelector("[data-service-area-picker]"), VIETNAM_ADMINISTRATIVE_2025, initialAreas, legacyServiceArea, form.elements.serviceArea);
  } catch {
    if (!form.isConnected) return;
    host.querySelector("[data-service-area-picker]").innerHTML = '<p class="shipping-area-picker-error">Không tải được danh mục địa giới. Khu vực cũ của shipper vẫn được giữ nguyên.</p>';
  }

  if (!form.isConnected) return;
  form.querySelector('[type="submit"]').disabled = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault(); const data = new FormData(form); const payload = { fullName: data.get("fullName"), email: data.get("email"), phone: data.get("phone"), vehicleType: data.get("vehicleType"), vehiclePlate: data.get("vehiclePlate"), serviceArea: data.get("serviceArea"), password: data.get("password") };
    if (readServiceAreas) payload.serviceAreas = readServiceAreas();
    if (editing) payload.status = form.elements.status.checked ? "active" : "inactive";
    const button = form.querySelector('[type="submit"]'); button.disabled = true;
    try { if (editing) await apiClient.patch(`/admin/shipping/shippers/${shipper.id}`, payload, { showLoading: false, showErrorToast: false }); else await apiClient.post("/admin/shipping/shippers", payload, { showLoading: false, showErrorToast: false }); closeModal(root); notifySuccess(editing ? "Đã cập nhật tài khoản shipper." : "Đã tạo tài khoản shipper."); await Promise.all([loadShippers(root), loadDashboard(root), loadAssignmentShippers(null, true)]); }
    catch (error) { form.querySelector("[data-modal-error]").textContent = error.message || "Không thể lưu tài khoản shipper."; button.disabled = false; }
  });
}

async function openShipmentDetail(root, shipmentId) {
  try {
    const response = await apiClient.get(`/admin/shipping/shipments/${shipmentId}`, { showLoading: false, showErrorToast: false }); const data = response.data || {}; const shipment = data.shipment; const host = root.querySelector("[data-shipping-modal]");
    host.innerHTML = `<div class="shipping-modal-backdrop" data-modal-backdrop><section class="shipping-modal shipping-detail-modal" role="dialog" aria-modal="true"><header><div><p class="shipping-eyebrow">TRACKING TIMELINE</p><h2>Tiến trình giao hàng</h2><small>${escapeHtml(shipment.order_code || "")}</small></div><button type="button" data-modal-close>×</button></header><div class="shipping-detail-summary">${shipmentBadge(shipment.status)}<span>Dự kiến giao: ${shipment.estimated_delivery_date ? formatDate(shipment.estimated_delivery_date) : "Chưa cập nhật"}</span><span>Đã giao: ${Number(shipment.failed_attempts || 0)}/3 lần</span><span>${escapeHtml(shipment.customer_name || "")} · ${escapeHtml(shipment.customer_phone || "")}</span><span>${escapeHtml(addressText(shipment.shipping_address))}</span></div><ol class="shipping-event-timeline">${(data.events || []).map((event) => `<li><i></i><div><strong>${escapeHtml(eventLabel(event.event_type, event.next_status))}</strong><p>${escapeHtml(event.note || "Cập nhật trạng thái giao hàng")}</p><small>${escapeHtml(event.actor_name || "Hệ thống")} · ${formatDate(event.createdAt, true)}</small></div></li>`).join("") || "<li>Chưa có lịch sử.</li>"}</ol><footer><button type="button" class="shipping-admin-secondary" data-modal-close>Đóng</button></footer></section></div>`; bindModalClose(root);
  } catch (error) { notifyError(error.message || "Không thể tải tiến trình giao hàng."); }
}

async function openReturnTaskDetail(root, taskId) {
  try {
    const response = await apiClient.get(`/admin/shipping/return-tasks/${taskId}`, { showLoading: false, showErrorToast: false });
    const task = response.data?.task;
    if (!task) throw new Error("Không tìm thấy chặng vận chuyển đổi trả.");
    const host = root.querySelector("[data-shipping-modal]");
    const taskType = task.taskType === "pickup" ? "Nhận hàng hoàn" : "Giao sản phẩm đổi";
    host.innerHTML = `<div class="shipping-modal-backdrop" data-modal-backdrop><section class="shipping-modal shipping-return-task-modal" role="dialog" aria-modal="true"><header><div><p class="shipping-eyebrow">RETURN LOGISTICS · ${escapeHtml(task.requestCode)}</p><h2>${taskType}</h2><small>${task.taskType === "exchange_delivery" && task.parentOrderCode ? `Đơn gốc ${escapeHtml(task.parentOrderCode)} · ` : ""}${task.taskType === "exchange_delivery" ? "Đơn đổi" : "Đơn"} ${escapeHtml(task.orderCode)} · ${escapeHtml(task.requestType === "exchange" ? "Đổi sản phẩm" : "Trả hàng / hoàn tiền")}</small></div><button type="button" data-modal-close>×</button></header><div class="shipping-return-task-summary"><div><small>TIẾN TRÌNH</small>${returnTaskBadge(task.status)}</div><div><small>SHIPPER</small><strong>${escapeHtml(task.shipperName || "Chưa phân công")}</strong><span>${escapeHtml(task.shipperPhone || "")}</span></div><div><small>KHÁCH HÀNG</small><strong>${escapeHtml(task.customerName || "Khách hàng")}</strong><span>${escapeHtml(task.customerPhone || "")}</span></div><div class="shipping-return-task-summary__address"><small>ĐỊA CHỈ</small><strong>${escapeHtml(addressText(task.shippingAddress))}</strong></div></div>${task.taskType === "exchange_delivery" && task.replacementName ? `<p class="shipping-return-task-note"><strong>Sản phẩm đổi:</strong> ${escapeHtml(task.replacementName)}${task.replacementVariant ? ` · ${escapeHtml(task.replacementVariant)}` : ""} · Số lượng ${formatNumber(task.replacementQuantity)}</p>` : ""}${task.failureReason ? `<p class="shipping-return-task-failure"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ${escapeHtml(task.failureReason)}</p>` : ""}${task.customerNote ? `<p class="shipping-return-task-note">Ghi chú khách hàng: ${escapeHtml(task.customerNote)}</p>` : ""}${task.proofImageUrl ? `<a class="shipping-return-task-proof" href="${escapeHtml(task.proofImageUrl)}" target="_blank" rel="noopener"><i class="fa-regular fa-image" aria-hidden="true"></i> Xem ảnh bàn giao</a>` : ""}<section class="shipping-return-task-history"><h3><i class="fa-solid fa-route" aria-hidden="true"></i> Lịch sử chặng vận chuyển</h3><ol class="shipping-event-timeline">${(task.events || []).map((item) => `<li><i></i><div><strong>${escapeHtml(returnTaskEventLabel(item.type, item.status, task.taskType))}</strong><p>${escapeHtml(item.note || "Trạng thái được cập nhật.")}</p><small>${escapeHtml(item.actorName || "Hệ thống")} · ${formatDate(item.createdAt, true)}</small></div></li>`).join("") || "<li>Chưa có lịch sử vận chuyển.</li>"}</ol></section><footer><button type="button" class="shipping-admin-secondary" data-modal-close>Đóng</button></footer></section></div>`;
    bindModalClose(root);
  } catch (error) { notifyError(error.message || "Không thể tải tiến trình đổi trả."); }
}

function openReturnConfirm(root, shipmentId) {
  const host = root.querySelector("[data-shipping-modal]"); host.innerHTML = `<div class="shipping-modal-backdrop" data-modal-backdrop><section class="shipping-modal" role="dialog" aria-modal="true"><header><div><p class="shipping-eyebrow">WAREHOUSE RETURN</p><h2>Xác nhận đã nhận hàng hoàn?</h2></div><button type="button" data-modal-close>×</button></header><p class="shipping-return-warning"><i class="fa-solid fa-box-open"></i> Chỉ xác nhận sau khi kiện hàng đã được kiểm tra và thực sự về kho. Hệ thống sẽ cộng tồn đúng một lần.</p><p data-modal-error></p><footer><button class="shipping-admin-secondary" type="button" data-modal-close>Chưa nhận hàng</button><button class="shipping-admin-primary" type="button" data-return-confirm="${shipmentId}">Đã nhận đủ hàng</button></footer></section></div>`; bindModalClose(root);
  host.querySelector("[data-return-confirm]").addEventListener("click", async (event) => { const button = event.currentTarget; button.disabled = true; try { await apiClient.post(`/admin/shipping/shipments/${shipmentId}/receive-return`, {}, { showLoading: false, showErrorToast: false }); closeModal(root); notifySuccess("Đã nhận hàng hoàn và ghi biến động kho."); await Promise.all([loadOrders(root), loadDashboard(root)]); } catch (error) { host.querySelector("[data-modal-error]").textContent = error.message || "Không thể nhận hàng hoàn."; button.disabled = false; } });
}

async function mutateAdmin(root, path, message) { try { await apiClient.post(path, {}, { showLoading: false, showErrorToast: false }); notifySuccess(message); await Promise.all([loadOrders(root), loadDashboard(root)]); } catch (error) { notifyError(error.message || "Không thể hoàn tất thao tác."); } }
function bindModalClose(root, { closeOnBackdrop = true } = {}) {
  const host = root.querySelector("[data-shipping-modal]");
  host.querySelectorAll("[data-modal-close]").forEach((button) => button.addEventListener("click", () => closeModal(root)));
  if (closeOnBackdrop) {
    host.querySelectorAll("[data-modal-backdrop]").forEach((backdrop) => backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) closeModal(root);
    }));
  }
}
function closeModal(root) { const host = root?.querySelector("[data-shipping-modal]"); if (host) host.innerHTML = ""; }
function shipmentBadge(status) { const map = { unassigned: ["Chưa phân công","neutral"], assigned: ["Đã phân công","blue"], accepted: ["Đã nhận đơn","blue"], picked_up: ["Đã lấy hàng","violet"], in_transit: ["Đang giao","cyan"], delivered: ["Đã giao","green"], failed: ["Giao thất bại","red"], returned: ["Đã nhận hàng hoàn","amber"] }; map.returning = ["Đang hoàn về cửa hàng","amber"]; const [label,tone] = map[status] || [status || "Chưa phân công","neutral"]; return `<span class="shipping-status-badge is-${tone}"><i></i>${label}</span>`; }
function returnTaskBadge(status) { const map = { unassigned: ["Chờ phân công", "neutral"], assigned: ["Đã phân công", "blue"], accepted: ["Shipper đã nhận", "blue"], picked_up: ["Đã lấy hàng", "violet"], delivered: ["Đã bàn giao / giao xong", "green"], failed: ["Chưa thành công", "red"], returning: ["Đang hoàn về cửa hàng", "amber"], returned_to_store: ["Đã về cửa hàng", "amber"], returned: ["Đã tiếp nhận", "green"] }; const [label, tone] = map[status] || [status || "Chưa có trạng thái", "neutral"]; return `<span class="shipping-status-badge is-${tone}"><i></i>${label}</span>`; }
function shipmentMeta(order) { const eta = order.estimatedDeliveryDate ? `<small>Giao dự kiến ${formatDate(order.estimatedDeliveryDate)}</small>` : ""; const attempts = Number(order.failedAttempts) > 0 ? `<small>Đã giao ${Math.min(Number(order.failedAttempts), 3)}/3 lần</small>` : ""; return `${eta}${attempts}`; }
function codLabel(status) { return ({ pending: "Chờ thu", collected: "Đã thu · chờ đối soát", reconciled: "Đã đối soát", void: "Không phát sinh", not_required: "Không cần thu" })[status] || "Chờ thu"; }
function eventLabel(type, status) { return ({ assigned: "Đã phân công shipper", reassigned: "Đã đổi shipper", accepted: "Shipper nhận đơn", picked_up: "Đã lấy hàng", in_transit: "Đang giao", delivered: "Giao thành công", failed: "Giao thất bại", customer_cancelled: "Khách đã hủy trước khi lấy hàng", delivery_failed: "Đã quá hạn giao, đơn đang chờ kho nhận hoàn", cod_collected: "Đã xác nhận thu COD", cod_reconciled: "Đã đối soát COD", return_started: "Đơn bắt đầu hoàn về cửa hàng", return_received: "Kho xác nhận nhận hàng hoàn" })[type] || status || type; }
function returnTaskEventLabel(type, status, taskType) { return ({ ready_for_assignment: "Chặng giao đổi đã được tạo, chờ phân công", assigned: "Đã phân công shipper", accepted: "Shipper đã nhận nhiệm vụ", picked_up: "Shipper đã lấy hàng", delivered: taskType === "pickup" ? "Đã bàn giao hàng tại cửa hàng" : "Đã giao sản phẩm đổi cho khách", failed: "Chặng vận chuyển chưa thành công", returning: "Đang đưa sản phẩm đổi về cửa hàng", returned_to_store: "Đã bàn giao lại sản phẩm cho cửa hàng", returned: "Cửa hàng đã tiếp nhận sản phẩm đổi", proof_uploaded: "Shipper đã tải ảnh bàn giao", return_received: "Cửa hàng xác nhận nhận lại sản phẩm" })[type] || status || type; }
function addressAreaText(value) { const address = typeof value === "string" ? safeJson(value) : value || {}; return [address.wardName || address.ward_name || address.ward, address.districtName || address.district_name || address.district, address.provinceName || address.province_name || address.province || address.city].filter(Boolean).join(", ") || "Chưa xác định"; }
function serviceAreaSummary(shipper) {
  const areas = Array.isArray(shipper.serviceAreas) ? shipper.serviceAreas : [];
  if (!areas.length) return shipper.serviceArea || "Chưa khai báo";
  const provinceWide = areas.filter((area) => area.regionLevel === "province");
  const wardAreas = areas.filter((area) => area.regionLevel === "ward");
  const provinceNames = [...new Set(areas.map((area) => area.provinceName).filter(Boolean))];
  const summary = [];
  if (provinceWide.length) summary.push(`${provinceWide.length} tỉnh/thành phủ toàn vùng`);
  if (wardAreas.length) summary.push(`${wardAreas.length} phường/xã`);
  if (provinceNames.length) summary.push(provinceNames.slice(0, 2).join(", "));
  if (provinceNames.length > 2) summary.push(`+${provinceNames.length - 2} tỉnh/thành`);
  return summary.join(" · ") || shipper.serviceArea || "Chưa khai báo";
}

export function bindServiceAreaPicker(host, provinces, initialAreas, legacyServiceArea, legacyInput) {
  const provinceByCode = new Map(provinces.map((province) => [String(province.code), province]));
  const wardByCode = new Map();
  for (const province of provinces) for (const ward of province.wards || []) wardByCode.set(String(ward.code), { province, ward });
  const selected = new Map();
  for (const area of initialAreas) {
    const level = area.regionLevel || area.region_level;
    const regionCode = String(area.regionCode || area.region_code || "");
    const provinceCode = String(area.provinceCode || area.province_code || "");
    if (level === "province") {
      const province = provinceByCode.get(regionCode);
      if (province) selected.set(`province:${regionCode}`, { regionLevel: "province", regionCode, provinceCode: regionCode, regionName: province.name, provinceName: province.name });
    } else if (level === "ward") {
      const found = wardByCode.get(regionCode);
      if (found && String(found.province.code) === provinceCode && !selected.has(`province:${provinceCode}`)) selected.set(`ward:${regionCode}`, { regionLevel: "ward", regionCode, provinceCode, regionName: found.ward.name, provinceName: found.province.name });
    }
  }

  host.innerHTML = `<div class="shipping-area-picker-heading"><span><strong>Khu vực phụ trách</strong><small>Chọn toàn tỉnh/thành hoặc từng phường/xã.</small></span><b data-area-count>0 khu vực</b></div><div class="shipping-area-picker-controls"><label><span>Tỉnh/thành</span><select data-area-province>${provinces.map((province) => `<option value="${escapeHtml(province.code)}">${escapeHtml(province.name)}</option>`).join("")}</select></label><button type="button" class="shipping-admin-secondary" data-area-toggle-province>Chọn toàn tỉnh/thành</button></div><label class="shipping-area-search"><span>Tìm phường/xã</span><input type="search" data-area-search placeholder="Nhập tên phường hoặc xã..."></label><div class="shipping-area-ward-list" data-area-ward-list></div><div class="shipping-area-selected" data-area-selected></div>${legacyServiceArea && !initialAreas.length ? `<p class="shipping-area-legacy-note">Khu vực cũ đang được giữ: <strong>${escapeHtml(legacyServiceArea)}</strong>. Chọn khu vực trong danh mục để chuyển sang quản lý chính xác.</p>` : ""}`;
  const provinceSelect = host.querySelector("[data-area-province]");
  const searchInput = host.querySelector("[data-area-search]");
  const wardList = host.querySelector("[data-area-ward-list]");
  const selectedList = host.querySelector("[data-area-selected]");
  let changed = false;

  function updateLegacyArea() {
    if (!changed) return;
    const names = [...new Set([...selected.values()].map((area) => area.provinceName).filter(Boolean))];
    legacyInput.value = names.join(", ").slice(0, 255);
  }

  function render() {
    const province = provinceByCode.get(String(provinceSelect.value)) || provinces[0];
    if (!province) return;
    const provinceKey = `province:${province.code}`;
    const provinceSelected = selected.has(provinceKey);
    const toggleButton = host.querySelector("[data-area-toggle-province]");
    toggleButton.textContent = provinceSelected ? "Bỏ chọn toàn tỉnh/thành" : "Chọn toàn tỉnh/thành";
    toggleButton.classList.toggle("is-selected", provinceSelected);

    const query = normalizeAreaSearch(searchInput.value);
    const matchingWards = (province.wards || []).filter((ward) => !query || normalizeAreaSearch(ward.name).includes(query));
    const visibleWards = matchingWards.slice(0, 60);
    wardList.innerHTML = visibleWards.length
      ? visibleWards.map((ward) => {
        const key = `ward:${ward.code}`;
        const isCoveredByProvince = provinceSelected;
        const checked = isCoveredByProvince || selected.has(key);
        return `<label class="shipping-area-ward-option"><input type="checkbox" data-area-ward="${escapeHtml(ward.code)}" ${checked ? "checked" : ""} ${isCoveredByProvince ? "disabled" : ""}><span>${escapeHtml(ward.name)}</span>${isCoveredByProvince ? "<small>Được phủ bởi tỉnh/thành</small>" : ""}</label>`;
      }).join("")
      : '<p class="shipping-area-empty">Không tìm thấy phường/xã phù hợp.</p>';
    if (matchingWards.length > visibleWards.length) wardList.insertAdjacentHTML("beforeend", `<p class="shipping-area-limit">Đang hiển thị 60/${matchingWards.length}. Hãy nhập thêm tên để thu hẹp kết quả.</p>`);

    const count = selected.size;
    host.querySelector("[data-area-count]").textContent = `${formatNumber(count)} khu vực đã chọn`;
    const chosen = [...selected.entries()];
    selectedList.innerHTML = chosen.length
      ? `<div class="shipping-area-chip-list">${chosen.slice(0, 10).map(([key, area]) => `<span class="shipping-area-chip">${escapeHtml(area.regionName)}${area.regionLevel === "province" ? " · Toàn tỉnh" : ` · ${escapeHtml(area.provinceName)}`}<button type="button" data-area-remove="${escapeHtml(key)}" aria-label="Bỏ ${escapeHtml(area.regionName)}">×</button></span>`).join("")}${chosen.length > 10 ? `<small>+${formatNumber(chosen.length - 10)} khu vực khác</small>` : ""}</div>`
      : '<p class="shipping-area-empty">Chưa chọn khu vực phụ trách.</p>';
    updateLegacyArea();
  }

  provinceSelect.addEventListener("change", render);
  searchInput.addEventListener("input", render);
  host.querySelector("[data-area-toggle-province]").addEventListener("click", () => {
    const province = provinceByCode.get(String(provinceSelect.value));
    if (!province) return;
    const key = `province:${province.code}`;
    if (selected.has(key)) selected.delete(key);
    else {
      for (const [areaKey, area] of selected) if (area.regionLevel === "ward" && area.provinceCode === String(province.code)) selected.delete(areaKey);
      selected.set(key, { regionLevel: "province", regionCode: String(province.code), provinceCode: String(province.code), regionName: province.name, provinceName: province.name });
    }
    changed = true; render();
  });
  wardList.addEventListener("change", (event) => {
    const checkbox = event.target.closest("[data-area-ward]");
    if (!checkbox) return;
    const province = provinceByCode.get(String(provinceSelect.value));
    const ward = province?.wards?.find((item) => String(item.code) === String(checkbox.dataset.areaWard));
    if (!province || !ward) return;
    const key = `ward:${ward.code}`;
    if (checkbox.checked) selected.set(key, { regionLevel: "ward", regionCode: String(ward.code), provinceCode: String(province.code), regionName: ward.name, provinceName: province.name });
    else selected.delete(key);
    changed = true; render();
  });
  selectedList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-area-remove]");
    if (!button) return;
    selected.delete(button.dataset.areaRemove); changed = true; render();
  });
  render();
  return () => [...selected.values()];
}

function normalizeAreaSearch(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/đ/g, "d").trim();
}
function addressText(value) { const address = typeof value === "string" ? safeJson(value) : value || {}; return [address.fullAddress, address.detailAddress || address.detail_address, address.wardName || address.ward_name, address.provinceName || address.province_name, address.city].filter(Boolean).join(", ") || "Chưa có địa chỉ"; }
function safeJson(value) { try { return JSON.parse(value); } catch { return {}; } }
function parseShippingAddress(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string") return {};
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === "object" ? parsed : {}; } catch { return {}; }
}
function regionCode(value) { const code = String(value || "").trim(); return /^\d{1,16}$/.test(code) ? code : ""; }
function formatNumber(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function formatCurrency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function formatDate(value, time = false) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", time ? { dateStyle: "short", timeStyle: "short" } : { day: "2-digit", month: "short", year: "numeric" }).format(date); }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
