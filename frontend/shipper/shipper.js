import { getCsrfToken } from "../assets/js/csrf-token.js?v=20261202-csrf-v1";

const API = globalThis.FASHION_API_BASE_URL || "https://nl-store.onrender.com/api/v1";
const TOKEN_KEY = "nl_shipper_access_token_v1";
const USER_KEY = "nl_shipper_user_v1";
const state = { token: localStorage.getItem(TOKEN_KEY) || "", user: readUser(), jobs: [], returnTasks: [], filter: "all", busy: false };
const app = document.querySelector("[data-shipper-app]");

init();

async function init() {
  bindGlobalEvents();
  if (!state.token) {
    try { await refreshSession(); } catch { showLogin(); return; }
  }
  if (state.token) { showWorkspace(); void loadWorkspace(); }
  else showLogin();
}

function bindGlobalEvents() {
  app.querySelector("[data-login-form]").addEventListener("submit", (event) => void login(event));
  app.querySelector("[data-password-toggle]").addEventListener("click", (event) => {
    const input = app.querySelector('[name="password"]'); input.type = input.type === "password" ? "text" : "password";
    event.currentTarget.innerHTML = `<i class="fa-regular ${input.type === "password" ? "fa-eye" : "fa-eye-slash"}"></i>`;
  });
  app.querySelector("[data-logout]").addEventListener("click", () => void logout());
  app.querySelector("[data-refresh]").addEventListener("click", () => void loadWorkspace());
  app.querySelector("[data-return-refresh]").addEventListener("click", () => void loadWorkspace());
  app.querySelectorAll("[data-job-filter]").forEach((button) => button.addEventListener("click", () => {
    state.filter = button.dataset.jobFilter;
    app.querySelectorAll("[data-job-filter]").forEach((item) => item.classList.toggle("is-active", item === button));
    renderJobs();
  }));
  app.querySelector("[data-shipper-jobs]").addEventListener("click", (event) => void handleJobAction(event));
  app.querySelector("[data-shipper-returns]").addEventListener("click", (event) => void handleReturnAction(event));
  app.querySelector("[data-shipper-returns]").addEventListener("change", (event) => { const input = event.target.closest("[data-return-proof]"); if (input?.files?.[0]) void uploadReturnProof(input.dataset.returnProof, input.files[0]); });
}

async function login(event) {
  event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('[type="submit"]'); const data = new FormData(form);
  button.disabled = true; button.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Đang xác thực…';
  try {
    const response = await request("/shipper/auth/login", { method: "POST", data: { identifier: data.get("identifier"), password: data.get("password") }, useAuth: false, useRefresh: false });
    state.token = response.data?.accessToken || ""; state.user = response.data?.user || null;
    if (!state.token || state.user?.role !== "SHIPPER") throw new Error("Tài khoản này không có quyền đăng nhập cổng giao hàng.");
    saveSession(); showWorkspace(); await loadWorkspace();
  } catch (error) { form.querySelector("[data-login-error]").textContent = error.message || "Không thể đăng nhập."; }
  finally { button.disabled = false; button.innerHTML = '<i class="fa-solid fa-arrow-right-to-bracket"></i> Đăng nhập'; }
}

async function loadWorkspace() {
  if (state.busy) return; state.busy = true;
  const refresh = app.querySelector("[data-refresh]"); refresh?.classList.add("is-loading");
  try {
    const [dashboard, shipments, returnTasks] = await Promise.all([
      api("/shipper/dashboard"), api("/shipper/shipments", { params: { page: 1, limit: 100 } }), api("/shipper/returns")
    ]);
    const stats = dashboard.data?.stats || {};
    setStat("active", stats.active || 0); setStat("delivered", stats.delivered || 0); setStat("codPendingAmount", currency(stats.codPendingAmount || 0));
    app.querySelector("[data-shipper-cod-count]").innerHTML = `<i class="fa-solid fa-wallet"></i> ${number(stats.codPendingCount || 0)} khoản cần bàn giao`;
    state.jobs = shipments.data?.items || [];
    state.returnTasks = returnTasks.data?.tasks || [];
    renderJobs();
    renderReturnTasks();
  } catch (error) {
    if (error.status === 401 || error.status === 403) { clearSession(); showLogin(); }
    else app.querySelector("[data-shipper-jobs]").innerHTML = `<article class="shipper-list-empty is-error">${escape(error.message || "Không thể tải đơn giao.")} <button type="button" data-refresh>Thử lại</button></article>`;
  } finally { state.busy = false; refresh?.classList.remove("is-loading"); }
}

