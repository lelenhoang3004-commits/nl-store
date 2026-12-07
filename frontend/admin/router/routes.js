import { PERMISSIONS } from "../permissions/permissions.js";

function lazyRoute(loadModule, renderName, initName = "", mapRenderArgs = null) {
  let modulePromise = null;
  let moduleValue = null;

  function getModule() {
    if (moduleValue) return moduleValue;
    if (!modulePromise) {
      modulePromise = loadModule()
        .then((module) => {
          moduleValue = module;
          return module;
        })
        .catch((error) => {
          modulePromise = null;
          throw error;
        });
    }
    return modulePromise;
  }

  const render = async (args) => (await getModule())[renderName](mapRenderArgs ? mapRenderArgs(args) : args);
  render.preload = () => Promise.resolve(getModule()).catch(() => null);

  return {
    preload: render.preload,
    render,
    init: initName ? (...args) => moduleValue?.[initName]?.(...args) : undefined
  };
}

const auth = {
  login: lazyRoute(() => import("../auth/auth.js"), "createLoginPage", "initLoginPage"),
  forgotPassword: lazyRoute(() => import("../auth/auth.js"), "createForgotPasswordPage", "initForgotPasswordPage"),
  resetPassword: lazyRoute(() => import("../auth/auth.js"), "createResetPasswordPage", "initResetPasswordPage"),
  changePassword: lazyRoute(() => import("../auth/auth.js"), "createChangePasswordPage", "initChangePasswordPage"),
  lockScreen: lazyRoute(() => import("../auth/auth.js"), "createLockScreenPage", "initLockScreenPage"),
  sessionExpired: lazyRoute(() => import("../auth/auth.js"), "createSessionExpiredPage", "initSessionExpiredPage"),
  forbidden: lazyRoute(() => import("../auth/auth.js"), "createForbiddenPage"),
  notFound: lazyRoute(() => import("../auth/auth.js"), "createNotFoundAuthPage", "", ({ route }) => route),
  serverError: lazyRoute(() => import("../auth/auth.js"), "createServerErrorPage")
};

const pages = {
  activityTimeline: lazyRoute(() => import("../activity-timeline/activity-timeline.js"), "createActivityTimelinePage", "initActivityTimelinePage"),
  auditLog: lazyRoute(() => import("../audit-log/audit-log.js?v=20261206-audit-ux-v3"), "createAuditLogPage", "initAuditLogPage"),
  categories: lazyRoute(() => import("../categories/categories.js"), "createCategoriesPage", "initCategoriesPage"),
  dashboard: lazyRoute(() => import("../dashboard/dashboard.js?v=20261207-smart-charts-v1"), "createDashboard", "initDashboard"),
  brands: lazyRoute(() => import("../brands/brands.js?v=20261206-brand-management-v1"), "createBrandsPage", "initBrandsPage"),
  cms: lazyRoute(() => import("../cms/cms.js?v=20261206-tryon-v1"), "createCmsPage", "initCmsPage"),
  support: lazyRoute(() => import("../support/support.js?v=20261206-support-v1"), "createSupportPage", "initSupportPage"),
  promotions: lazyRoute(() => import("../promotions/promotions.js?v=20261204-promotions-v2"), "createPromotionsPage", "initPromotionsPage"),
  reports: lazyRoute(() => import("../reports/reports.js?v=20261207-period-presets-v1"), "createReportsPage", "initReportsPage"),
  inventory: lazyRoute(() => import("../inventory/inventory.js?v=20261207-chart-date-labels-v1"), "createInventoryPage", "initInventoryPage"),
  suppliers: lazyRoute(() => import("../suppliers/suppliers.js?v=20261204-supplier-management-v1"), "createSuppliersPage", "initSuppliersPage"),
  shipping: lazyRoute(() => import("../shipping/shipping.js?v=20261207-return-logistics-v1"), "createShippingPage", "initShippingPage"),
  orders: lazyRoute(() => import("../orders/orders.js?v=20261206-cod-reconciliation-v1"), "createOrdersPage", "initOrdersPage"),
  payments: lazyRoute(() => import("../payments/payments.js"), "createPaymentsPage", "initPaymentsPage"),
  profile: lazyRoute(() => import("../profile/profile.js"), "createProfilePage", "initProfilePage"),
  products: lazyRoute(() => import("../products/products.js?v=20261205-product-tryon-v5"), "createProductsPage", "initProductsPage"),
  sizeCharts: lazyRoute(() => import("../size-charts/size-charts.js?v=20261206-size-assistant-v1"), "createSizeChartsPage", "initSizeChartsPage"),
  reviews: lazyRoute(() => import("../reviews/reviews.js?v=20261203-rating-trim-v1"), "createReviewsPage", "initReviewsPage"),
  returns: lazyRoute(() => import("../returns/returns.js?v=20261207-exchange-settlement-v1"), "createReturnsPage", "initReturnsPage"),
  users: lazyRoute(() => import("../users/users.js?v=20261204-permission-labels-vi-v1"), "createUsersPage", "initUsersPage"),
  vouchers: lazyRoute(() => import("../vouchers/vouchers.js"), "createVouchersPage", "initVouchersPage"),
  newsletter: lazyRoute(() => import("../newsletter/newsletter.js"), "createNewsletterPage", "initNewsletterPage"),
  rewards: lazyRoute(() => import("../rewards/rewards.js?v=20261205-rewards-v4"), "createRewardsPage", "initRewardsPage"),
  settings: lazyRoute(() => import("../settings/settings.js?v=20261207-ai-toggle-autosave-v1"), "createSettingsPage", "initSettingsPage")
};

