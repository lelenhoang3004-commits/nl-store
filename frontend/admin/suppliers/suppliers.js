import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { hasPermission } from "../permissions/access-control.js";
import { PERMISSIONS } from "../permissions/permissions.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const state = { root: null, tab: "suppliers", query: { page: 1, limit: 20, search: "", status: "all" }, rows: [], pagination: null, suppliers: [], products: [], catalog: [], selectedSupplier: null, loading: false };
const canManage = () => hasPermission(PERMISSIONS.SUPPLIER_MANAGE) || hasPermission(PERMISSIONS.INVENTORY_MANAGE);
const silent = { showLoading: false, showErrorToast: false };

export async function createSuppliersPage() { return loadTemplate(new URL("./index.html?v=20261204-supplier-management-v1", import.meta.url)); }
export function initSuppliersPage(root) {
  state.root = root; state.tab = "suppliers"; state.query = { page: 1, limit: 20, search: "", status: "all" }; state.rows = [];
  root.querySelector("[data-supplier-create]").hidden = !canManage();
  bindEvents(root); renderTable(root); void Promise.all([loadDashboard(root), loadSuppliersForSelect()]); void loadList(root);
  return () => closeModal(root);
}
function bindEvents(root) {
  root.querySelector("[data-supplier-filters]")?.addEventListener("submit", (event) => { event.preventDefault(); const form = new FormData(event.currentTarget); state.query.page = 1; state.query.search = String(form.get("search") || "").trim(); state.query.status = String(form.get("status") || "all"); void loadList(root); });
  root.querySelectorAll("[data-supplier-tab]").forEach((button) => button.addEventListener("click", () => setTab(root, button.dataset.supplierTab)));
  root.querySelector("[data-supplier-create]")?.addEventListener("click", () => openSupplierForm(root));
  root.querySelector("[data-receipt-create]")?.addEventListener("click", () => void openReceiptForm(root));
  root.querySelector("[data-supplier-export]")?.addEventListener("click", () => void exportCurrent(root));
  root.querySelector("[data-table-body]")?.addEventListener("click", (event) => void handleTableClick(event, root));
  root.querySelector("[data-supplier-pagination]")?.addEventListener("click", (event) => { const button = event.target.closest("[data-page]"); if (!button || button.disabled) return; state.query.page = Number(button.dataset.page); void loadList(root); });
  root.querySelector("[data-supplier-modal-host]")?.addEventListener("click", (event) => void handleModalClick(event, root));
  root.querySelector("[data-supplier-modal-host]")?.addEventListener("submit", (event) => { event.preventDefault(); void handleModalSubmit(event, root); });
  root.querySelector("[data-supplier-modal-host]")?.addEventListener("change", (event) => void handleModalChange(event, root));
  root.querySelector("[data-supplier-modal-host]")?.addEventListener("input", (event) => { if (event.target.matches("[data-receipt-quantity]")) updateReceiptTotal(root); });
}
async function loadDashboard(root) {
  try { const response = await apiClient.get("/admin/suppliers/dashboard", silent); if (!root.isConnected) return; const data = response.data || {};
    for (const key of ["activeSuppliers", "confirmedReceipts"]) root.querySelector(`[data-supplier-stat="${key}"]`).textContent = number(data[key] || 0);
    for (const key of ["totalReceivedValue", "outstandingDebt"]) root.querySelector(`[data-supplier-stat="${key}"]`).textContent = currency(data[key] || 0);
    root.querySelector('[data-supplier-stat-sub="confirmedReceipts"]').textContent = `${number(data.confirmedReceipts || 0)} phiếu đã nhập kho`;
    root.querySelector('[data-supplier-stat-sub="draftReceipts"]').textContent = `${number(data.draftReceipts || 0)} phiếu nháp chờ xác nhận`;
    root.querySelector("[data-supplier-total]").textContent = `${number(data.suppliers || 0)} đối tác trong hệ thống`;
  } catch (error) { if (root.isConnected) notifyError(error.message || "Không thể tải thống kê nhà cung cấp."); }
}
async function loadSuppliersForSelect() {
  try { const response = await apiClient.get("/admin/suppliers/suppliers", { ...silent, params: { page: 1, limit: 100, status: "active" } }); state.suppliers = response.data?.items || []; }
  catch { state.suppliers = []; }
}
async function loadList(root) {
  if (state.loading) return; state.loading = true;
  const body = root.querySelector("[data-table-body]"); if (!state.rows.length) body.innerHTML = `<tr><td colspan="7" class="suppliers-empty">Đang tải dữ liệu…</td></tr>`;
  try {
    const endpoint = state.tab === "suppliers" ? "/admin/suppliers/suppliers" : "/admin/suppliers/receipts";
    const response = await apiClient.get(endpoint, { ...silent, params: state.query }); if (!root.isConnected) return;
    state.rows = response.data?.items || []; state.pagination = response.data?.pagination || response.meta?.pagination || null; renderTable(root); renderPagination(root);
  } catch (error) { if (root.isConnected) body.innerHTML = `<tr><td colspan="7" class="suppliers-empty is-error">${escape(error.message || "Không thể tải dữ liệu.")} <button type="button" data-retry>Thử lại</button></td></tr>`; }
  finally { state.loading = false; }
}
function setTab(root, tab) {
  if (!["suppliers", "receipts"].includes(tab)) return; state.tab = tab; state.query = { ...state.query, page: 1, status: "all" };
  root.querySelectorAll("[data-supplier-tab]").forEach((button) => { const active = button.dataset.supplierTab === tab; button.classList.toggle("is-active", active); button.setAttribute("aria-selected", String(active)); });
  root.querySelector('[data-list-title]').textContent = tab === "suppliers" ? "Danh sách nhà cung cấp" : "Lịch sử phiếu nhập";
  root.querySelector('[data-list-description]').textContent = tab === "suppliers" ? "Liên kết SKU, theo dõi giá nhập và công nợ theo từng đối tác." : "Theo dõi phiếu nháp, hàng đã nhập và các khoản thanh toán nhà cung cấp.";
  root.querySelector('[data-receipt-create]').hidden = tab !== "receipts" || !canManage();
  root.querySelector('[data-filter-label]').textContent = tab === "suppliers" ? "Trạng thái hợp tác" : "Trạng thái phiếu";
  const select = root.querySelector('[data-supplier-filters] select[name="status"]'); select.innerHTML = tab === "suppliers" ? '<option value="all">Tất cả nhà cung cấp</option><option value="active">Đang hợp tác</option><option value="inactive">Đã ngừng</option>' : '<option value="all">Tất cả phiếu</option><option value="draft">Phiếu nháp</option><option value="confirmed">Đã nhập kho</option><option value="cancelled">Đã hủy</option>';
  root.querySelector('[data-table-head]').innerHTML = tab === "suppliers" ? "<tr><th>Nhà cung cấp</th><th>Liên hệ</th><th>Sản phẩm</th><th>Giá trị nhập</th><th>Công nợ</th><th>Hợp tác</th><th></th></tr>" : "<tr><th>Mã phiếu</th><th>Nhà cung cấp</th><th>Sản phẩm</th><th>Tổng tiền</th><th>Thanh toán</th><th>Trạng thái</th><th></th></tr>";
  renderTable(root); void loadList(root);
}
function renderTable(root) {
  const body = root.querySelector("[data-table-body]"); if (!body) return;
  if (!state.rows.length) { body.innerHTML = `<tr><td colspan="7" class="suppliers-empty">${state.tab === "suppliers" ? "Chưa có nhà cung cấp phù hợp." : "Chưa có phiếu nhập phù hợp."}</td></tr>`; return; }
  if (state.tab === "suppliers") body.innerHTML = state.rows.map((row) => `<tr><td><strong>${escape(row.name)}</strong><small>${escape(row.code)}${row.address ? ` · ${escape(row.address)}` : ""}</small></td><td><strong>${escape(row.contactName || "Chưa có người liên hệ")}</strong><small>${escape(row.phone || "")}${row.email ? ` · ${escape(row.email)}` : ""}</small></td><td>${number(row.catalogCount)} SKU</td><td>${currency(row.receivedValue)}</td><td>${currency(row.outstandingDebt)}</td><td><span class="supplier-state ${row.status === "inactive" ? "is-inactive" : ""}">${row.status === "active" ? "Đang hợp tác" : "Đã ngừng"}</span></td><td><div class="suppliers-row-actions"><button type="button" data-supplier-catalog="${row.id}">Sản phẩm</button>${canManage() ? `<button type="button" data-supplier-edit="${row.id}">Sửa</button><button type="button" data-supplier-status="${row.id}" data-next-status="${row.status === "active" ? "inactive" : "active"}">${row.status === "active" ? "Ngừng" : "Kích hoạt"}</button>` : ""}</div></td></tr>`).join("");
  else body.innerHTML = state.rows.map((row) => `<tr><td><strong>${escape(row.code)}</strong><small>${escape(formatDate(row.createdAt))}</small></td><td><strong>${escape(row.supplierName)}</strong><small>${escape(row.supplierCode || "")}</small></td><td>${number(row.itemCount)} SKU</td><td>${currency(row.totalCost)}</td><td>${currency(row.amountPaid)}<small>Còn ${currency(Math.max(0, row.totalCost - row.amountPaid))}</small></td><td><span class="receipt-state is-${escape(row.status)}">${receiptLabel(row.status)}</span></td><td><div class="suppliers-row-actions"><button type="button" data-receipt-open="${row.id}">Chi tiết</button></div></td></tr>`).join("");
}
function renderPagination(root) {
  const host = root.querySelector("[data-supplier-pagination]"); const meta = state.pagination; if (!meta) { host.innerHTML = ""; return; }
  const pages = Number(meta.totalPages || 0), page = Number(meta.page || 1), total = Number(meta.totalItems || 0);
  host.innerHTML = `<span>${number(total)} kết quả</span>${pages > 1 ? `<div><button type="button" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>Trước</button><strong>${page} / ${pages}</strong><button type="button" data-page="${page + 1}" ${page >= pages ? "disabled" : ""}>Sau</button></div>` : ""}`;
}
async function handleTableClick(event, root) {
  if (event.target.closest("[data-retry]")) { void loadList(root); return; }
  const catalog = event.target.closest("[data-supplier-catalog]"); if (catalog) { await openCatalog(root, Number(catalog.dataset.supplierCatalog)); return; }
  const edit = event.target.closest("[data-supplier-edit]"); if (edit) { const row = state.rows.find((item) => item.id === Number(edit.dataset.supplierEdit)); if (row) openSupplierForm(root, row); return; }
  const status = event.target.closest("[data-supplier-status]"); if (status) { await changeStatus(root, status.dataset.supplierStatus, status.dataset.nextStatus); return; }
  const receipt = event.target.closest("[data-receipt-open]"); if (receipt) await openReceipt(root, receipt.dataset.receiptOpen);
}
async function changeStatus(root, id, status) {
  if (!canManage()) return;
  try { await apiClient.patch(`/admin/suppliers/suppliers/${id}/status`, { status }, silent); notifySuccess(status === "active" ? "Đã kích hoạt nhà cung cấp." : "Đã ngừng hợp tác với nhà cung cấp."); await Promise.all([loadList(root), loadDashboard(root), loadSuppliersForSelect()]); }
  catch (error) { notifyError(error.message || "Không thể cập nhật trạng thái."); }
}
function openSupplierForm(root, supplier = null) {
  if (!canManage()) return;
  showModal(root, supplier ? "Cập nhật nhà cung cấp" : "Thêm nhà cung cấp", "Thông tin liên hệ được dùng xuyên suốt danh mục cung ứng và phiếu nhập.", `<form data-form="supplier" data-id="${supplier?.id || ""}"><div class="supplier-form-grid"><label>Mã nhà cung cấp<input name="code" required maxlength="40" placeholder="VD: NCC-001" value="${attr(supplier?.code)}"></label><label>Tên nhà cung cấp<input name="name" required maxlength="180" placeholder="Tên doanh nghiệp / cửa hàng" value="${attr(supplier?.name)}"></label><label>Người liên hệ<input name="contactName" maxlength="150" value="${attr(supplier?.contactName)}"></label><label>Số điện thoại<input name="phone" maxlength="30" value="${attr(supplier?.phone)}"></label><label>Email<input name="email" type="email" maxlength="180" value="${attr(supplier?.email)}"></label><label>Địa chỉ<input name="address" maxlength="500" value="${attr(supplier?.address)}"></label></div><label>Ghi chú<textarea name="notes" maxlength="1000">${escape(supplier?.notes || "")}</textarea></label><div class="supplier-modal-error" data-form-error role="alert"></div><footer><button type="button" class="suppliers-secondary" data-modal-close>Hủy</button><button type="submit" class="suppliers-primary">${supplier ? "Lưu thay đổi" : "Tạo nhà cung cấp"}</button></footer></form>`);
}
async function openCatalog(root, supplierId) {
  const supplier = state.rows.find((row) => Number(row.id) === supplierId) || state.suppliers.find((row) => Number(row.id) === supplierId); if (!supplier) return;
  state.selectedSupplier = supplier;
  try { const [catalogResponse, productResponse] = await Promise.all([apiClient.get(`/admin/suppliers/suppliers/${supplierId}/catalog`, silent), apiClient.get("/admin/suppliers/products", { ...silent, params: { search: "" } })]); state.catalog = catalogResponse.data || []; state.products = productResponse.data || []; }
  catch (error) { notifyError(error.message || "Không thể tải danh mục cung ứng."); return; }
  const options = state.products.map((item) => `<option value="${item.productId}:${item.variantId || 0}">${escape(item.productName)} · ${escape(item.productSku)}${item.size ? ` · ${escape(item.size)}` : ""}${item.color ? ` · ${escape(item.color)}` : ""}</option>`).join("");
  showModal(root, `Danh mục · ${supplier.name}`, "Liên kết từng sản phẩm hoặc SKU biến thể với giá nhập của nhà cung cấp.", `<div class="supplier-modal-body"><div class="supplier-note">Giá nhập chỉ là giá vốn. Giá bán hiện tại không bị thay đổi khi lưu danh mục hoặc xác nhận nhập kho.</div><div class="supplier-catalog-list" data-catalog-list>${renderCatalogRows(state.catalog)}</div>${canManage() ? `<form class="supplier-inline-form" data-form="catalog" data-supplier-id="${supplierId}"><label>Sản phẩm / SKU<select name="target" required><option value="">Chọn sản phẩm hoặc biến thể</option>${options}</select></label><label>Giá nhập / đơn vị<input name="unitCost" required type="number" min="0" step="0.01" value="0"></label><label>Số lượng tối thiểu<input name="minimumOrderQuantity" required type="number" min="1" step="1" value="1"></label><button class="suppliers-primary" type="submit">Liên kết SKU</button><div class="supplier-modal-error" data-form-error role="alert"></div></form>` : ""}</div><footer><button type="button" class="suppliers-secondary" data-modal-close>Đóng</button></footer>`, true);
}
function renderCatalogRows(rows) { if (!rows.length) return '<div class="suppliers-empty">Chưa liên kết sản phẩm nào.</div>'; return rows.map((item) => `<div class="supplier-catalog-row"><div><strong>${escape(item.productName)}</strong><small>${escape(item.productSku)}${item.size ? ` · Size ${escape(item.size)}` : ""}${item.color ? ` · ${escape(item.color)}` : ""} · Tồn kho ${number(item.stock)}</small></div><strong>${currency(item.unitCost)} / sản phẩm</strong>${canManage() ? `<div class="suppliers-row-actions"><button type="button" data-catalog-remove="${item.id}">Gỡ</button></div>` : ""}</div>`).join(""); }
async function openReceiptForm(root) {
  if (!canManage()) return;
  if (!state.suppliers.length) await loadSuppliersForSelect();
  const active = state.suppliers.filter((supplier) => supplier.status === "active");
  showModal(root, "Tạo phiếu nhập hàng", "Phiếu sẽ được lưu nháp. Tồn kho chỉ tăng khi bạn xác nhận phiếu.", `<form data-form="receipt"><label>Nhà cung cấp<select name="supplierId" required><option value="">Chọn nhà cung cấp</option>${active.map((row) => `<option value="${row.id}">${escape(row.code)} · ${escape(row.name)}</option>`).join("")}</select></label><div class="supplier-note" data-receipt-help>Chọn nhà cung cấp để tải các SKU và giá nhập đã liên kết.</div><div data-receipt-lines></div><button type="button" class="suppliers-secondary" data-receipt-add-line disabled><i class="fa-solid fa-plus"></i> Thêm sản phẩm</button><label>Ghi chú<textarea name="note" maxlength="1000"></textarea></label><input type="hidden" name="idempotencyKey" value="${requestKey()}"><div class="supplier-receipt-total"><span>Tổng giá trị nhập</span><strong data-receipt-total>${currency(0)}</strong></div><div class="supplier-modal-error" data-form-error role="alert"></div><footer><button type="button" class="suppliers-secondary" data-modal-close>Hủy</button><button type="submit" class="suppliers-primary">Lưu phiếu nháp</button></footer></form>`);
}
async function loadReceiptCatalog(root, supplierId) {
  try { const response = await apiClient.get(`/admin/suppliers/suppliers/${supplierId}/catalog`, silent); state.catalog = response.data || []; }
  catch (error) { state.catalog = []; root.querySelector("[data-receipt-help]").textContent = error.message || "Không thể tải danh mục cung ứng."; return; }
  root.querySelector("[data-receipt-help]").textContent = state.catalog.length ? "Đơn giá được lấy từ danh mục nhà cung cấp và được lưu cố định trên phiếu." : "Nhà cung cấp chưa có SKU liên kết. Hãy thêm SKU trong mục Sản phẩm trước.";
  root.querySelector("[data-receipt-add-line]").disabled = !state.catalog.length;
  root.querySelector("[data-receipt-lines]").innerHTML = state.catalog.length ? receiptLineMarkup() : "";
  updateReceiptTotal(root);
}
function receiptLineMarkup() { const opts = `<option value="">Chọn sản phẩm / SKU</option>${state.catalog.map((row) => `<option value="${row.id}">${escape(row.productName)} · ${escape(row.productSku)}${row.size ? ` · ${escape(row.size)}` : ""}${row.color ? ` · ${escape(row.color)}` : ""} · ${currency(row.unitCost)}</option>`).join("")}`; return `<div class="supplier-receipt-item"><select name="catalogId" data-receipt-catalog required>${opts}</select><input name="quantity" data-receipt-quantity type="number" min="1" value="1" required><button type="button" class="suppliers-secondary" data-receipt-remove-line aria-label="Xóa sản phẩm">Gỡ</button></div>`; }
async function openReceipt(root, id) {
  try { const response = await apiClient.get(`/admin/suppliers/receipts/${id}`, silent); const row = response.data; if (!row) return;
    const items = row.items || []; const payments = row.payments || [];
    const itemRows = items.map((item) => `<tr><td>${escape(item.productName)}<small>${escape(item.sku || "")}${item.size ? ` · ${escape(item.size)}` : ""}${item.color ? ` · ${escape(item.color)}` : ""}</small></td><td>${number(item.quantity)}</td><td>${currency(item.unitCost)}</td><td>${currency(item.lineTotal)}</td></tr>`).join("");
    const paymentRows = payments.length ? payments.map((p) => `<tr><td>${formatDate(p.recordedAt)}</td><td>${currency(p.amount)}</td><td>${escape(p.method)}</td><td>${escape(p.reference || "—")}</td><td>${escape(p.recorderName || "")}</td></tr>`).join("") : '<tr><td colspan="5">Chưa có khoản thanh toán.</td></tr>';
    const actions = canManage() ? row.status === "draft" ? `<button type="button" class="suppliers-secondary" data-receipt-cancel="${row.id}">Hủy phiếu</button><button type="button" class="suppliers-primary" data-receipt-confirm="${row.id}">Xác nhận &amp; nhập kho</button>` : row.status === "confirmed" && row.totalCost > row.amountPaid ? `<button type="button" class="suppliers-primary" data-payment-open="${row.id}" data-outstanding="${row.totalCost - row.amountPaid}">Ghi nhận thanh toán</button>` : "" : "";
    const paymentForm = row.status === "confirmed" && row.totalCost > row.amountPaid && canManage() ? `<form data-form="payment" data-receipt-id="${row.id}"><h3>Ghi nhận thanh toán ngoài hệ thống</h3><div class="supplier-form-grid"><label>Số tiền<input name="amount" type="number" min="0.01" max="${row.totalCost-row.amountPaid}" step="0.01" required value="${row.totalCost-row.amountPaid}"></label><label>Phương thức<select name="method"><option value="bank_transfer">Chuyển khoản</option><option value="cash">Tiền mặt</option><option value="other">Khác</option></select></label><label>Mã giao dịch / chứng từ<input name="reference" maxlength="120" placeholder="Mã giao dịch ngân hàng"></label><label>Ghi chú<input name="note" maxlength="500"></label></div><input type="hidden" name="idempotencyKey" value="${requestKey()}"><div class="supplier-modal-error" data-form-error role="alert"></div><footer><button type="submit" class="suppliers-primary">Lưu khoản thanh toán</button></footer></form>` : "";
    showModal(root, `Phiếu nhập · ${row.code}`, `${escape(row.supplierName)} · tạo ${formatDate(row.createdAt)}`, `<div class="supplier-modal-body"><div class="supplier-note">${receiptLabel(row.status)}${row.confirmedAt ? ` · Nhập kho ${formatDate(row.confirmedAt)}` : ""}. Tổng nhập ${currency(row.totalCost)}, đã thanh toán ${currency(row.amountPaid)}, còn nợ ${currency(Math.max(0,row.totalCost-row.amountPaid))}.</div><div class="suppliers-table-wrap"><table class="supplier-detail-table"><thead><tr><th>Sản phẩm / SKU</th><th>SL</th><th>Đơn giá nhập</th><th>Thành tiền</th></tr></thead><tbody>${itemRows}</tbody></table></div><h3>Lịch sử thanh toán</h3><div class="suppliers-table-wrap"><table class="supplier-detail-table"><thead><tr><th>Thời gian</th><th>Số tiền</th><th>Phương thức</th><th>Mã giao dịch</th><th>Người ghi nhận</th></tr></thead><tbody>${paymentRows}</tbody></table></div>${paymentForm}<div class="supplier-modal-error" data-detail-error role="alert"></div><footer><button type="button" class="suppliers-secondary" data-modal-close>Đóng</button>${actions}</footer></div>`, true);
  } catch (error) { notifyError(error.message || "Không thể tải phiếu nhập."); }
}
async function handleModalClick(event, root) {
  if (event.target.closest("[data-modal-close]")) { closeModal(root); return; }
  if (event.target.closest("[data-receipt-add-line]")) { root.querySelector("[data-receipt-lines]").insertAdjacentHTML("beforeend", receiptLineMarkup()); return; }
  if (event.target.closest("[data-receipt-remove-line]")) { const rows = root.querySelectorAll("[data-receipt-lines] .supplier-receipt-item"); if (rows.length > 1) event.target.closest(".supplier-receipt-item").remove(); updateReceiptTotal(root); return; }
  const remove = event.target.closest("[data-catalog-remove]"); if (remove && canManage()) { try { await apiClient.delete(`/admin/suppliers/suppliers/${state.selectedSupplier.id}/catalog/${remove.dataset.catalogRemove}`, silent); state.catalog = state.catalog.filter((item) => item.id !== Number(remove.dataset.catalogRemove)); root.querySelector("[data-catalog-list]").innerHTML = renderCatalogRows(state.catalog); notifySuccess("Đã gỡ SKU khỏi danh mục."); } catch (error) { notifyError(error.message || "Không thể gỡ SKU."); } return; }
  const confirm = event.target.closest("[data-receipt-confirm]"); if (confirm) { confirm.disabled = true; try { await apiClient.post(`/admin/suppliers/receipts/${confirm.dataset.receiptConfirm}/confirm`, {}, silent); notifySuccess("Đã nhập kho và ghi lịch sử biến động."); closeModal(root); await Promise.all([loadDashboard(root), loadList(root)]); } catch (error) { root.querySelector("[data-detail-error]").textContent = error.message || "Không thể xác nhận phiếu nhập."; confirm.disabled = false; } return; }
  const cancel = event.target.closest("[data-receipt-cancel]"); if (cancel) { cancel.disabled = true; try { await apiClient.post(`/admin/suppliers/receipts/${cancel.dataset.receiptCancel}/cancel`, {}, silent); notifySuccess("Đã hủy phiếu nhập nháp."); closeModal(root); await loadList(root); } catch (error) { root.querySelector("[data-detail-error]").textContent = error.message || "Không thể hủy phiếu."; cancel.disabled = false; } return; }
  const payment = event.target.closest("[data-payment-open]"); if (payment) root.querySelector('[data-form="payment"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
}
async function handleModalChange(event, root) {
  if (event.target.matches('[data-form="receipt"] select[name="supplierId"]')) { const id = Number(event.target.value); if (id) await loadReceiptCatalog(root, id); else { state.catalog = []; root.querySelector("[data-receipt-lines]").innerHTML = ""; } }
  if (event.target.matches("[data-receipt-catalog]")) { const option = state.catalog.find((item) => item.id === Number(event.target.value)); const quantity = event.target.closest(".supplier-receipt-item")?.querySelector("[data-receipt-quantity]"); if (quantity && option) quantity.min = String(option.minimumOrderQuantity || 1); updateReceiptTotal(root); }
  if (event.target.matches("[data-receipt-quantity]")) updateReceiptTotal(root);
}
async function handleModalSubmit(event, root) {
  const form = event.target; if (!(form instanceof HTMLFormElement)) return; const kind = form.dataset.form; const data = Object.fromEntries(new FormData(form)); const button = form.querySelector('[type="submit"]'); const errorHost = form.querySelector("[data-form-error]"); button.disabled = true;
  try {
    if (kind === "supplier") {
      const payload = data; if (form.dataset.id) await apiClient.patch(`/admin/suppliers/suppliers/${form.dataset.id}`, payload, silent); else await apiClient.post("/admin/suppliers/suppliers", payload, silent);
      notifySuccess(form.dataset.id ? "Đã cập nhật nhà cung cấp." : "Đã tạo nhà cung cấp."); closeModal(root); await Promise.all([loadList(root), loadDashboard(root), loadSuppliersForSelect()]);
    } else if (kind === "catalog") {
      const [productId, variantRaw] = data.target.split(":"); const payload = { productId: Number(productId), variantId: Number(variantRaw) || null, unitCost: Number(data.unitCost), minimumOrderQuantity: Number(data.minimumOrderQuantity) };
      const response = await apiClient.put(`/admin/suppliers/suppliers/${form.dataset.supplierId}/catalog`, payload, silent); const item = response.data; const index = state.catalog.findIndex((row) => row.id === item.id); if (index >= 0) state.catalog[index] = item; else state.catalog.push(item); root.querySelector("[data-catalog-list]").innerHTML = renderCatalogRows(state.catalog); form.reset(); form.elements.minimumOrderQuantity.value = 1; form.elements.unitCost.value = 0; notifySuccess("Đã lưu liên kết SKU và giá nhập.");
    } else if (kind === "receipt") {
      const items = [...form.querySelectorAll(".supplier-receipt-item")].map((row) => ({ catalogId: Number(row.querySelector('[name="catalogId"]').value), quantity: Number(row.querySelector('[name="quantity"]').value) }));
      await apiClient.post("/admin/suppliers/receipts", { supplierId: Number(data.supplierId), items, note: data.note, idempotencyKey: data.idempotencyKey }, silent); notifySuccess("Đã lưu phiếu nhập nháp."); closeModal(root); await Promise.all([loadDashboard(root), loadList(root)]);
    } else if (kind === "payment") {
      await apiClient.post(`/admin/suppliers/receipts/${form.dataset.receiptId}/payments`, { ...data, amount: Number(data.amount) }, silent); notifySuccess("Đã ghi nhận khoản thanh toán."); await openReceipt(root, form.dataset.receiptId); await loadDashboard(root);
    }
  } catch (error) { if (errorHost) errorHost.textContent = error.message || "Không thể lưu dữ liệu."; else notifyError(error.message || "Không thể lưu dữ liệu."); button.disabled = false; }
}
function updateReceiptTotal(root) {
  let total = 0; for (const row of root.querySelectorAll("[data-receipt-lines] .supplier-receipt-item")) { const item = state.catalog.find((entry) => entry.id === Number(row.querySelector("[data-receipt-catalog]")?.value)); total += (item?.unitCost || 0) * Number(row.querySelector("[data-receipt-quantity]")?.value || 0); }
  const target = root.querySelector("[data-receipt-total]"); if (target) target.textContent = currency(total);
}
async function exportCurrent(root) {
  try { const endpoint = state.tab === "suppliers" ? "/admin/suppliers/suppliers/export" : "/admin/suppliers/receipts/export"; const result = await apiClient.download(endpoint, { params: state.query, ...silent }); const url = URL.createObjectURL(result.blob); const link = document.createElement("a"); link.href = url; link.download = result.fileName || (state.tab === "suppliers" ? "suppliers.csv" : "supplier-receipts.csv"); link.click(); URL.revokeObjectURL(url); }
  catch (error) { notifyError(error.message || "Không thể xuất dữ liệu."); }
}
function showModal(root, title, subtitle, content, wide = false) { const host = root.querySelector("[data-supplier-modal-host]"); host.innerHTML = `<div class="supplier-modal-backdrop"><section class="supplier-modal ${wide ? "is-wide" : ""}" role="dialog" aria-modal="true" aria-label="${attr(title)}"><header><div><h2>${escape(title)}</h2><p>${escape(subtitle)}</p></div><button class="supplier-modal-close" type="button" data-modal-close aria-label="Đóng"><i class="fa-solid fa-xmark"></i></button></header>${content}</section></div>`; host.querySelector("input,select,textarea,button")?.focus(); }
function closeModal(root) { const host = root?.querySelector("[data-supplier-modal-host]"); if (host) host.innerHTML = ""; }
function receiptLabel(status) { return ({ draft: "Phiếu nháp", confirmed: "Đã nhập kho", cancelled: "Đã hủy" })[status] || status; }
function currency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date); }
function requestKey() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 15)}`; }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character])); }
function attr(value) { return escape(value).replaceAll("`", "&#096;"); }