function renderJobs() {
  const target = app.querySelector("[data-shipper-jobs]");
  const activeStatuses = new Set(["assigned", "accepted", "picked_up", "in_transit", "failed", "returning"]);
  const visible = state.jobs.filter((job) => state.filter === "all" || (state.filter === "active" ? activeStatuses.has(job.status) : ["delivered", "returned"].includes(job.status)));
  for (const [key, count] of Object.entries({ all: state.jobs.length, active: state.jobs.filter((job) => activeStatuses.has(job.status)).length, done: state.jobs.filter((job) => ["delivered", "returned"].includes(job.status)).length })) app.querySelector(`[data-job-count="${key}"]`).textContent = String(count);
  if (!visible.length) { target.innerHTML = `<article class="shipper-list-empty"><span><i class="fa-solid fa-route"></i></span><strong>${state.filter === "active" ? "Bạn đã hoàn tất các chuyến đang xử lý" : "Chưa có đơn trong danh sách này"}</strong><small>Đơn mới được phân công sẽ tự xuất hiện tại đây.</small></article>`; return; }
  target.innerHTML = visible.map(renderJob).join("");
  target.querySelectorAll("[data-cod-form]").forEach((form) => {
    const job = visible.find((item) => Number(item.id) === Number(form.dataset.codForm));
    const amountInput = form.elements.amount;
    const expectedAmount = Number(job?.codExpected);
    if (amountInput && Number.isFinite(expectedAmount) && expectedAmount > 0) amountInput.value = String(expectedAmount);
  });
  target.querySelectorAll("[data-job-card]").forEach((card) => {
    card.insertAdjacentHTML("beforeend", `<button class="shipper-history-toggle" type="button" data-history-toggle="${escape(card.dataset.jobCard)}"><i class="fa-solid fa-clock-rotate-left"></i><span>Xem lịch sử chuyến giao</span><i class="fa-solid fa-chevron-down"></i></button><div class="shipper-history-panel" data-history-panel="${escape(card.dataset.jobCard)}" hidden></div>`);
  });
}

