/**
 * Backend route registry.
 * Feature routers are mounted here so app.js remains stable as modules grow.
 */
import { Router } from "express";
import authRoutes from "./auth.routes.js";
import adminOrderRoutes from "./admin-order.route.js";
import adminPaymentRoutes from "./admin-payment.route.js";
import adminProductRoutes from "./admin-product.route.js";
import adminInventoryRoutes from "./admin-inventory.route.js";
import adminSupplierRoutes from "./admin-supplier.route.js";
import adminAuditLogRoutes from "./admin-audit-log.route.js";
import adminShippingRoutes from "./admin-shipping.route.js";
import shipperRoutes from "./shipper.route.js";
import returnRoutes from "./return.routes.js";
import adminUserRoutes from "./admin-user.route.js";
import adminVoucherRoutes from "./admin-voucher.route.js";
import adminDashboardRoutes from "./admin-dashboard.route.js";
import adminReportsRoutes from "./admin-reports.route.js";
import adminBrandRoutes from "./admin-brand.route.js";
import adminCmsRoutes from "./admin-cms.route.js";
import adminFlashSaleRoutes from "./admin-flash-sale.route.js";
import adminNewsletterRoutes from "./admin-newsletter.route.js";
import adminRewardsRoutes from "./admin-rewards.route.js";
import adminNotificationRoutes from "./admin-notification.route.js";
import adminSidebarRoutes from "./admin-sidebar.route.js";
import adminCategoryRoutes from "./admin-category.route.js";
import cartRoutes from "./cart.routes.js";
import categoryRoutes from "./category.routes.js";
import cmsRoutes from "./cms.route.js";
import flashSaleRoutes from "./flash-sale.route.js";
import supportRoutes from "./support.route.js";
import chatbotRoutes from "./chatbot.routes.js";
import dashboardRoutes from "./dashboard.routes.js";
import newsletterRoutes from "./newsletter.routes.js";
import notificationRoutes from "./notification.routes.js";
import orderRoutes from "./order.routes.js";
import rewardsRoutes from "./rewards.routes.js";
import paymentRoutes from "./payment.routes.js";
import productRoutes from "./product.routes.js";
import productReviewRoutes from "./product-review.routes.js";
import privateMediaRoutes from "./private-media.route.js";
import securityRoutes from "./security.routes.js";
import uploadRoutes from "./upload.routes.js";
import userRoutes from "./user.routes.js";
import voucherRoutes from "./voucher.routes.js";
import brandRoutes from "./brand.route.js";
import wishlistRoutes from "./wishlist.routes.js";
import sizeAssistantRoutes from "./size-assistant.routes.js";

const router = Router();

router.use("/admin/dashboard", adminDashboardRoutes);
router.use("/admin/reports", adminReportsRoutes);
router.use("/admin/brands", adminBrandRoutes);
router.use("/admin/cms", adminCmsRoutes);
router.use("/admin/flash-sales", adminFlashSaleRoutes);
router.use("/admin/newsletter", adminNewsletterRoutes);
router.use("/admin/rewards", adminRewardsRoutes);
router.use("/admin/notifications", adminNotificationRoutes);
router.use("/admin", adminSidebarRoutes);
router.use("/admin/categories", adminCategoryRoutes);
router.use("/admin/orders", adminOrderRoutes);
router.use("/admin/payments", adminPaymentRoutes);
router.use("/admin/products", adminProductRoutes);
router.use("/admin/inventory", adminInventoryRoutes);
router.use("/admin/suppliers", adminSupplierRoutes);
router.use("/admin/audit-logs", adminAuditLogRoutes);
router.use("/admin/shipping", adminShippingRoutes);
router.use("/admin/users", adminUserRoutes);
router.use("/admin/vouchers", adminVoucherRoutes);
router.use("/auth", authRoutes);
router.use("/cart", cartRoutes);
router.use("/cms", cmsRoutes);
router.use("/brands", brandRoutes);
router.use("/categories", categoryRoutes);
router.use("/chatbot", chatbotRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/newsletter", newsletterRoutes);
router.use("/notifications", notificationRoutes);
router.use("/orders", orderRoutes);
router.use("/rewards", rewardsRoutes);
router.use("/payments", paymentRoutes);
router.use("/returns", returnRoutes);
router.use("/products", productRoutes);
router.use("/size-assistant", sizeAssistantRoutes);
router.use("/promotions", flashSaleRoutes);
router.use("/support", supportRoutes);
router.use("/reviews", productReviewRoutes);
router.use("/media", privateMediaRoutes);
router.use("/wishlist", wishlistRoutes);
router.use("/security", securityRoutes);
router.use("/shipper", shipperRoutes);
router.use("/uploads", uploadRoutes);
router.use("/users", userRoutes);
router.use("/vouchers", voucherRoutes);

export default router;