export const adminRoutes = [
  {
    path: "login",
    title: "Login",
    breadcrumb: "Login",
    menuKey: null,
    requiresAuth: false,
    permissions: [],
    render: auth.login.render,
    init: auth.login.init
  },
  {
    path: "forgot-password",
    title: "Forgot Password",
    breadcrumb: "Forgot Password",
    menuKey: null,
    requiresAuth: false,
    permissions: [],
    render: auth.forgotPassword.render,
    init: auth.forgotPassword.init
  },
  {
    path: "reset-password",
    title: "Reset Password",
    breadcrumb: "Reset Password",
    menuKey: null,
    requiresAuth: false,
    permissions: [],
    render: auth.resetPassword.render,
    init: auth.resetPassword.init
  },
  {
    path: "change-password",
    title: "Change Password",
    breadcrumb: "Change Password",
    menuKey: null,
    requiresAuth: true,
    permissions: [],
    render: auth.changePassword.render,
    init: auth.changePassword.init
  },
  {
    path: "lock-screen",
    title: "Lock Screen",
    breadcrumb: "Lock Screen",
    menuKey: null,
    requiresAuth: false,
    permissions: [],
    render: auth.lockScreen.render,
    init: auth.lockScreen.init
  },
  {
    path: "session-expired",
    title: "Session Expired",
    breadcrumb: "Session Expired",
    menuKey: null,
    requiresAuth: false,
    permissions: [],
    render: auth.sessionExpired.render,
    init: auth.sessionExpired.init
  },
  {
    path: "dashboard",
    title: "Dashboard",
    breadcrumb: "Dashboard",
    menuKey: "dashboard",
    requiresAuth: true,
    permissions: [PERMISSIONS.DASHBOARD_VIEW],
    render: pages.dashboard.render,
    init: pages.dashboard.init
  },
  {
    path: "reports",
    title: "Báo cáo & thống kê",
    breadcrumb: "Báo cáo & thống kê",
    menuKey: "reports",
    requiresAuth: true,
    permissions: [PERMISSIONS.DASHBOARD_VIEW],
    render: pages.reports.render,
    init: pages.reports.init
  },
  {
    path: "categories",
    aliases: ["category"],
    title: "Quản lý danh mục",
    breadcrumb: "Quản lý danh mục",
    menuKey: "categories",
    requiresAuth: true,
    permissions: [PERMISSIONS.CATEGORY_VIEW],
    render: pages.categories.render,
    init: pages.categories.init
  },
  {
    path: "products",
    aliases: ["product"],
    title: "Quản lý sản phẩm",
    breadcrumb: "Quản lý sản phẩm",
    menuKey: "products",
    requiresAuth: true,
    permissions: [PERMISSIONS.PRODUCT_VIEW],
    render: pages.products.render,
    init: pages.products.init
  },
  {
    path: "brands",
    title: "Quản lý thương hiệu",
    breadcrumb: "Quản lý thương hiệu",
    menuKey: "brands",
    requiresAuth: true,
    permissions: [PERMISSIONS.BRAND_VIEW],
    render: pages.brands.render,
    init: pages.brands.init
  },
  {
    path: "size-charts",
    title: "Bảng kích thước",
    breadcrumb: "Bảng kích thước",
    menuKey: "size-charts",
    requiresAuth: true,
    permissions: [PERMISSIONS.PRODUCT_VIEW],
    render: pages.sizeCharts.render,
    init: pages.sizeCharts.init
  },
  {
    path: "support",
    title: "Chăm sóc khách hàng",
    breadcrumb: "Chăm sóc khách hàng",
    menuKey: "support",
    requiresAuth: true,
    permissions: [PERMISSIONS.SUPPORT_VIEW],
    render: pages.support.render,
    init: pages.support.init
  },
  {
    path: "promotions",
    title: "Khuyến mãi & Flash Sale",
    breadcrumb: "Khuyến mãi & Flash Sale",
    menuKey: "promotions",
    requiresAuth: true,
    permissions: [PERMISSIONS.PROMOTION_VIEW],
    render: pages.promotions.render,
    init: pages.promotions.init
  },
  {
    path: "cms",
    title: "Quản lý nội dung",
    breadcrumb: "Quản lý nội dung",
    menuKey: "cms",
    requiresAuth: true,
    permissions: [PERMISSIONS.CMS_VIEW],
    render: pages.cms.render,
    init: pages.cms.init
  },
  {
    path: "inventory",
    title: "Quản lý kho hàng",
    breadcrumb: "Quản lý kho hàng",
    menuKey: "inventory",
    requiresAuth: true,
    permissions: [PERMISSIONS.INVENTORY_VIEW],
    render: pages.inventory.render,
    init: pages.inventory.init
  },
  {
    path: "suppliers",
    title: "Quản lý nhà cung cấp",
    breadcrumb: "Quản lý nhà cung cấp",
    menuKey: "suppliers",
    requiresAuth: true,
    permissions: [PERMISSIONS.SUPPLIER_VIEW, PERMISSIONS.INVENTORY_VIEW],
    permissionMode: "any",
    render: pages.suppliers.render,
    init: pages.suppliers.init
  },
  {
    path: "reviews",
    title: "Quản lý đánh giá",
    breadcrumb: "Quản lý đánh giá",
    menuKey: "reviews",
    requiresAuth: true,
    permissions: [PERMISSIONS.REVIEW_MANAGE],
    render: pages.reviews.render,
    init: pages.reviews.init
  },
  {
    path: "products/:id",
    title: "Chi tiết sản phẩm",
    breadcrumb: "Chi tiết sản phẩm",
    menuKey: "products",
    requiresAuth: true,
    permissions: [PERMISSIONS.PRODUCT_VIEW],
    render: pages.products.render,
    init: pages.products.init
  },
  {
    path: "users",
    aliases: ["user"],
    title: "Quản lý người dùng",
    breadcrumb: "Quản lý người dùng",
    menuKey: "users",
    requiresAuth: true,
    permissions: [PERMISSIONS.USER_VIEW],
    render: pages.users.render,
    init: pages.users.init
  },
  {
    path: "access-control",
    title: "Quản lý phân quyền",
    breadcrumb: "Quản lý phân quyền",
    menuKey: "access-control",
    requiresAuth: true,
    permissions: [PERMISSIONS.RBAC_MANAGE],
    render: pages.users.render,
    init: pages.users.init
  },
  {
    path: "orders",
    aliases: ["order"],
    title: "Quản lý đơn hàng",
    breadcrumb: "Quản lý đơn hàng",
    menuKey: "orders",
    requiresAuth: true,
    permissions: [PERMISSIONS.ORDER_VIEW],
    render: pages.orders.render,
    init: pages.orders.init
  },
  {
    path: "shipping",
    title: "Quản lý vận chuyển",
    breadcrumb: "Quản lý vận chuyển",
    menuKey: "shipping",
    requiresAuth: true,
    permissions: [PERMISSIONS.SHIPPING_VIEW],
    render: pages.shipping.render,
    init: pages.shipping.init
  },
  {
    path: "returns",
    title: "\u0110\u1ed5i tr\u1ea3 & ho\u00e0n ti\u1ec1n",
    breadcrumb: "\u0110\u1ed5i tr\u1ea3 & ho\u00e0n ti\u1ec1n",
    menuKey: "returns",
    requiresAuth: true,
    permissions: [PERMISSIONS.RETURNS_VIEW],
    render: pages.returns.render,
    init: pages.returns.init
  },
  {
    path: "orders/:id",
    title: "Chi tiết đơn hàng",
    breadcrumb: "Chi tiết đơn hàng",
    menuKey: "orders",
    requiresAuth: true,
    permissions: [PERMISSIONS.ORDER_VIEW],
    render: pages.orders.render,
    init: pages.orders.init
  },
  {
    path: "payments",
    aliases: ["payment"],
    title: "Quản lý thanh toán",
    breadcrumb: "Quản lý thanh toán",
    menuKey: "payments",
    requiresAuth: true,
    permissions: [PERMISSIONS.PAYMENT_VIEW],
    render: pages.payments.render,
    init: pages.payments.init
  },
  {
    path: "vouchers",
    aliases: ["voucher"],
    title: "Quản lý mã giảm giá",
    breadcrumb: "Quản lý mã giảm giá",
    menuKey: "vouchers",
    requiresAuth: true,
    permissions: [PERMISSIONS.VOUCHER_VIEW],
    render: pages.vouchers.render,
    init: pages.vouchers.init
  },
  {
    path: "rewards",
    title: "Thành viên & tích điểm",
    breadcrumb: "Thành viên & tích điểm",
    menuKey: "rewards",
    requiresAuth: true,
    permissions: [PERMISSIONS.REWARDS_VIEW],
    render: pages.rewards.render,
    init: pages.rewards.init
  },
  {
    path: "newsletter",
    aliases: ["emails", "email"],
    title: "Đăng ký Email",
    breadcrumb: "Đăng ký Email",
    menuKey: "emails",
    requiresAuth: true,
    permissions: [PERMISSIONS.EMAIL_VIEW],
    render: pages.newsletter.render,
    init: pages.newsletter.init
  },
  {
    path: "audit-log",
    aliases: ["audit"],
    title: "Nhật ký hoạt động",
    breadcrumb: "Nhật ký hoạt động",
    menuKey: "audit-log",
    requiresAuth: true,
    permissions: [PERMISSIONS.AUDIT_VIEW],
    render: pages.auditLog.render,
    init: pages.auditLog.init
  },
  {
    path: "activity-timeline",
    aliases: ["activity"],
    title: "Activity Timeline",
    breadcrumb: "Activity Timeline",
    menuKey: null,
    requiresAuth: true,
    permissions: [PERMISSIONS.SETTING_VIEW],
    render: pages.activityTimeline.render,
    init: pages.activityTimeline.init
  },
  {
    path: "profile",
    title: "Hồ sơ quản trị",
    breadcrumb: "Hồ sơ quản trị",
    menuKey: null,
    requiresAuth: true,
    permissions: [],
    render: pages.profile.render,
    init: pages.profile.init
  },

  {
    path: "settings",
    title: "Cài đặt",
    breadcrumb: "Cài đặt",
    menuKey: "settings",
    requiresAuth: true,
    permissions: [PERMISSIONS.SETTING_VIEW],
    render: pages.settings.render,
    init: pages.settings.init
  },
  {
    path: "403",
    title: "403",
    breadcrumb: "403",
    menuKey: null,
    requiresAuth: false,
    permissions: [],
    render: auth.forbidden.render
  },
  {
    path: "500",
    title: "500",
    breadcrumb: "500",
    menuKey: null,
    requiresAuth: false,
    permissions: [],
    render: auth.serverError.render
  },
  {
    path: "404",
    title: "404",
    breadcrumb: "404",
    menuKey: null,
    requiresAuth: false,
    permissions: [],
    render: auth.notFound.render
  }
];

export const DEFAULT_ADMIN_ROUTE = "dashboard";