function renderJob(job) {
  const address = addressText(job.shippingAddress); const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  const status = job.status;
  const steps = {
    assigned: `<button class="shipper-button is-primary" data-job-status="accepted" data-job-id="${job.id}"><i class="fa-solid fa-hand"></i> Nhận đơn giao</button>`,
    accepted: `<button class="shipper-button is-primary" data-job-status="picked_up" data-job-id="${job.id}"><i class="fa-solid fa-box"></i> Đã nhận hàng</button>`,
    picked_up: `<button class="shipper-button is-primary" data-job-status="in_transit" data-job-id="${job.id}"><i class="fa-solid fa-route"></i> Bắt đầu giao</button>`,
    in_transit: `<button class="shipper-button is-primary" data-job-status="delivered" data-job-id="${job.id}"><i class="fa-solid fa-circle-check"></i> Giao thành công</button><button class="shipper-button is-danger" data-open-failure="${job.id}"><i class="fa-solid fa-triangle-exclamation"></i> Giao thất bại</button>`,
    failed: `<button class="shipper-button is-primary" data-job-status="in_transit" data-job-id="${job.id}"><i class="fa-solid fa-rotate-right"></i> Thử giao lại</button>`
  };
  const codAction = job.codExpected > 0 && status === "delivered" && ["pending", "collected"].includes(job.codStatus)
    ? job.codStatus === "collected" ? `<div class="shipper-cod-confirmed"><i class="fa-solid fa-circle-check"></i><span>Đã ghi nhận thu ${currency(job.codCollected)} · Chờ cửa hàng đối soát</span></div>` : `<form class="shipper-cod-form" data-cod-form="${job.id}"><strong><i class="fa-solid fa-wallet"></i> Thu hộ COD · ${currency(job.codExpected)}</strong><label>Số tiền thực thu<input name="amount" type="number" min="0" step="1" value="${Number(job.codExpected)}" required inputmode="numeric" autocomplete="off"></label><button class="shipper-button is-cod" type="submit"><i class="fa-solid fa-check"></i> Xác nhận đã thu tiền</button></form>`
    : job.codExpected > 0 ? `<div class="shipper-cod-info"><i class="fa-solid fa-wallet"></i><span>COD cần thu: <strong>${currency(job.codExpected)}</strong></span><small>${job.codStatus === "void" ? "Không phát sinh tiền COD" : job.codStatus === "reconciled" ? "Đã đối soát" : "Chỉ xác nhận sau khi thực thu"}</small></div>` : "";
  const completionMessage = status === "delivered" && job.codStatus === "collected"
    ? "Đã giao khách · COD chờ cửa hàng đối soát"
    : "Chuyến giao đã hoàn tất";
  return `<article class="shipper-job-card" data-job-card="${job.id}"><header><div><span class="shipper-order-label">MÃ ĐƠN</span><h3>${escape(job.orderCode || `#${job.orderId}`)}</h3></div><span class="shipper-status is-${escape(status)}"><i></i>${statusLabel(status)}</span></header><div class="shipper-job-recipient"><span class="shipper-recipient-avatar">${escape((job.customerName || "K").trim().slice(0,1).toUpperCase())}</span><div><small>NGƯỜI NHẬN</small><strong>${escape(job.customerName || "Khách hàng")}</strong></div><a class="shipper-call-button" href="tel:${escape(job.customerPhone || "")}" aria-label="Gọi người nhận"><i class="fa-solid fa-phone"></i><span>Gọi</span></a></div><div class="shipper-job-address"><i class="fa-solid fa-location-dot"></i><div><small>ĐỊA CHỈ GIAO HÀNG</small><strong>${escape(address)}</strong></div></div><a class="shipper-map-link" href="${mapUrl}" target="_blank" rel="noopener"><i class="fa-solid fa-diamond-turn-right"></i> Mở chỉ đường Google Maps <i class="fa-solid fa-arrow-up-right-from-square"></i></a><div class="shipper-job-meta"><span><small>Giá trị đơn</small><strong>${currency(job.grandTotal)}</strong></span><span><small>Thanh toán</small><strong>${job.paymentMethod === "cod" ? "Thanh toán COD" : job.paymentStatus === "paid" ? "Đã thanh toán online" : "Chưa thanh toán"}</strong></span><span><small>Cập nhật</small><strong>${formatDate(job.updatedAt)}</strong></span></div>${job.estimatedDeliveryDate ? `<div class="shipper-delivery-promise"><i class="fa-regular fa-calendar-check"></i><span>Dự kiến giao ${formatDate(job.estimatedDeliveryDate)} · ${Number(job.estimatedDeliveryDays || 0)} ngày làm việc</span></div>` : ""}${Number(job.failedAttempts) > 0 ? `<div class="shipper-delivery-attempts"><i class="fa-solid fa-rotate"></i> Đã giao ${Math.min(Number(job.failedAttempts), 3)}/3 lần</div>` : ""}${job.proofImageUrl ? `<a class="shipper-proof-preview" href="${escape(job.proofImageUrl)}" target="_blank" rel="noopener"><i class="fa-regular fa-image"></i> Xem ảnh xác nhận đã tải lên</a>` : ""}<details class="shipper-proof"><summary><i class="fa-solid fa-camera"></i> Ảnh xác nhận giao hàng <small>(không bắt buộc)</small></summary><label class="shipper-file-pick"><input type="file" accept="image/jpeg,image/png,image/webp" data-proof-file="${job.id}"><span><i class="fa-solid fa-cloud-arrow-up"></i> Chụp hoặc chọn ảnh</span></label><small>JPEG, PNG hoặc WEBP · tối đa 5 MB</small></details>${codAction}${status === "in_transit" ? `<div class="shipper-failure-panel" data-failure-panel="${job.id}" hidden><label>Lý do giao thất bại<textarea rows="2" maxlength="500" minlength="5" placeholder="Ví dụ: Khách hẹn giao lại vào ngày mai"></textarea></label><button class="shipper-button is-danger" type="button" data-submit-failure="${job.id}">Lưu kết quả thất bại</button></div>` : ""}<footer class="shipper-job-actions">${steps[status] || (status === "delivered" ? `<span class="shipper-complete-message"><i class="fa-solid fa-circle-check"></i> ${escape(completionMessage)}</span>` : status === "returning" ? '<span class="shipper-complete-message"><i class="fa-solid fa-arrow-rotate-left"></i> Đơn đang được hoàn về cửa hàng</span>' : status === "returned" ? '<span class="shipper-complete-message"><i class="fa-solid fa-box-open"></i> Hàng đã được cửa hàng nhận lại</span>' : "")}</footer></article>`;
}

