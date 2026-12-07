import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { notifyError } from "../../assets/js/notify.js";
import { getReportQuickRange, getReportQuickRangeDates, matchReportQuickRange } from "./quick-range.js?v=20261207-period-presets-v1";

const state = { root: null, report: null, requestId: 0, query: null };

export async function createReportsPage() { return loadTemplate(new URL("./index.html?v=20261207-period-presets-v1", import.meta.url)); }
export function initReportsPage(root = document) {
  state.root = root;
  const defaultRange = getReportQuickRange(30);
  const to = localDate(new Date());
  const { dateFrom, dateTo } = getReportQuickRangeDates(defaultRange, to);
  state.query = { dateFrom, dateTo, period: defaultRange.period };
  root.querySelector("[data-report-from]").value = dateFrom;
  root.querySelector("[data-report-to]").value = dateTo;
  root.querySelector("[data-report-period]").value = defaultRange.period;
  syncQuickRangeSelection(root, dateFrom, dateTo);
  bindEvents(root);
  void loadReport(root);
  return () => { state.requestId += 1; state.root = null; };
}

function bindEvents(root) {
  root.querySelector("[data-report-apply]")?.addEventListener("click", () => applyFilters(root));
  root.querySelector("[data-report-refresh]")?.addEventListener("click", () => void loadReport(root));
  root.querySelector("[data-report-period]")?.addEventListener("change", () => applyFilters(root));
  ["[data-report-from]", "[data-report-to]"].forEach((selector) => {
    root.querySelector(selector)?.addEventListener("change", () => syncQuickRangeSelection(root));
    root.querySelector(selector)?.addEventListener("input", () => syncQuickRangeSelection(root));
  });
  root.querySelectorAll("[data-report-days]").forEach((button) => button.addEventListener("click", () => {
    const range = getReportQuickRange(button.dataset.reportDays);
    const dates = getReportQuickRangeDates(range, localDate(new Date()));
    if (!range || !dates) return;
    root.querySelector("[data-report-from]").value = dates.dateFrom;
    root.querySelector("[data-report-to]").value = dates.dateTo;
    root.querySelector("[data-report-period]").value = range.period;
    syncQuickRangeSelection(root, dates.dateFrom, dates.dateTo);
    applyFilters(root, range.period);
  }));
  root.querySelector("[data-report-export]")?.addEventListener("click", exportExcel);
  root.querySelector("[data-report-print]")?.addEventListener("click", () => window.print());
}

