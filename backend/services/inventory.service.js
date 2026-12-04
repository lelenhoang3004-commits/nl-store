import crypto from "node:crypto";
import { InventoryRepository } from "../repositories/inventory.repository.js";
import { ProductVariantRepository } from "../repositories/product-variant.repository.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { AppError } from "../utils/app-error.util.js";
import { databaseClient } from "../utils/database.util.js";
import { createPaginationMeta, parsePagination } from "../utils/query-options.util.js";

const LOW_STOCK_THRESHOLD = 5;
const MOVEMENT_TYPES = new Set(["inbound", "outbound", "stocktake"]);

export class InventoryService {
  constructor(repository = new InventoryRepository(), variantRepository = new ProductVariantRepository(), transactionRunner = (callback) => databaseClient.withTransaction(callback)) {
    this.repository = repository;
    this.variantRepository = variantRepository;
    this.transactionRunner = transactionRunner;
    this.auditRepository = repository instanceof InventoryRepository ? auditLogRepository : null;
  }

  async getDashboard(query = {}) {
    const days = [7, 14, 30].includes(Number(query.days)) ? Number(query.days) : 14;
    const [summary, chart, alerts] = await Promise.all([
      this.repository.getSummary(LOW_STOCK_THRESHOLD),
      this.repository.getMovementChart(days),
      this.repository.listItems({ page: 1, limit: 5, status: "low", lowStockThreshold: LOW_STOCK_THRESHOLD })
    ]);
    return { summary, chart: fillChartDays(chart, days), alerts: alerts.items, chartDays: days };
  }

  async listItems(query = {}) {
    const pagination = parsePagination(query);
    const result = await this.repository.listItems({
      ...pagination, search: normalizeSearch(query.search), status: normalizeStatus(query.status),
      categoryId: normalizeOptionalId(query.categoryId), lowStockThreshold: LOW_STOCK_THRESHOLD
    });
    return { items: result.items, pagination: createPaginationMeta(pagination, result.totalItems) };
  }

  async listMovements(query = {}) {
    const pagination = parsePagination(query);
    const result = await this.repository.listMovements({
      ...pagination, search: normalizeSearch(query.search), type: normalizeMovementFilter(query.type),
      dateFrom: normalizeDate(query.dateFrom), dateTo: normalizeDate(query.dateTo)
    });
    return { items: result.items, pagination: createPaginationMeta(pagination, result.totalItems) };
  }

  async exportItems(query = {}) {
    const result = await this.repository.listItems({ search: normalizeSearch(query.search), status: normalizeStatus(query.status), categoryId: normalizeOptionalId(query.categoryId), lowStockThreshold: LOW_STOCK_THRESHOLD, exportAll: true });
    return { headers: ["Sản phẩm", "SKU", "Màu", "Size", "Danh mục", "Tồn kho", "Đã bán", "Trạng thái"], rows: result.items.map((item) => [item.productName, item.sku, item.color || "", item.size || "", item.categoryName || "", item.stock, item.sold, item.stockStatus]) };
  }

  async exportMovements(query = {}) {
    const result = await this.repository.listMovements({ search: normalizeSearch(query.search), type: normalizeMovementFilter(query.type), dateFrom: normalizeDate(query.dateFrom), dateTo: normalizeDate(query.dateTo), exportAll: true });
    return { headers: ["Thời gian", "Sản phẩm", "SKU", "Màu", "Size", "Loại giao dịch", "Biến động", "Tồn trước", "Tồn sau", "Lý do", "Người thực hiện", "Mã đơn"], rows: result.items.map((item) => [item.createdAt, item.product_name, item.sku, item.color || "", item.size || "", item.movement_type, item.quantityDelta, item.stockBefore, item.stockAfter, item.reason || "", item.actor_name, item.order_code || ""]) };
  }