function renderReturnTasks() {
  const target = app.querySelector("[data-shipper-returns]");
  if (!state.returnTasks.length) {
    target.innerHTML = '<article class="shipper-list-empty"><span><i class="fa-solid fa-arrow-rotate-left"></i></span><strong>Chưa có nhiệm vụ đổi trả</strong><small>Nhiệm vụ được phân công sẽ hiển thị tại đây.</small></article>';
    return;
  }
  target.innerHTML = state.returnTasks.map((task) => {
    const exchange = task.taskType === "exchange_delivery";
    const address = addressText(task.shippingAddress);
    const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
    let actions = "";
    if (task.status === "assigned") actions = `<button class="shipper-button is-primary" data-return-status="accepted" data-return-id="${task.id}"><i class="fa-solid fa-hand"></i> Nhận nhiệm vụ</button>`;
    else if (task.status === "accepted") actions = `<button class="shipper-button is-primary" data-return-status="picked_up" data-return-id="${task.id}"><i class="fa-solid fa-box"></i> ${exchange ? "Nhận hàng từ kho" : "Đã nhận hàng hoàn"}</button><button class="shipper-button is-danger" data-return-status="failed" data-return-id="${task.id}">Không thể thực hiện</button>`;
    else if (task.status === "picked_up" && exchange) actions = `<button class="shipper-button is-primary" data-return-status="delivered" data-return-id="${task.id}"><i class="fa-solid fa-circle-check"></i> Giao hàng đổi thành công</button><button class="shipper-button is-danger" data-return-status="failed" data-return-id="${task.id}">Giao không thành công</button>`;
    else if (task.status === "picked_up") actions = `<button class="shipper-button is-primary" data-return-status="delivered" data-return-id="${task.id}"><i class="fa-solid fa-warehouse"></i> Bàn giao tại cửa hàng</button>`;
    else if (task.status === "failed" && exchange && task.inventoryIssuedAt) actions = `<button class="shipper-button is-primary" data-return-status="returning" data-return-id="${task.id}">Mang hàng về cửa hàng</button>`;
    else if (task.status === "returning") actions = `<button class="shipper-button is-primary" data-return-status="returned_to_store" data-return-id="${task.id}">Bàn giao lại cho cửa hàng</button>`;
    else actions = `<span class="shipper-complete-message"><i class="fa-solid fa-circle-check"></i> ${task.status === "delivered" ? (exchange ? "Đã giao hàng đổi" : "Đã bàn giao hàng hoàn") : task.status === "returned" ? "Cửa hàng đã nhận lại hàng đổi" : task.status === "failed" ? "Đã ghi nhận nhiệm vụ thất bại" : "Đang chờ xử lý"}</span>`;
    const items = (task.items || []).map((item) => `<div><strong>${escape(item.productName)}</strong><small>${escape([item.size, item.color].filter(Boolean).join(" · ") || item.productSku || "")} · ${Number(item.quantityReceived || item.quantityApproved || item.quantityRequested)} sản phẩm</small>${exchange && item.replacementName ? `<small>Đổi sang: ${escape([item.replacementName, item.replacementSize, item.replacementColor].filter(Boolean).join(" · "))}</small>` : ""}</div>`).join("");
    return `<article class="shipper-job-card shipper-return-card"><header><div><span class="shipper-order-label">${exchange ? "GIAO SẢN PHẨM ĐỔI" : "NHẬN HÀNG ĐỔI TRẢ"}</span><h3>${escape(task.requestCode || "Yêu cầu đổi trả")}</h3><small>${escape(task.orderCode || "")}</small></div><span class="shipper-status is-${escape(task.status)}"><i></i>${escape(returnTaskStatus(task.status))}</span></header><div class="shipper-job-recipient"><span class="shipper-recipient-avatar">${escape((task.customerName || "K").trim().slice(0, 1).toUpperCase())}</span><div><small>KHÁCH HÀNG</small><strong>${escape(task.customerName || "Khách hàng")}</strong></div><a class="shipper-call-button" href="tel:${escape(task.customerPhone || "")}"><i class="fa-solid fa-phone"></i><span>Gọi</span></a></div><div class="shipper-job-address"><i class="fa-solid fa-location-dot"></i><div><small>ĐỊA CHỈ ${exchange ? "GIAO" : "NHẬN HÀNG"}</small><strong>${escape(address)}</strong></div></div><a class="shipper-map-link" href="${mapUrl}" target="_blank" rel="noopener"><i class="fa-solid fa-diamond-turn-right"></i> Mở Google Maps</a><div class="shipper-return-items">${items}</div>${task.failureReason ? `<p class="shipper-return-reason">${escape(task.failureReason)}</p>` : ""}${task.proofImageUrl ? `<a class="shipper-proof-preview" href="${escape(task.proofImageUrl)}" target="_blank" rel="noopener"><i class="fa-regular fa-image"></i> Xem ảnh bàn giao</a>` : ""}<details class="shipper-proof"><summary><i class="fa-solid fa-camera"></i> Ảnh bàn giao <small>(bắt buộc khi xác nhận)</small></summary><label class="shipper-file-pick"><input type="file" accept="image/jpeg,image/png,image/webp" data-return-proof="${task.id}"><span><i class="fa-solid fa-cloud-arrow-up"></i> Chụp hoặc chọn ảnh</span></label><small>JPEG, PNG hoặc WEBP · tối đa 5 MB</small></details><footer class="shipper-job-actions">${actions}</footer></article>`;
  }).join("");
}