function syncQuickRangeSelection(root, dateFrom = root.querySelector("[data-report-from]").value, dateTo = root.querySelector("[data-report-to]").value) {
  const today = localDate(new Date());
  const selectedRange = dateTo === today ? matchReportQuickRange(dateFrom, dateTo) : null;
  root.querySelectorAll("[data-report-days]").forEach((button) => {
    const isActive = Number(button.dataset.reportDays) === selectedRange?.days;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
}

function applyFilters(root, periodOverride = null) {
  const dateFrom = root.querySelector("[data-report-from]").value;
  const dateTo = root.querySelector("[data-report-to]").value;
  if (!dateFrom || !dateTo || dateFrom > dateTo) { notifyError("Vui lòng chọn khoảng ngày hợp lệ."); return; }
  if ((Date.parse(`${dateTo}T00:00:00`) - Date.parse(`${dateFrom}T00:00:00`)) / 86400000 > 730) { notifyError("Khoảng báo cáo tối đa là 731 ngày."); return; }
  const periodControl = root.querySelector("[data-report-period]");
  if (periodOverride) periodControl.value = periodOverride;
  syncQuickRangeSelection(root, dateFrom, dateTo);
  state.query = { dateFrom, dateTo, period: periodControl.value };
  void loadReport(root);
}

async function loadReport(root) {
  const query = { ...state.query };
  const requestId = ++state.requestId;
  const status = root.querySelector("[data-report-status]");
  state.report = { period: { dateFrom: query.dateFrom, dateTo: query.dateTo }, trend: [], products: { bestSelling: [], slowSelling: [], byBrand: [], byCategory: [] }, customers: { top: [], total: 0, returning: 0, repeatRate: 0 }, inventory: [] };
  status.hidden = false; status.className = "reports-status is-loading";
  status.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Đang đồng bộ báo cáo…';
  setSectionLoading(root);
  root.querySelector("[data-report-range-label]").textContent = `${formatDateOnly(state.report.period.dateFrom)} – ${formatDateOnly(state.report.period.dateTo)}`;
  let completed = 0; let failed = 0;
  const sections = ["overview", "products", "operations"];
  await Promise.all(sections.map(async (section) => {
    try {
      const result = await apiClient.get("/admin/reports", { params: { ...query, section }, showLoading: false, showErrorToast: false });
      if (!root.isConnected || requestId !== state.requestId) return;
      state.report = { ...state.report, ...result.data };
      renderReport(root, state.report, section);
    } catch (error) {
      if (!root.isConnected || requestId !== state.requestId) return;
      failed += 1; renderSectionError(root, section, error);
    } finally {
      completed += 1;
      if (!root.isConnected || requestId !== state.requestId) return;
      if (completed < sections.length) status.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Đã tải ${completed}/${sections.length} nhóm báo cáo…`;
      else if (failed) {
        status.className = "reports-status is-error";
        status.innerHTML = `<span><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${failed} nhóm báo cáo chưa tải được.</span><button type="button" data-report-retry>Thử lại</button>`;
        status.querySelector("[data-report-retry]")?.addEventListener("click", () => void loadReport(root));
      } else status.hidden = true;
      if (completed === sections.length) root.querySelector("[data-report-updated]").textContent = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(new Date());
    }
  }));
}

function renderReport(root, report, section) {
  if (section === "overview") { renderKpis(root, report); renderTrend(root, report); renderCost(root, report); }
  if (section === "products") {
    renderRankList(root.querySelector("[data-report-best]"), report.products.bestSelling, "quantity", "sản phẩm", true);
    renderRankList(root.querySelector("[data-report-slow]"), report.products.slowSelling, "quantity", "đã bán", false);
    renderRankList(root.querySelector("[data-report-stock]"), report.inventory, "stock", "tồn", false);
    renderCustomers(root, report); renderDimensions(root.querySelector("[data-report-categories]"), report.products.byCategory);
    renderDimensions(root.querySelector("[data-report-brands]"), report.products.byBrand);
  }
  if (section === "operations") { renderShippers(root, report); renderCod(root, report); renderReturns(root, report); }
}

function setSectionLoading(root) {
  const targets = ["[data-report-kpis]", "[data-report-trend]", "[data-report-cost]", "[data-report-best]", "[data-report-slow]", "[data-report-stock]", "[data-report-customers]", "[data-report-categories]", "[data-report-brands]", "[data-report-shippers]", "[data-report-cod]", "[data-report-returns]"];
  targets.forEach((selector) => { const target = root.querySelector(selector); if (target) target.innerHTML = '<div class="reports-section-loading"><i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i><span>Đang tải dữ liệu…</span></div>'; });
}

function renderSectionError(root, section, error) {
  const selectors = section === "overview" ? ["[data-report-kpis]", "[data-report-trend]", "[data-report-cost]"]
    : section === "products" ? ["[data-report-best]", "[data-report-slow]", "[data-report-stock]", "[data-report-customers]", "[data-report-categories]", "[data-report-brands]"]
      : ["[data-report-shippers]", "[data-report-cod]", "[data-report-returns]"];
  selectors.forEach((selector) => { const target = root.querySelector(selector); if (target) target.innerHTML = `<div class="reports-section-error"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>${escape(error.message || "Không thể tải nhóm dữ liệu này.")}</span></div>`; });
}

function renderKpis(root, report) {
  const current = report.overview; const previous = report.previous;
  const specs = [
    ["Doanh thu ghi nhận", currency(current.revenue), "fa-sack-dollar", "blue", compare(current.revenue, previous.revenue), `${number(current.paidCompletedOrders)} đơn đã thanh toán`],
    ["Tổng đơn hàng", number(current.totalOrders), "fa-bag-shopping", "violet", compare(current.totalOrders, previous.totalOrders), `${number(current.completedOrders)} hoàn tất · ${number(current.cancelledOrders)} đã hủy`],
    ["Đơn hoàn tất", number(current.completedOrders), "fa-circle-check", "green", compare(current.completedOrders, previous.completedOrders), current.totalOrders ? `${(current.completedOrders * 100 / current.totalOrders).toFixed(1)}% tổng đơn trong kỳ` : "Chưa có đơn trong kỳ"],
    ["Lợi nhuận gộp", report.cost?.available ? currency(report.cost.grossProfit) : "Chưa đủ dữ liệu", "fa-chart-line", "orange", "", report.cost?.available ? `Giá vốn ${currency(report.cost.cost)}` : report.cost ? `Đã có giá vốn ${report.cost.coverage}% số lượng` : "Chưa có snapshot giá vốn"]
  ];
  root.querySelector("[data-report-kpis]").innerHTML = specs.map(([label, value, icon, tone, delta, note]) => `<article class="reports-kpi is-${tone}"><span class="reports-kpi-icon"><i class="fa-solid ${icon}" aria-hidden="true"></i></span><div class="reports-kpi-copy"><small>${label}</small><strong>${value}</strong><div class="reports-kpi-meta">${delta ? `<span class="reports-delta ${delta.startsWith("−") ? "is-down" : "is-up"}"><i class="fa-solid ${delta.startsWith("−") ? "fa-arrow-down" : "fa-arrow-up"}" aria-hidden="true"></i>${delta}</span>` : ""}<span>${note}</span></div></div></article>`).join("");
}

function renderTrend(root, report) {
  const target = root.querySelector("[data-report-trend]"); const rows = report.trend || [];
  if (!rows.length || rows.every((row) => !row.revenue)) { target.innerHTML = empty("Chưa có doanh thu đã thanh toán trong khoảng này."); return; }
  const max = Math.max(...rows.map((row) => Number(row.revenue)), 1);
  target.innerHTML = `<div class="reports-chart-summary"><strong>${currency(report.overview.revenue)}</strong><span>${number(report.overview.paidCompletedOrders)} đơn đã thanh toán</span></div><div class="reports-bars" role="img" aria-label="Biểu đồ doanh thu theo kỳ">${rows.map((row) => { const height = Math.max(3, Number(row.revenue) / max * 100); return `<div class="reports-bar-column" title="${escape(row.bucket)}: ${currency(row.revenue)} · ${number(row.orders)} đơn"><strong>${shortCurrency(row.revenue)}</strong><span class="reports-bar-track"><i style="height:${height}%"></i></span><small>${escape(row.bucket)}</small></div>`; }).join("")}</div>`;
}

function renderCost(root, report) {
  const target = root.querySelector("[data-report-cost]"); const cost = report.cost;
  if (!cost) { target.innerHTML = unavailable("Trường giá vốn chưa được cài đặt. Sau khi migration giá vốn được duyệt và áp dụng, báo cáo sẽ bắt đầu ghi nhận các đơn mới."); return; }
  if (!cost.available) { target.innerHTML = `<div class="reports-unavailable"><span class="reports-unavailable-icon"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i></span><strong>Chưa đủ dữ liệu để tính lợi nhuận</strong><p>Mới có snapshot giá vốn cho ${number(cost.costedUnits)}/${number(cost.totalUnits)} đơn vị hàng (${cost.coverage}%). Không ước tính phần còn thiếu.</p></div>`; return; }
  target.innerHTML = `<div class="reports-finance-values"><div><span>Giá vốn ghi nhận</span><strong>${currency(cost.cost)}</strong></div><div><span>Lợi nhuận gộp</span><strong>${currency(cost.grossProfit)}</strong></div><div><span>Tỷ suất lợi nhuận gộp</span><strong>${report.overview.revenue ? `${(cost.grossProfit * 100 / report.overview.revenue).toFixed(1)}%` : "—"}</strong></div></div>${cost.previous?.available ? `<div class="reports-purchase-note"><i class="fa-solid fa-code-compare" aria-hidden="true"></i> Lợi nhuận kỳ trước <strong>${currency(cost.previous.grossProfit)}</strong></div>` : ""}${report.purchases ? `<div class="reports-purchase-note"><i class="fa-solid fa-truck-ramp-box" aria-hidden="true"></i> Phiếu nhập trong kỳ <strong>${currency(report.purchases.total)}</strong> · ${number(report.purchases.receipts)} phiếu</div>` : ""}`;
}

function renderRankList(target, rows = [], key, suffix, showRevenue) {
  if (!target) return;
  if (!rows.length) { target.innerHTML = empty("Chưa có dữ liệu trong kỳ."); return; }
  const max = Math.max(...rows.map((row) => Number(row[key] || 0)), 1);
  target.innerHTML = rows.map((row, index) => `<div class="reports-rank-row"><span class="reports-rank-number">${String(index + 1).padStart(2, "0")}</span><div class="reports-rank-info"><strong>${escape(row.productName || row.product_name || "Sản phẩm")}</strong><small>${escape([row.sku, row.size, row.color, row.category].filter(Boolean).join(" · ") || row.brand || "")}</small><span class="reports-progress"><i style="width:${Math.max(2, Number(row[key] || 0) / max * 100)}%"></i></span></div><div class="reports-rank-value"><strong>${number(row[key])}</strong><small>${suffix}${showRevenue ? ` · ${currency(row.revenue)}` : ""}</small></div></div>`).join("");
}

function renderCustomers(root, report) {
  const target = root.querySelector("[data-report-customers]"); const data = report.customers;
  target.innerHTML = `<div class="reports-repeat-rate"><strong>${data.repeatRate.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%</strong><span>Tỷ lệ khách hàng quay lại</span><div><b>${number(data.returning)}</b> trên <b>${number(data.total)}</b> khách có tài khoản đã mua trong kỳ</div></div>${data.top?.length ? `<div class="reports-mini-list">${data.top.slice(0, 5).map((row) => `<div><span><strong>${escape(row.customerName || `Khách hàng #${row.customerId}`)}</strong><small>${number(row.orders)} đơn</small></span><b>${currency(row.revenue)}</b></div>`).join("")}</div>` : empty("Chưa có khách hàng mua trong kỳ.")}`;
}

function renderDimensions(target, rows = []) {
  if (!target) return;
  if (!rows.length) { target.innerHTML = empty("Chưa có dữ liệu theo nhóm."); return; }
  const max = Math.max(...rows.map((row) => Number(row.revenue || 0)), 1);
  target.innerHTML = rows.map((row) => `<div class="reports-dimension-row"><div><strong>${escape(row.name || "Chưa phân loại")}</strong><b>${currency(row.revenue)}</b></div><span class="reports-progress"><i style="width:${Math.max(2, Number(row.revenue || 0) / max * 100)}%"></i></span><small>${number(row.quantity)} sản phẩm</small></div>`).join("");
}

function renderShippers(root, report) {
  const target = root.querySelector("[data-report-shippers]");
  if (!report.shipments) { target.innerHTML = unavailable("Chưa có dữ liệu vận chuyển."); return; }
  if (!report.shipments.length) { target.innerHTML = empty("Chưa có đơn được phân công trong kỳ."); return; }
  target.innerHTML = `<div class="reports-mini-list">${report.shipments.map((row) => `<div><span><strong>${escape(row.name)}</strong><small>${number(row.delivered)}/${number(row.assigned)} đơn giao thành công · ${number(row.failed)} thất bại</small></span><b class="reports-rate">${row.successRate}%</b></div>`).join("")}</div>`;
}

function renderCod(root, report) {
  const target = root.querySelector("[data-report-cod]"); const cod = report.cod;
  if (!cod) { target.innerHTML = unavailable("Chưa có dữ liệu đối soát COD."); return; }
  target.innerHTML = `<div class="reports-metric-stack"><div><span>Đã thu</span><strong>${currency(cod.collected)}</strong></div><div><span>Chờ đối soát</span><strong class="is-orange-text">${currency(cod.awaitingReconciliation)}</strong></div><div><span>Đã đối soát</span><strong class="is-green-text">${currency(cod.reconciled)}</strong></div></div>`;
}

function renderReturns(root, report) {
  const target = root.querySelector("[data-report-returns]"); const data = report.returns;
  if (!data) { target.innerHTML = unavailable("Báo cáo đổi trả sẽ khả dụng sau khi migration được áp dụng."); return; }
  target.innerHTML = `<div class="reports-metric-stack"><div><span>Yêu cầu đổi trả</span><strong>${number(data.requests)}</strong></div><div><span>Đang xử lý</span><strong>${number(data.pending)}</strong></div><div><span>Hoàn tiền đã xác nhận</span><strong>${data.refundAmount === null ? "Chưa có dữ liệu" : currency(data.refundAmount)}</strong></div></div>`;
}

function exportExcel() {
  if (!state.report?.overview) { notifyError("Nhóm báo cáo tổng quan chưa tải xong."); return; }
  const r = state.report; const rows = [["Nhóm", "Chỉ số", "Giá trị"],
    ["Khoảng thời gian", `${r.period.dateFrom} - ${r.period.dateTo}`, ""],
    ["Tổng quan", "Doanh thu đã thanh toán", r.overview.revenue], ["Tổng quan", "Tổng đơn", r.overview.totalOrders],
    ["Tổng quan", "Đơn hoàn tất", r.overview.completedOrders], ["Tổng quan", "Đơn hủy", r.overview.cancelledOrders],
    ["Khách hàng", "Tỷ lệ quay lại (%)", r.customers.repeatRate], ["Khách hàng", "Khách quay lại", r.customers.returning],
    ...(r.trend || []).map((row) => ["Doanh thu theo kỳ", row.bucket, row.revenue]),
    ...(r.products?.bestSelling || []).map((row) => ["Sản phẩm bán chạy", row.productName, `${row.quantity} sản phẩm · ${row.revenue} VND`]),
    ...(r.products?.slowSelling || []).map((row) => ["Sản phẩm bán chậm", row.productName, `${row.quantity} sản phẩm`]),
    ...(r.products?.byCategory || []).map((row) => ["Danh mục", row.name, `${row.revenue} VND`]),
    ...(r.products?.byBrand || []).map((row) => ["Thương hiệu", row.name, `${row.revenue} VND`])];
  if (r.cost?.available) rows.push(["Tài chính", "Giá vốn", r.cost.cost], ["Tài chính", "Lợi nhuận gộp", r.cost.grossProfit]);
  if (r.cod) rows.push(["COD", "Đã thu", r.cod.collected], ["COD", "Chờ đối soát", r.cod.awaitingReconciliation], ["COD", "Đã đối soát", r.cod.reconciled]);
  if (r.returns) rows.push(["Đổi trả", "Số yêu cầu", r.returns.requests], ["Hoàn tiền", "Số tiền đã hoàn", r.returns.refundAmount ?? "Chưa có dữ liệu"]);
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = `nl-store-report-${r.period.dateFrom}-${r.period.dateTo}.csv`; link.click(); URL.revokeObjectURL(url);
}

function compare(current, previous) { if (!previous) return ""; const change = (current - previous) * 100 / previous; if (previous === 0) return current ? "+100% so với kỳ trước" : "0% so với kỳ trước"; return `${change < 0 ? "−" : "+"}${Math.abs(change).toFixed(1)}% so với kỳ trước`; }
function empty(message) { return `<div class="reports-empty">${escape(message)}</div>`; }
function unavailable(message) { return `<div class="reports-unavailable"><span class="reports-unavailable-icon"><i class="fa-solid fa-database" aria-hidden="true"></i></span><strong>Dữ liệu chưa khả dụng</strong><p>${escape(message)}</p></div>`; }
function currency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function shortCurrency(value) { return new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value || 0)); }
function number(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function localDate(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function formatDateOnly(value) { return new Date(`${value}T00:00:00`).toLocaleDateString("vi-VN"); }
function csvCell(value) { let text = String(value ?? ""); if (/^[\s]*[=+@]/.test(text) || /^[\s]*-[^\d]/.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; }
function escape(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char])); }
