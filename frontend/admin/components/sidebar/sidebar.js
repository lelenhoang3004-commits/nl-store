import { filterMenuByPermission } from "../../permissions/access-control.js";
import { PERMISSIONS } from "../../permissions/permissions.js";
import { getCurrentUser, isAuthenticated } from "../../permissions/user-session.js";
import { sidebarCountsService } from "../../services/sidebar-counts.service.js";

const REFRESH_INTERVAL_MS = 60000;

const BADGE_CONFIG = Object.freeze({
  products: {
    key: "products_attention",
    title: (count) => `${count} s\u1ea3n ph\u1ea9m c\u1ea7n ki\u1ec3m tra t\u1ed3n kho`,
    aria: (count) => `${count} s\u1ea3n ph\u1ea9m c\u1ea7n ki\u1ec3m tra t\u1ed3n kho`
  },
  orders: {
    key: "pending_orders",
    title: (count) => `${count} \u0111\u01a1n h\u00e0ng \u0111ang ch\u1edd x\u00e1c nh\u1eadn`,
    aria: (count) => `${count} \u0111\u01a1n h\u00e0ng \u0111ang ch\u1edd x\u00e1c nh\u1eadn`
  },
  payments: {
    key: "pending_payments",
    title: (count) => `${count} giao d\u1ecbch \u0111ang ch\u1edd x\u00e1c nh\u1eadn`,
    aria: (count) => `${count} giao d\u1ecbch \u0111ang ch\u1edd x\u00e1c nh\u1eadn`
  },
  emails: {
    key: "unread_newsletter",
    title: (count) => `${count} \u0111\u0103ng k\u00fd email m\u1edbi`,
    aria: (count) => `${count} \u0111\u0103ng k\u00fd email m\u1edbi`
  }
});

export const adminMenuGroups = [
  {
    id: "overview",
    label: "Tổng quan",
    items: [
      { page: "dashboard", icon: "fa-table-cells-large", label: "Bảng điều khiển", permissions: [PERMISSIONS.DASHBOARD_VIEW] },
      { page: "reports", icon: "fa-chart-line", label: "Báo cáo và thống kê", permissions: [PERMISSIONS.DASHBOARD_VIEW] }
    ]
  },
  {
    id: "catalog",
    label: "Sản phẩm & kho hàng",
    items: [
      { page: "products", icon: "fa-shirt", label: "Quản lý sản phẩm", badgeKey: "products", permissions: [PERMISSIONS.PRODUCT_VIEW] },
      { page: "size-charts", icon: "fa-ruler-combined", label: "B\u1ea3ng k\u00edch th\u01b0\u1edbc", permissions: [PERMISSIONS.PRODUCT_VIEW] },
      { page: "inventory", icon: "fa-boxes-stacked", label: "Quản lý kho hàng", permissions: [PERMISSIONS.INVENTORY_VIEW] },
      { page: "suppliers", icon: "fa-truck-field", label: "Quản lý nhà cung cấp", permissions: [PERMISSIONS.SUPPLIER_VIEW, PERMISSIONS.INVENTORY_VIEW], permissionMode: "any" },
      { page: "categories", icon: "fa-tags", label: "Quản lý danh mục", permissions: [PERMISSIONS.CATEGORY_VIEW] },
      { page: "brands", icon: "fa-copyright", label: "Quản lý thương hiệu", permissions: [PERMISSIONS.BRAND_VIEW] },
      { page: "reviews", icon: "fa-star", label: "Quản lý đánh giá", permissions: [PERMISSIONS.REVIEW_MANAGE] }
    ]
  },
  {
    id: "fulfillment",
    label: "Đơn hàng & vận chuyển",
    items: [
      { page: "orders", icon: "fa-box-open", label: "Quản lý đơn hàng", badgeKey: "orders", permissions: [PERMISSIONS.ORDER_VIEW] },
      { page: "shipping", icon: "fa-truck-fast", label: "Quản lý vận chuyển", permissions: [PERMISSIONS.SHIPPING_VIEW] },
      { page: "payments", icon: "fa-credit-card", label: "Quản lý thanh toán", badgeKey: "payments", permissions: [PERMISSIONS.PAYMENT_VIEW] },
      { page: "returns", icon: "fa-arrow-rotate-left", label: "Đổi trả và hoàn tiền", permissions: [PERMISSIONS.RETURNS_VIEW] }
    ]
  },
  {
    id: "customers",
    label: "Khách hàng & marketing",
    items: [
      { page: "users", icon: "fa-users", label: "Quản lý người dùng", permissions: [PERMISSIONS.USER_VIEW] },
      { page: "vouchers", icon: "fa-ticket", label: "Quản lý mã giảm giá", permissions: [PERMISSIONS.VOUCHER_VIEW] },
      { page: "rewards", icon: "fa-award", label: "Thành viên & tích điểm", permissions: [PERMISSIONS.REWARDS_VIEW] },
      { page: "promotions", icon: "fa-fire", label: "Quản lý khuyến mãi", permissions: [PERMISSIONS.PROMOTION_VIEW] },
      { page: "cms", icon: "fa-table-columns", label: "Quản lý nội dung", permissions: [PERMISSIONS.CMS_VIEW] },
      { page: "support", icon: "fa-headset", label: "Chăm sóc khách hàng", permissions: [PERMISSIONS.SUPPORT_VIEW] },
      { page: "emails", icon: "fa-envelope", label: "Đăng ký Email", badgeKey: "emails", permissions: [PERMISSIONS.EMAIL_VIEW] }
    ]
  },
  {
    id: "system",
    label: "Hệ thống",
    items: [
      { page: "access-control", icon: "fa-shield-halved", label: "Quản lý phân quyền", permissions: [PERMISSIONS.RBAC_MANAGE] },
      { page: "audit-log", icon: "fa-clock-rotate-left", label: "Nhật ký hoạt động", permissions: [PERMISSIONS.AUDIT_VIEW] },
      { page: "settings", icon: "fa-gear", label: "Cài đặt", permissions: [PERMISSIONS.SETTING_VIEW] }
    ]
  }
];