function returnTaskStatus(status) { return ({ assigned: "Được phân công", accepted: "Đã nhận nhiệm vụ", picked_up: "Đã nhận hàng", failed: "Thất bại", returning: "Đang mang về kho", returned_to_store: "Đã bàn giao lại", returned: "Kho đã nhận", delivered: "Hoàn tất" })[status] || status; }

async function handleReturnAction(event) {
  const button = event.target.closest("[data-return-status]");
  if (!button) return;
  const taskId = button.dataset.returnId;
  const status = button.dataset.returnStatus;
  let reason = "";
  if (status === "failed") {
    reason = window.prompt("Nhập lý do không thể thực hiện (tối thiểu 5 ký tự):", "")?.trim() || "";
    if (reason.length < 5) return;
  }
  if (["delivered", "returned_to_store"].includes(status)) {
    const task = state.returnTasks.find((item) => String(item.id) === String(taskId));
    if (!task?.proofImageUrl) { toast("Hãy tải ảnh bằng chứng trước khi xác nhận bàn giao.", "error"); return; }
  }
  button.disabled = true;
  try {
    await api(`/shipper/returns/${taskId}/status`, { method: "PATCH", data: { status, reason } });
    toast("Đã cập nhật nhiệm vụ đổi trả.");
    await loadWorkspace();
  } catch (error) { toast(error.message || "Không thể cập nhật nhiệm vụ.", "error"); button.disabled = false; }
}

async function uploadReturnProof(taskId, file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) { toast("Chọn ảnh JPEG, PNG hoặc WEBP tối đa 5 MB.", "error"); return; }
  const formData = new FormData(); formData.append("image", file);
  try { await api(`/shipper/returns/${taskId}/proof`, { method: "POST", formData }); toast("Đã tải ảnh bàn giao lên."); await loadWorkspace(); }
  catch (error) { toast(error.message || "Không thể tải ảnh.", "error"); }
}

async function toggleShipmentHistory(trigger) {
  const panel = app.querySelector(`[data-history-panel="${trigger.dataset.historyToggle}"]`);
  if (!panel) return;
  if (!panel.hidden) { panel.hidden = true; trigger.classList.remove("is-open"); return; }
  panel.hidden = false; trigger.classList.add("is-open");
  if (panel.dataset.loaded === "true") return;
  panel.innerHTML = `<p class="shipper-history-loading"><i class="fa-solid fa-circle-notch fa-spin"></i> Đang tải lịch sử…</p>`;
  try {
    const response = await api(`/shipper/shipments/${trigger.dataset.historyToggle}`);
    const events = response.data?.events || [];
    panel.innerHTML = events.length ? `<ol>${events.map((event) => `<li><span class="shipper-history-dot"></span><div><strong>${escape(shipmentEventLabel(event.type, event.next_status))}</strong><time>${formatDate(event.createdAt)}</time>${event.note ? `<p>${escape(event.note)}</p>` : ""}${event.metadata?.proofImageUrl ? `<a href="${escape(event.metadata.proofImageUrl)}" target="_blank" rel="noopener">Xem ảnh xác nhận</a>` : ""}</div></li>`).join("")}</ol>` : `<p class="shipper-history-loading">Chưa có sự kiện vận chuyển.</p>`;
    panel.dataset.loaded = "true";
  } catch (error) { panel.innerHTML = `<p class="shipper-history-error">${escape(error.message || "Không tải được lịch sử.")}</p>`; }
}

