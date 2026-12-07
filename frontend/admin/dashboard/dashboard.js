import { notifyError } from "../../assets/js/notify.js";
import { loadTemplate } from "../router/template-cache.js";
import { API_CONFIG } from "../services/api/api.config.js?v=20261202-csrf-v1";
import { dashboardService } from "../services/dashboard.service.js";
import { formatOrderStatus, formatPaymentMethod, formatPaymentStatus } from "../utils/payment-formatters.js";

const API_ORIGIN = new URL(API_CONFIG.baseURL).origin;
const PLACEHOLDER_IMAGE = "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 160 160'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' x2='1' y1='0' y2='1'%3E%3Cstop stop-color='%23f8fafc'/%3E%3Cstop offset='1' stop-color='%23e2e8f0'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='160' height='160' rx='28' fill='url(%23g)'/%3E%3Cpath d='M55 101l13-22 11 16 10-12 16 18H55z' fill='%23cbd5e1'/%3E%3Ccircle cx='100' cy='59' r='11' fill='%23cbd5e1'/%3E%3C/svg%3E";
const STATUS_ORDER = ["pending", "confirmed", "processing", "shipping", "completed", "cancelled"];
const PAYMENT_METHODS = [
  { key: "cod", aliases: ["cod"], label: formatPaymentMethod("cod"), icon: "fa-money-bill-wave", tone: "cash" },
  { key: "bank_transfer", aliases: ["bank_transfer", "bank", "BANK_PERSONAL_QR", "BANK_TRANSFER", "BANK_QR"], label: formatPaymentMethod("bank_transfer"), icon: "fa-building-columns", tone: "bank" },
  { key: "momo", aliases: ["momo", "MOMO_PERSONAL_QR"], label: formatPaymentMethod("momo"), icon: "fa-wallet", tone: "momo" },
  { key: "credit_card", aliases: ["credit_card", "CREDIT_CARD", "CREDIT_CARD_DEMO"], label: formatPaymentMethod("credit_card"), icon: "fa-credit-card", tone: "card" }
];
const STATUS_META = {
  pending: { label: formatOrderStatus("pending"), icon: "fa-comment-dots", tone: "pending", color: "#3478f6" },
  confirmed: { label: formatOrderStatus("confirmed"), icon: "fa-box", tone: "confirmed", color: "#f59e0b" },
  processing: { label: formatOrderStatus("processing"), icon: "fa-hourglass-half", tone: "processing", color: "#8b5cf6" },
  shipping: { label: formatOrderStatus("shipping"), icon: "fa-truck-fast", tone: "shipping", color: "#06a6c7" },
  completed: { label: formatOrderStatus("completed"), icon: "fa-circle-check", tone: "completed", color: "#20a66a" },
  cancelled: { label: formatOrderStatus("cancelled"), icon: "fa-circle-xmark", tone: "cancelled", color: "#ef5264" }
};

let dashboardState = null;
let dashboardError = null;

export function createDashboard() {
  return loadTemplate(new URL("./index.html", import.meta.url));
}

export function initDashboard(root = document) {
  renderDashboard(root, dashboardState || emptyDashboard());
  reloadDashboard(root);

  root.querySelector("[data-dashboard-error]")?.addEventListener("click", async (event) => {
    if (!event.target.closest("[data-dashboard-retry]")) return;
    await reloadDashboard(root);
  });

  root.querySelector("[data-dashboard-days]")?.addEventListener("change", async (event) => {
    const select = event.currentTarget;
    select.disabled = true;
    try {
      const response = await dashboardService.getRevenue({ days: select.value }, silentErrors());
      dashboardState = { ...(dashboardState || emptyDashboard()), revenueChart: response.data?.revenueChart || [] };
      renderRevenueChart(root, dashboardState.revenueChart);
    } catch (error) {
      notifyError(getErrorMessage(error));
    } finally {
      select.disabled = false;
    }
  });
}

