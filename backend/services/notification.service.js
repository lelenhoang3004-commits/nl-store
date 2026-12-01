import { NotificationRepository } from "../repositories/notification.repository.js";
import { BaseService } from "./base.service.js";
import { AppError } from "../utils/app-error.util.js";

export class NotificationService extends BaseService {
  constructor(repository = new NotificationRepository()) {
    super(repository);
  }

  async listForUser(user, query = {}) {
    const limit = Math.min(Math.max(Number(query.limit || 20), 1), 50);
    const offset = Math.max(Number(query.offset || 0), 0);
    const status = normalizeStatus(query.status || query.filter);
    const [items, unreadCount] = await Promise.all([
      this.repository.findForPrincipal(user, { limit, offset, status }),
      this.repository.countUnreadForPrincipal(user)
    ]);
    return { notifications: items, unreadCount };
  }

  async markRead(id, user) {
    const notificationId = Number(id);
    if (!Number.isInteger(notificationId) || notificationId < 1) {
      throw new AppError("Notification was not found.", 404, "NOTIFICATION_NOT_FOUND");
    }
    const updated = await this.repository.markRead(notificationId, user);
    if (!updated) throw new AppError("Notification was not found.", 404, "NOTIFICATION_NOT_FOUND");
    return { id: notificationId, read: true };
  }

  async markAllRead(user) {
    const updated = await this.repository.markAllRead(user);
    return { updated };
  }

  async notifyAdmin(payload, connection = null) {
    return this.repository.create({ ...payload, audience: "ADMIN", targetType: "role", role: "ADMIN" }, connection);
  }

  async notifyAdminMany(payloads, connection = null) {
    const notifications = Array.isArray(payloads) ? payloads : [];
    return this.repository.createMany(
      notifications.map((payload) => ({ ...payload, audience: "ADMIN", targetType: "role", role: "ADMIN" })),
      connection
    );
  }

  async notifyCustomer(userId, payload, connection = null) {
    if (!userId) return null;
    return this.repository.create({ ...payload, audience: "CUSTOMER", targetType: "user", userId }, connection);
  }

  async notifyAllCustomers(payload, connection = null) {
    return this.repository.create({ ...payload, audience: "CUSTOMER", targetType: "all", role: null, userId: null }, connection);
  }

  async notifyWishlistCustomers(productId, payload, connection = null) {
    const userIds = await this.repository.findWishlistUserIds(productId, connection);
    const results = [];
    for (const userId of userIds) {
      results.push(await this.notifyCustomer(userId, {
        ...payload,
        eventKey: `${payload.eventKey}:user:${userId}`,
        dedupeKey: `${payload.eventKey}:user:${userId}`
      }, connection));
    }
    return results;
  }

  async notifyRole(role, payload, connection = null) {
    return this.repository.create({ ...payload, audience: "ADMIN", targetType: "role", role: String(role || "").toUpperCase() }, connection);
  }
}

function normalizeStatus(value) {
  const status = String(value || "").trim().toLowerCase();
  return ["all", "read", "unread"].includes(status) ? status : "all";
}