export const adminMenuItems = adminMenuGroups.flatMap((group) => group.items);

let sidebarCounts = {};
let refreshTimer = null;
let refreshInFlight = null;
let focusBound = false;

export function createSidebar(activePage = "dashboard") {
  if (!isAuthenticated()) return createGuestSidebar();

  const currentUser = getCurrentUser();
  const visibleMenuGroups = adminMenuGroups
    .map((group) => ({ ...group, items: filterMenuByPermission(group.items, currentUser) }))
    .filter((group) => group.items.length > 0);
  startAdminSidebarCounts();

  return `
    <div class="sidebar-brand">
      <div class="brand-mark" aria-hidden="true">
        <img src="../assets/images/nl-store-logo.webp?v=20261130-webp-catalog" alt="">
      </div>
      <div class="brand-copy">
        <strong>N&amp;L Store</strong>
        <span>Hệ thống quản trị</span>
      </div>
      <button class="sidebar-collapse-button" type="button" aria-label="Thu gọn sidebar" data-sidebar-collapse>
        <i class="fa-solid fa-angles-left" aria-hidden="true"></i>
      </button>
    </div>

    <nav class="sidebar-nav" aria-label="Admin menu">
      ${visibleMenuGroups.map((group) => `
        <section class="sidebar-group" data-sidebar-group="${group.id}" aria-labelledby="sidebar-group-${group.id}">
          <h2 class="sidebar-group-title" id="sidebar-group-${group.id}">${group.label}</h2>
          ${group.items.map((item) => createMenuItem(item, activePage)).join("")}
        </section>
      `).join("")}
    </nav>

  `;
}

function createGuestSidebar() {
  stopAdminSidebarCounts();

  return `
    <div class="sidebar-brand sidebar-brand-guest">
      <div class="brand-mark" aria-hidden="true">
        <img src="../assets/images/nl-store-logo.webp?v=20261130-webp-catalog" alt="">
      </div>
      <div class="brand-copy">
        <strong>N&amp;L Store</strong>
        <span>Hệ thống quản trị</span>
      </div>
      <button class="sidebar-collapse-button" type="button" aria-label="Thu g&#7885;n sidebar" data-sidebar-collapse>
        <i class="fa-solid fa-angles-left" aria-hidden="true"></i>
      </button>
    </div>

    <div class="sidebar-guest-note">
      <span>Secure Management Portal</span>
      <small>Đăng nhập để truy cập hệ thống quản trị.</small>
    </div>
  `;
}
export function setActiveSidebarItem(page) {
  document.querySelectorAll("[data-page]").forEach((item) => {
    item.classList.toggle("is-active", item.dataset.page === page);
  });
}