async function reloadDashboard(root) {
  setBusy(root, true);
  try {
    dashboardState = (await dashboardService.getOverview(
      { days: root.querySelector("[data-dashboard-days]")?.value || 7, topLimit: 5, recentLimit: 10 },
      silentErrors()
    )).data;
    dashboardError = null;
    hideError(root);
    renderDashboard(root, dashboardState || emptyDashboard());
  } catch (error) {
    if (error?.isCanceled || error?.code === "NAVIGATION_ABORT" || !root.isConnected) return;
    dashboardError = error;
    renderError(root, error);
  } finally {
    setBusy(root, false);
  }
}

function renderDashboard(root, data) {
  hideError(root);
  renderSummary(root, data.summary || {});
  renderSecondarySummary(root, data.summary || {});
  renderRevenueChart(root, data.revenueChart || []);
  renderOrdersByStatus(root, data.ordersByStatus || []);
  renderPaymentsByMethod(root, data.paymentsByMethod || []);
  renderTopProducts(root, data.topProducts || []);
  renderRecentOrders(root, data.recentOrders || []);
  bindImageFallback(root);
}

function renderSecondarySummary(root, summary) {
  const target = root.querySelector("[data-dashboard-secondary]");
  if (!target) return;
  const items = [
    ["\u0110\u01a1n h\u00f4m nay", summary.todayOrders, "fa-receipt", "orders", "\u0110\u01a0N H\u00c0NG"],
    ["\u0110\u01a1n \u0111\u00e3 thanh to\u00e1n", summary.paidOrders, "fa-wallet", "paid", "THANH TO\u00c1N"],
    ["\u0110\u01a1n ch\u01b0a thanh to\u00e1n", summary.unpaidOrders, "fa-clock", "unpaid", "C\u1ea6N THEO D\u00d5I"],
    ["Kh\u00e1ch h\u00e0ng", summary.totalCustomers, "fa-users", "customers", "T\u1ec6P KH\u00c1CH H\u00c0NG"],
    ["S\u1ea3n ph\u1ea9m", summary.totalProducts, "fa-box", "products", "KHO S\u1ea2N PH\u1ea8M"]
  ];
  target.innerHTML = `
    <div class="dashboard-ops-overview">
      <div class="dashboard-ops-overview__header">
        <div class="dashboard-ops-overview__heading-copy">
          <span class="dashboard-ops-overview__eyebrow">T\u1ed4NG QUAN V\u1eacN H\u00c0NH</span>
          <strong class="dashboard-ops-overview__subtitle">\u0110\u01a1n h\u00e0ng, kh\u00e1ch h\u00e0ng &amp; s\u1ea3n ph\u1ea9m</strong>
          <span class="dashboard-ops-overview__description">N\u1eafm nhanh nh\u1ecbp ho\u1ea1t \u0111\u1ed9ng v\u00e0 quy m\u00f4 c\u1eeda h\u00e0ng.</span>
        </div>
        <div class="dashboard-ops-overview__badge" role="note" aria-label="5 ch\u1ec9 s\u1ed1 ch\u00ednh">
          <span class="dashboard-ops-overview__badge-icon" aria-hidden="true"><i class="fa-solid fa-layer-group"></i></span>
          <span class="dashboard-ops-overview__badge-copy"><strong>05</strong><small>CH\u1ec8 S\u1ed0 CH\u00cdNH</small></span>
        </div>
      </div>
      <div class="dashboard-ops-overview__grid">
        ${items.map(([label, value, icon, tone, category]) => `
          <article class="dashboard-ops-stat is-${tone}">
            <div class="dashboard-ops-stat__top">
              <span class="dashboard-ops-stat__icon" aria-hidden="true"><i class="fa-solid ${icon}"></i></span>
              <span class="dashboard-ops-stat__category">${category}</span>
            </div>
            <div class="dashboard-ops-stat__content">
              <span class="dashboard-ops-stat__label">${label}</span>
              <strong class="dashboard-ops-stat__value">${formatNumber(value)}</strong>
            </div>
          </article>
        `).join("")}
      </div>
    </div>
  `;
}