function shipmentEventLabel(type, status) {
  return ({ assigned: "Đã phân công", reassigned: "Đã đổi nhân viên giao hàng", accepted: "Shipper nhận đơn", picked_up: "Đã nhận hàng", in_transit: "Bắt đầu giao", delivered: "Giao thành công", failed: "Giao thất bại", returning: "Đang hoàn về cửa hàng", returned: "Kho nhận hàng hoàn", return_started: "Bắt đầu hoàn về cửa hàng", return_received: "Xác nhận nhận hàng hoàn", cod_collected: "Đã thu COD", cod_reconciled: "Đã đối soát COD", proof_uploaded: "Tải ảnh xác nhận" })[type] || statusLabel(status || type);
}

async function handleJobAction(event) {
  if (event.target.closest("[data-refresh]")) { await loadWorkspace(); return; }
  const historyTrigger = event.target.closest("[data-history-toggle]");
  if (historyTrigger) { await toggleShipmentHistory(historyTrigger); return; }
  const button = event.target.closest("[data-job-status]");
  if (button) { await updateStatus(button.dataset.jobId, button.dataset.jobStatus, button); return; }
  const failure = event.target.closest("[data-open-failure]");
  if (failure) { const panel = app.querySelector(`[data-failure-panel="${failure.dataset.openFailure}"]`); if (panel) panel.hidden = false; return; }
  const failedSubmit = event.target.closest("[data-submit-failure]");
  if (failedSubmit) { const panel = app.querySelector(`[data-failure-panel="${failedSubmit.dataset.submitFailure}"]`); const reason = panel.querySelector("textarea").value.trim(); if (reason.length < 5) { toast("Vui lòng ghi rõ lý do để cửa hàng hỗ trợ khách.", "error"); return; } await updateStatus(failedSubmit.dataset.submitFailure, "failed", failedSubmit, { reason }); return; }
  const cod = event.target.closest("[data-cod-form]");
  if (cod && event.type === "submit") { event.preventDefault(); const data = new FormData(cod); const buttonEl = cod.querySelector('[type="submit"]'); buttonEl.disabled = true; try { await api(`/shipper/shipments/${cod.dataset.codForm}/cod`, { method: "POST", data: { amount: Number(data.get("amount")) } }); toast("Đã ghi nhận số tiền COD bạn vừa thu."); await loadWorkspace(); } catch (error) { toast(error.message || "Không thể ghi nhận COD.", "error"); buttonEl.disabled = false; } }
}

async function updateStatus(id, status, button, extra = {}) {
  button.disabled = true;
  try { await api(`/shipper/shipments/${id}/status`, { method: "PATCH", data: { status, ...extra } }); toast(status === "delivered" ? "Đã ghi nhận giao hàng thành công. COD vẫn cần xác nhận riêng." : `Đã cập nhật: ${statusLabel(status)}.`); await loadWorkspace(); }
  catch (error) { toast(error.message || "Không thể cập nhật chuyến giao.", "error"); button.disabled = false; }
}

app.querySelector("[data-shipper-jobs]").addEventListener("submit", (event) => { if (event.target.matches("[data-cod-form]")) void handleJobAction(event); });
app.querySelector("[data-shipper-jobs]").addEventListener("change", (event) => { const input = event.target.closest("[data-proof-file]"); if (input?.files?.[0]) void uploadProof(input.dataset.proofFile, input.files[0]); });

async function uploadProof(shipmentId, file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) { toast("Chọn ảnh JPEG, PNG hoặc WEBP tối đa 5 MB.", "error"); return; }
  const formData = new FormData(); formData.append("image", file);
  try { await api(`/shipper/shipments/${shipmentId}/proof`, { method: "POST", formData }); toast("Đã tải ảnh xác nhận lên."); await loadWorkspace(); }
  catch (error) { toast(error.message || "Không thể tải ảnh. Hãy thử lại sau.", "error"); }
}