export function startAdminSidebarCounts() {
  if (!focusBound) {
    window.addEventListener("focus", handleWindowFocus);
    focusBound = true;
  }
  if (!refreshTimer) {
    refreshTimer = window.setInterval(refreshAdminSidebarCounts, REFRESH_INTERVAL_MS);
  }
  refreshAdminSidebarCounts();
}

export function stopAdminSidebarCounts() {
  if (refreshTimer) {
    window.clearInterval(refreshTimer);
    refreshTimer = null;
  }
  if (focusBound) {
    window.removeEventListener("focus", handleWindowFocus);
    focusBound = false;
  }
  refreshInFlight = null;
  sidebarCounts = {};
  updateSidebarBadges();
}

export async function refreshAdminSidebarCounts() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = sidebarCountsService.getCounts({ showLoading: false, showErrorToast: false })
    .then((response) => {
      sidebarCounts = normalizeCounts(response.data || {});
      updateSidebarBadges();
      return sidebarCounts;
    })
    .catch((error) => {
      sidebarCounts = {};
      updateSidebarBadges();
      if ([401, 403].includes(error?.status)) stopAdminSidebarCounts();
      return sidebarCounts;
    })
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

function handleWindowFocus() {
  refreshAdminSidebarCounts();
}

function createMenuItem(item, activePage) {
  const activeClass = item.page === activePage ? " is-active" : "";
  const badge = item.badgeKey ? createBadge(item.badgeKey) : "";
  const meta = badge ? `<span class="nav-item-meta">${badge}</span>` : "";

  return `
    <a class="nav-item${activeClass}" href="#${item.page}" data-page="${item.page}" title="${item.label}">
      <i class="fa-solid ${item.icon}" aria-hidden="true"></i>
      <span class="nav-label">${item.label}</span>
      ${meta}
    </a>
  `;
}

function createBadge(badgeKey) {
  const config = BADGE_CONFIG[badgeKey];
  if (!config) return "";
  const count = normalizeCount(sidebarCounts[config.key]);
  if (count <= 0) return `<span class="nav-badge" data-sidebar-badge="${badgeKey}" hidden aria-hidden="true"></span>`;
  return renderBadgeElement(badgeKey, count);
}

function updateSidebarBadges() {
  document.querySelectorAll("[data-sidebar-badge]").forEach((badge) => {
    const badgeKey = badge.dataset.sidebarBadge;
    const config = BADGE_CONFIG[badgeKey];
    const count = normalizeCount(sidebarCounts[config?.key]);
    updateSidebarBadge(badge, count, config);
  });
}

function renderBadgeElement(badgeKey, count) {
  const config = BADGE_CONFIG[badgeKey];
  const normalizedCount = normalizeCount(count);
  const title = config.title(normalizedCount);
  const aria = config.aria(normalizedCount);
  return `<span class="nav-badge" data-sidebar-badge="${badgeKey}" title="${title}" aria-label="${aria}">${formatBadgeCount(normalizedCount)}</span>`;
}

function updateSidebarBadge(element, count, config) {
  if (!element || !config || !Number.isFinite(count) || count <= 0) {
    if (element) {
      element.hidden = true;
      element.setAttribute("hidden", "");
      element.setAttribute("aria-hidden", "true");
      element.textContent = "";
      element.removeAttribute("title");
      element.removeAttribute("aria-label");
    }
    return;
  }

  const normalizedCount = Math.floor(count);
  element.hidden = false;
  element.removeAttribute("hidden");
  element.removeAttribute("aria-hidden");
  element.textContent = formatBadgeCount(normalizedCount);
  element.title = config.title(normalizedCount);
  element.setAttribute("aria-label", config.aria(normalizedCount));
}

function normalizeCounts(value) {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.keys(value).map((key) => [key, normalizeCount(value[key])]));
}

function normalizeCount(value) {
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

function formatBadgeCount(count) {
  return count > 99 ? "99+" : String(count);
}