function renderSummary(root, summary) {
  const target = root.querySelector("[data-dashboard-stats]");
  if (!target) return;
  const revenueCards = [
    ["Tổng doanh thu", formatCurrency(summary.totalRevenue), "fa-coins"],
    ["Doanh thu hôm nay", formatCurrency(summary.todayRevenue), "fa-calendar-day"],
    ["Doanh thu tháng này", formatCurrency(summary.monthRevenue), "fa-chart-line"]
  ];
  const orderCards = [
    ["Tổng đơn hàng", formatNumber(summary.totalOrders), "fa-bag-shopping"],
    ["Đơn chờ xác nhận", formatNumber(summary.pendingOrders), "fa-clock"],
    ["Đơn đang giao", formatNumber(summary.shippingOrders), "fa-truck-fast"],
    ["Đơn hoàn thành", formatNumber(summary.completedOrders), "fa-circle-check"],
    ["Đơn đã hủy", formatNumber(summary.cancelledOrders), "fa-circle-xmark"]
  ];
  const renderCard = ([label, value, icon], tone = "") => `<article class="stat-card ${tone}"><span class="stat-icon"><i class="fa-solid ${icon}" aria-hidden="true"></i></span><div><p class="stat-label">${label}</p><strong class="stat-value">${value}</strong></div></article>`;
  target.innerHTML = `<div class="dashboard-kpi-group is-revenue"><div class="dashboard-kpi-group-title"><span>Doanh thu</span></div><div class="dashboard-kpi-items">${revenueCards.map((card) => renderCard(card, "is-primary")).join("")}</div></div><div class="dashboard-kpi-group is-orders"><div class="dashboard-kpi-group-title"><span>Đơn hàng</span></div><div class="dashboard-kpi-items">${orderCards.map((card) => renderCard(card)).join("")}</div></div>`;
}

function renderRevenueChart(root, rows) {
  const target = root.querySelector("[data-revenue-chart]");
  if (!target) return;
  if (!rows.length) {
    target.innerHTML = emptyState("Chưa có dữ liệu doanh thu.");
    return;
  }
  const totalRevenue = rows.reduce((sum, row) => sum + Number(row.revenue || 0), 0);
  const averageRevenue = rows.length ? totalRevenue / rows.length : 0;
  const maxRevenue = Math.max(...rows.map((row) => Number(row.revenue || 0)), 1);
  const peakRow = rows.reduce((peak, row) => Number(row.revenue || 0) > Number(peak?.revenue || 0) ? row : peak, null);
  const peakRevenue = Number(peakRow?.revenue || 0);
  target.innerHTML = `<div class="revenue-summary"><article><span>Tổng doanh thu</span><strong>${formatCurrency(totalRevenue)}</strong><i class="fa-solid fa-coins" aria-hidden="true"></i></article><article><span>Trung bình / ngày</span><strong>${formatCurrency(averageRevenue)}</strong><i class="fa-solid fa-chart-line" aria-hidden="true"></i></article></div><div class="revenue-smart-insight"><span class="revenue-smart-insight__icon"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i></span><span class="revenue-smart-insight__copy"><small>Ngày doanh thu cao nhất</small><strong>${peakRevenue > 0 ? `${escapeHtml(formatDateOnly(peakRow.date))} · ${formatCurrency(peakRevenue)}` : "Chưa phát sinh doanh thu trong kỳ"}</strong></span><span class="revenue-smart-insight__badge">${peakRevenue > 0 ? "ĐIỂM SÁNG" : "ĐANG THEO DÕI"}</span></div><div class="revenue-bars-inner" role="list" aria-label="Biểu đồ cột doanh thu theo ngày">${rows.map((row) => {
    const revenue = Number(row.revenue || 0);
    const height = revenue > 0 ? Math.max(8, (revenue / maxRevenue) * 100) : 2;
    const isPeak = peakRevenue > 0 && row === peakRow;
    const detail = `${formatDateOnly(row.date)}: ${formatCurrency(revenue)} (${formatNumber(row.orders)} đơn)`;
    return `<div class="revenue-column${isPeak ? " is-peak" : ""}" role="listitem" tabindex="0" aria-label="${escapeHtml(detail)}" title="${escapeHtml(detail)}"><strong>${formatCompactCurrency(revenue)}</strong><div class="revenue-track"><span style="height:${height}%"></span></div><small>${formatShortDate(row.date)}</small></div>`;
  }).join("")}</div>`;
}