async function logout() {
  try { await request("/shipper/auth/logout", { method: "POST", data: {}, useAuth: false, useRefresh: false }); } catch { /* Clear the local shipper session even when offline. */ }
  clearSession(); showLogin(); toast("Bạn đã đăng xuất.");
}

async function refreshSession() {
  const response = await request("/shipper/auth/refresh", { method: "POST", data: {}, useAuth: false, useRefresh: false });
  state.token = response.data?.accessToken || ""; state.user = response.data?.user || null;
  if (!state.token || state.user?.role !== "SHIPPER") throw new Error("Phiên đăng nhập đã hết hạn.");
  saveSession();
}

async function api(path, options = {}) {
  try { return await request(path, { ...options, useAuth: true }); }
  catch (error) {
    if (error.status !== 401 || options._retried) throw error;
    try { await refreshSession(); return await request(path, { ...options, useAuth: true, _retried: true }); }
    catch { clearSession(); throw error; }
  }
}

async function request(path, options = {}) {
  const method = String(options.method || "GET").toUpperCase(); const headers = { Accept: "application/json" };
  if (options.useAuth && state.token) headers.Authorization = `Bearer ${state.token}`;
  let body;
  if (options.formData) body = options.formData;
  else if (options.data !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(options.data); }
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) { const csrf = await getCsrfToken(API); if (csrf) headers["X-CSRF-Token"] = csrf; }
  const url = new URL(`${API}${path}`); Object.entries(options.params || {}).forEach(([key, value]) => { if (value !== undefined && value !== "") url.searchParams.set(key, value); });
  const response = await fetch(url, { method, headers, body, credentials: "include" });
  let payload; try { payload = await response.json(); } catch { payload = {}; }
  if (!response.ok || payload.success === false) { const error = new Error(payload.message || payload.error?.message || `Yêu cầu thất bại (${response.status}).`); error.status = response.status; throw error; }
  return payload;
}

function showLogin() { app.querySelector("[data-shipper-login]").hidden = false; app.querySelector("[data-shipper-workspace]").hidden = true; }
function showWorkspace() { app.querySelector("[data-shipper-login]").hidden = true; app.querySelector("[data-shipper-workspace]").hidden = false; const name = state.user?.name || state.user?.fullName || state.user?.full_name || "Shipper"; app.querySelector("[data-user-name]").textContent = name; app.querySelector("[data-welcome-name]").textContent = name.split(" ").slice(-1)[0]; app.querySelector("[data-user-avatar]").textContent = name.split(/\s+/).slice(-2).map((part) => part[0]).join("").toUpperCase(); }
function setStat(key, value) { app.querySelector(`[data-shipper-stat="${key}"]`).textContent = value instanceof Node ? value : String(value); }
function saveSession() { localStorage.setItem(TOKEN_KEY, state.token); localStorage.setItem(USER_KEY, JSON.stringify(state.user || {})); }
function clearSession() { state.token = ""; state.user = null; state.jobs = []; localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); }
function readUser() { try { return JSON.parse(localStorage.getItem(USER_KEY) || "null"); } catch { return null; } }
function statusLabel(status) { return ({ assigned: "Được phân công", accepted: "Đã nhận đơn", picked_up: "Đã nhận hàng", in_transit: "Đang giao", delivered: "Giao thành công", failed: "Giao thất bại", returning: "Đang hoàn về cửa hàng", returned: "Đã hoàn về kho" })[status] || status; }
function addressText(value) { const address = typeof value === "string" ? safeJson(value) : value || {}; return [address.fullAddress, address.detailAddress || address.detail_address, address.wardName || address.ward_name, address.provinceName || address.province_name, address.city].filter(Boolean).join(", ") || "Chưa có địa chỉ chi tiết"; }
function safeJson(value) { try { return JSON.parse(value); } catch { return {}; } }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function currency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(date); }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
let toastTimer;
function toast(message, type = "success") { const target = app.querySelector("[data-shipper-toast]"); target.textContent = message; target.className = `shipper-toast is-visible ${type === "error" ? "is-error" : ""}`; clearTimeout(toastTimer); toastTimer = setTimeout(() => target.classList.remove("is-visible"), 3300); }