  async adjust(payload = {}, actor = null, existingConnection = null) {
    const type = String(payload.type || "").trim().toLowerCase();
    if (!MOVEMENT_TYPES.has(type)) throw new AppError("Loại giao dịch kho không hợp lệ.", 422, "INVALID_INVENTORY_MOVEMENT_TYPE");
    const productId = positiveId(payload.productId);
    const variantId = payload.variantId === null || payload.variantId === undefined || payload.variantId === "" ? null : positiveId(payload.variantId);
    const amount = Number(payload.quantity);
    if (!productId) throw new AppError("Sản phẩm không hợp lệ.", 422, "INVALID_INVENTORY_PRODUCT");
    if (payload.variantId && !variantId) throw new AppError("SKU biến thể không hợp lệ.", 422, "INVALID_INVENTORY_VARIANT");
    if (!Number.isInteger(amount) || amount < 0 || (type !== "stocktake" && amount <= 0)) throw new AppError("Số lượng phải là số nguyên hợp lệ.", 422, "INVALID_INVENTORY_QUANTITY");
    const reason = String(payload.reason || "").trim();
    if (reason.length < 3 || reason.length > 500) throw new AppError("Vui lòng nhập lý do từ 3 đến 500 ký tự.", 422, "INVALID_INVENTORY_REASON");
    const requestKey = String(payload.requestKey || "").trim();
    if (requestKey.length < 8 || requestKey.length > 128) throw new AppError("Mã yêu cầu kho không hợp lệ.", 422, "INVALID_INVENTORY_REQUEST_KEY");
    const actorId = positiveId(actor?.id) || null;
    const referenceKey = `manual:${actorId || 0}:${requestKey}`;

    const run = async (connection) => {
      const existing = await this.repository.findExistingReference(referenceKey, connection);
      if (existing) return { movement: existing, replayed: true };
      const product = await this.repository.lockProduct(productId, connection);
      if (!product) throw new AppError("Không tìm thấy sản phẩm.", 404, "INVENTORY_PRODUCT_NOT_FOUND");
      let variant = null;
      if (variantId) {
        variant = await this.repository.lockVariant(productId, variantId, connection);
        if (!variant) throw new AppError("Không tìm thấy SKU biến thể.", 404, "INVENTORY_VARIANT_NOT_FOUND");
      } else if (Number(product.variant_count || 0) > 0) {
        throw new AppError("Sản phẩm có biến thể. Hãy chọn đúng SKU, size và màu để cập nhật.", 409, "INVENTORY_VARIANT_REQUIRED");
      }
      const current = Number((variant || product).stock || 0);
      const next = type === "inbound" ? current + amount : type === "outbound" ? current - amount : amount;
      if (next < 0) throw new AppError("Không thể xuất nhiều hơn số lượng tồn hiện tại.", 409, "INVENTORY_STOCK_INSUFFICIENT", { stock: current, requested: amount });
      const delta = next - current;
      if (!await this.repository.updateStock({ productId, variantId, stock: next }, connection)) throw new AppError("Không thể cập nhật tồn kho.", 409, "INVENTORY_UPDATE_FAILED");
      const movementId = await this.repository.insertMovement({
        productId, variantId, sku: (variant || product).sku, productName: product.name,
        size: variant?.size || null, color: variant?.color || null,
        type, delta, stockBefore: current, stockAfter: next, reason, actorId, referenceKey
      }, connection);
      if (this.auditRepository) await this.auditRepository.recordEvent({
        actorId, actorRole: actor?.role || "SYSTEM", module: "inventory", action: "inventory.adjust",
        entityType: variantId ? "variant" : "product", entityId: variantId || productId,
        entityLabel: (variant || product).sku || product.name,
        severity: type === "outbound" ? "warning" : "success",
        summary: type === "inbound" ? "Đã nhập kho." : type === "outbound" ? "Đã xuất kho." : "Đã kiểm kê và điều chỉnh tồn kho.",
        changes: { movementType: type, quantity: Math.abs(delta), stockBefore: current, stockAfter: next }
      }, connection);
      return { movement: { id: movementId, type, delta, stockBefore: current, stockAfter: next }, replayed: false };
    };

    if (existingConnection) return run(existingConnection);
    try {
      return await this.transactionRunner(run);
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      const movement = await this.repository.findExistingReferenceOutsideTransaction(referenceKey);
      if (movement) return { movement, replayed: true };
      throw error;
    }
  }

  async recordOpening({ productId, variantId = null, sku, productName, size = null, color = null, quantity, actorId = null }, connection) {
    if (!Number.isInteger(Number(quantity)) || Number(quantity) <= 0) return null;
    return this.repository.insertMovement({ productId, variantId, sku, productName, size, color, type: "opening", delta: Number(quantity), stockBefore: 0, stockAfter: Number(quantity), reason: "Tồn đầu kỳ khi tạo mới SKU", actorId }, connection);
  }
}

function normalizeSearch(value) { return String(value || "").trim().slice(0, 150); }
function normalizeStatus(value) { return ["low", "out", "available"].includes(String(value || "")) ? String(value) : "all"; }
function normalizeMovementFilter(value) { return ["inbound", "outbound", "stocktake", "sale", "cancellation", "return", "exchange", "opening"].includes(String(value || "")) ? String(value) : "all"; }
function normalizeOptionalId(value) { const parsed = positiveId(value); return parsed || null; }
function positiveId(value) { const parsed = Number(value); return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null; }
function normalizeDate(value) { const text = String(value || ""); return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null; }
function isDuplicateKey(error) { return error?.code === "ER_DUP_ENTRY" || error?.errno === 1062 || /duplicate/i.test(String(error?.message || "")); }
function fillChartDays(chart, days) {
  const byDate = new Map(chart.map((item) => [dateKey(item.date), item]));
  const result = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(); date.setDate(date.getDate() - offset);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    result.push(byDate.get(key) || { date: key, inbound: 0, outbound: 0 });
  }
  return result;
}
function dateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.valueOf()) ? String(value || "") : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function createInventoryRequestKey() { return crypto.randomUUID(); }