function renderOrdersByStatus(root, rows) {
  const target = root.querySelector("[data-orders-status]");
  if (!target) return;
  const totals = new Map(rows.map((row) => [normalizeKey(row.status), Number(row.total || 0)]));
  const grandTotal = STATUS_ORDER.reduce((sum, status) => sum + Number(totals.get(status) || 0), 0);
  const statuses = STATUS_ORDER.map((status) => ({
    status,
    ...STATUS_META[status],
    total: Math.max(0, Number(totals.get(status) || 0))
  }));
  let cursor = 0;
  const gradientStops = statuses.filter((item) => item.total > 0).map((item, index, activeStatuses) => {
    const start = cursor;
    cursor = index === activeStatuses.length - 1 ? 360 : cursor + (item.total / grandTotal) * 360;
    return `${item.color} ${start}deg ${cursor}deg`;
  });
  const gradient = grandTotal ? `conic-gradient(${gradientStops.join(", ")})` : "conic-gradient(#e8edf5 0deg 360deg)";
  const leading = statuses.reduce((top, item) => item.total > (top?.total || 0) ? item : top, null);
  const leadingPercent = leading && grandTotal ? Math.round((leading.total / grandTotal) * 100) : 0;
  target.innerHTML = `<div class="status-chart-layout"><div class="status-donut-wrap"><div class="status-donut" role="img" aria-label="Phân bổ ${formatNumber(grandTotal)} đơn hàng theo trạng thái" style="--status-chart-gradient:${gradient}"><div class="status-donut-center"><strong>${formatNumber(grandTotal)}</strong><span>đơn hàng</span></div></div><span class="status-donut-caption"><i class="fa-solid fa-chart-pie" aria-hidden="true"></i> Toàn cảnh đơn hàng</span></div><ul class="status-chart-legend" aria-label="Chú giải trạng thái đơn hàng">${statuses.map((item) => {
    const percent = grandTotal ? Math.round((item.total / grandTotal) * 100) : 0;
    return `<li class="status-chart-legend__item" style="--status-color:${item.color}"><span class="status-chart-legend__dot" aria-hidden="true"></span><span class="status-chart-legend__copy"><strong>${escapeHtml(item.label)}</strong><small>${formatNumber(item.total)} đơn</small></span><b>${percent}%</b></li>`;
  }).join("")}</ul></div><div class="status-chart-insight"><span class="status-chart-insight__icon"><i class="fa-solid fa-lightbulb" aria-hidden="true"></i></span><span class="status-chart-insight__copy"><small>Trạng thái nổi bật</small><strong>${leading && grandTotal ? escapeHtml(leading.label) : "Chưa có dữ liệu đơn hàng"}</strong><span>${leading && grandTotal ? `Chiếm ${leadingPercent}% tổng đơn · ${formatNumber(leading.total)} đơn` : "Biểu đồ sẽ cập nhật khi có đơn mới."}</span></span><i class="fa-solid fa-arrow-trend-up status-chart-insight__arrow" aria-hidden="true"></i></div>`;
}

function renderPaymentsByMethod(root, rows) {
  const target = root.querySelector("[data-payment-methods]");
  if (!target) return;
  const buckets = new Map(PAYMENT_METHODS.map((method) => [method.key, { ...method, total: 0, amount: 0 }]));
  const extras = [];
  rows.forEach((row) => {
    const key = resolvePaymentBucket(row.method);
    const total = Number(row.total || 0);
    const amount = Number(row.amount || 0);
    if (key && buckets.has(key)) {
      const bucket = buckets.get(key);
      bucket.total += total;
      bucket.amount += amount;
    } else if (total > 0 || amount > 0) {
      extras.push({ key: normalizeKey(row.method) || "unknown", label: paymentMethodLabel(row.method), icon: "fa-credit-card", tone: "other", total, amount });
    }
  });
  const methods = [...buckets.values(), ...extras];
  const maxTotal = Math.max(...methods.map((method) => Number(method.total || 0)), 1);
  const totalOrders = methods.reduce((sum, method) => sum + Number(method.total || 0), 0);
  const totalAmount = methods.reduce((sum, method) => sum + Number(method.amount || 0), 0);
  target.innerHTML = `${methods.map((method) => {
    const percent = (Number(method.total || 0) / maxTotal) * 100;
    return `<div class="payment-row is-${method.tone}"><span class="payment-icon"><i class="fa-solid ${method.icon}" aria-hidden="true"></i></span><span class="payment-name">${escapeHtml(method.label)}</span><span class="dashboard-progress"><i style="width:${percent}%"></i></span><strong>${formatNumber(method.total)} đơn</strong><b>${formatCurrency(method.amount)}</b></div>`;
  }).join("")}<div class="payment-total"><span>Tổng cộng</span><strong>${formatNumber(totalOrders)} đơn</strong><b>${formatCurrency(totalAmount)}</b></div>`;
}

