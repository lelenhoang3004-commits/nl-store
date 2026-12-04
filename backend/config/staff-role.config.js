import { AUTH_PERMISSIONS as P } from "./auth.config.js";

export const STAFF_ROLE_PRESETS = Object.freeze({
  product_manager: { label: "Nhân viên quản lý sản phẩm", permissions: [P.DASHBOARD_VIEW, P.PRODUCT_VIEW, P.PRODUCT_CREATE, P.PRODUCT_UPDATE, P.CATEGORY_VIEW, P.CATEGORY_CREATE, P.CATEGORY_UPDATE, P.BRAND_VIEW, P.BRAND_MANAGE] },
  warehouse_manager: { label: "Nhân viên kho hàng", permissions: [P.DASHBOARD_VIEW, P.INVENTORY_VIEW, P.INVENTORY_MANAGE, P.SUPPLIER_VIEW, P.SUPPLIER_MANAGE] },
  order_manager: { label: "Nhân viên xử lý đơn hàng", permissions: [P.DASHBOARD_VIEW, P.ORDER_VIEW, P.ORDER_UPDATE, P.ORDER_MANAGE, P.SHIPPING_VIEW, P.SHIPPING_MANAGE, P.RETURNS_VIEW] },
  customer_support: { label: "Nhân viên chăm sóc khách hàng", permissions: [P.DASHBOARD_VIEW, P.ORDER_VIEW, P.SUPPORT_VIEW, P.SUPPORT_MANAGE, P.SUPPORT_REPLY, P.RETURNS_VIEW] },
  accountant: { label: "Nhân viên kế toán", permissions: [P.DASHBOARD_VIEW, P.PAYMENT_VIEW, P.PAYMENT_UPDATE, P.RETURNS_VIEW] },
  custom: { label: "Quyền tùy chỉnh", permissions: [] }
});

export function getStaffRolePreset(key) { return STAFF_ROLE_PRESETS[String(key || "custom")] || null; }