function renderTopProducts(root, products) {
  const target = root.querySelector("[data-top-products]");
  if (!target) return;
  const topFive = [...products]
    .sort((a, b) => Number(b.totalQuantity || 0) - Number(a.totalQuantity || 0) || Number(b.totalRevenue || 0) - Number(a.totalRevenue || 0))
    .slice(0, 5);
  if (!topFive.length) {
    target.innerHTML = `${emptyState("Chưa có sản phẩm bán chạy từ đơn hoàn thành và đã thanh toán.")}<a class="top-products-link" href="#products" data-page="products">Xem tất cả sản phẩm <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></a>`;
    return;
  }
  const maxQuantity = Math.max(...topFive.map((product) => Number(product.totalQuantity || 0)), 1);
  target.innerHTML = `${topFive.map((product, index) => renderTopProduct(product, index, maxQuantity)).join("")}<a class="top-products-link" href="#products" data-page="products">Xem tất cả sản phẩm <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></a>`;
}

function renderTopProduct(product, index, maxQuantity) {
  const rank = index + 1;
  const quantity = Number(product.totalQuantity || 0);
  const percent = Math.max(0, Math.min(100, maxQuantity ? (quantity / maxQuantity) * 100 : 0));
  const rankClass = rank === 1 ? "gold" : rank === 2 ? "silver" : rank === 3 ? "bronze" : "blue";
  const crown = rank === 1 ? '<i class="fa-solid fa-crown" aria-hidden="true"></i>' : "";
  return `<article class="top-product-row is-${rankClass}">
    <span class="top-product-rank">${crown}<b>${rank}</b></span>
    <img class="top-product-image" src="${globalThis.FASHION_IMAGE_PLACEHOLDER || PLACEHOLDER_IMAGE}" data-product-image-src="${escapeHtml(resolveImageUrl(product.productImageUrl))}" alt="${escapeHtml(product.productName || "Sản phẩm")}" loading="lazy" decoding="async" data-product-image data-dashboard-image>
    <div class="top-product-info">
      <strong title="${escapeHtml(product.productName || "Sản phẩm")}">${escapeHtml(product.productName || "Sản phẩm")}</strong>
      <span>SKU: ${escapeHtml(product.productSku || "—")}</span>
      <small><i class="fa-solid fa-bag-shopping" aria-hidden="true"></i> Đã bán <b>${formatNumber(quantity)}</b></small>
    </div>
    <div class="top-product-progress"><span><i style="width:${percent}%"></i></span><small>${Math.round(percent)}%</small></div>
    <div class="top-product-revenue"><span>Doanh thu</span><strong>${formatCurrency(product.totalRevenue)}</strong>${renderTrend(product)}</div>
  </article>`;
}

function renderTrend(product) {
  const trend = product.trendPercent ?? product.growthPercent ?? product.revenueTrendPercent;
  if (trend === undefined || trend === null || trend === "") return "";
  const value = Number(trend);
  if (!Number.isFinite(value)) return "";
  const direction = value >= 0 ? "up" : "down";
  return `<em class="top-product-trend is-${direction}"><i class="fa-solid fa-arrow-${direction}" aria-hidden="true"></i>${Math.abs(value).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%</em>`;
}

function renderRecentOrders(root, orders) {
  const target = root.querySelector("[data-recent-orders]");
  if (!target) return;
  target.innerHTML = orders.length ? orders.map((order) => `<tr><td><strong>${escapeHtml(order.orderCode || "—")}</strong></td><td>${escapeHtml(order.customerName || "—")}</td><td><strong>${formatCurrency(order.grandTotal)}</strong></td><td><span class="dashboard-badge is-${escapeHtml(normalizeKey(order.paymentStatus) || "neutral")}">${escapeHtml(paymentStatusLabel(order.paymentStatus))}</span><small>${escapeHtml(paymentMethodLabel(order.paymentMethod))}</small></td><td><span class="dashboard-badge is-${escapeHtml(normalizeKey(order.status) || "neutral")}">${escapeHtml(orderStatusLabel(order.status))}</span></td><td>${formatDate(order.createdAt)}</td><td><a href="#orders/${order.id}" data-page="orders/${order.id}">Chi tiết</a></td></tr>`).join("") : `<tr><td colspan="7">${emptyState("Chưa có đơn hàng.")}</td></tr>`;
}

function renderError(root, error) {
  const target = root.querySelector("[data-dashboard-error]");
  if (!target) return;
  target.hidden = false;
  target.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i><div><strong>Không thể tải dashboard</strong><p>${escapeHtml(getErrorMessage(error))}</p></div><button type="button" data-dashboard-retry>Thử lại</button>`;
  root.querySelector("[data-dashboard-stats]").innerHTML = "";
  root.querySelector("[data-dashboard-secondary]").innerHTML = "";
  root.querySelectorAll("[data-revenue-chart], [data-orders-status], [data-payment-methods], [data-top-products], [data-recent-orders]").forEach((element) => { element.innerHTML = ""; });
}

function hideError(root) { const target = root.querySelector("[data-dashboard-error]"); if (target) { target.hidden = true; target.innerHTML = ""; } }
function bindImageFallback(root) { root.querySelectorAll("[data-dashboard-image]").forEach((image) => image.addEventListener("error", () => { image.src = PLACEHOLDER_IMAGE; }, { once: true })); }
function getErrorMessage(error) { if (error?.status === 401) return "Phiên đăng nhập hết hạn, vui lòng đăng nhập lại."; if (error?.status === 403) return "Bạn không có quyền xem dashboard."; if (error?.status >= 500) return "Lỗi hệ thống, vui lòng thử lại."; return error?.message || "Không thể tải dữ liệu dashboard."; }
function emptyDashboard() { return { summary: {}, revenueChart: [], ordersByStatus: [], paymentsByMethod: [], topProducts: [], recentOrders: [] }; }
function emptyState(message) { return `<p class="dashboard-empty">${escapeHtml(message)}</p>`; }
function silentErrors() { return { showErrorToast: false }; }
function setBusy(root, busy) { root.querySelectorAll("button, select").forEach((element) => { element.disabled = busy; }); }
function resolveImageUrl(url) { if (!url) return PLACEHOLDER_IMAGE; return globalThis.normalizeImageUrl?.(url) ?? url; }
function normalizeKey(value) { return String(value || "").trim().toLowerCase(); }
function resolvePaymentBucket(method) { const normalized = normalizeKey(method); return PAYMENT_METHODS.find((item) => item.aliases.some((alias) => normalizeKey(alias) === normalized))?.key || null; }
function orderStatusLabel(status) { return formatOrderStatus(status); }
function paymentStatusLabel(status) { return formatPaymentStatus(status); }
function paymentMethodLabel(method) { return formatPaymentMethod(method); }
function formatCurrency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function formatCompactCurrency(value) { return new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value || 0)); }
function formatNumber(value) { return new Intl.NumberFormat("vi-VN").format(Number(value || 0)); }
function formatDate(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("vi-VN"); }
function formatDateOnly(value) { const date = new Date(`${value}T00:00:00`); return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("vi-VN"); }
function formatShortDate(value) { const date = new Date(`${value}T00:00:00`); return Number.isNaN(date.getTime()) ? "—" : `${date.getDate()}/${date.getMonth() + 1}`; }
function escapeHtml(value) { return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;"); }
