import crypto from "node:crypto";
import { SupplierRepository } from "../repositories/supplier.repository.js";
import { InventoryRepository } from "../repositories/inventory.repository.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { databaseClient } from "../utils/database.util.js";
import { AppError } from "../utils/app-error.util.js";
import { createPaginationMeta, parsePagination } from "../utils/query-options.util.js";

export class SupplierService {
  constructor(repository = new SupplierRepository(), inventoryRepository = new InventoryRepository(), transactionRunner = (callback) => databaseClient.withTransaction(callback)) {
    this.repository = repository; this.inventory = inventoryRepository; this.transactionRunner = transactionRunner;
    this.auditRepository = repository instanceof SupplierRepository ? auditLogRepository : null;
  }

  dashboard() { return this.repository.dashboard(); }
  async listSuppliers(query = {}) {
    const pagination = parsePagination(query);
    const result = await this.repository.listSuppliers({ ...pagination, search: search(query.search), status: supplierStatus(query.status) });
    return { items: result.items, pagination: createPaginationMeta(pagination, result.totalItems) };
  }
  async exportSuppliers(query = {}) {
    const { items } = await this.repository.listSuppliers({ page: 1, limit: 100, search: search(query.search), status: supplierStatus(query.status), exportAll: true });
    return { headers: ["Mã nhà cung cấp", "Nhà cung cấp", "Người liên hệ", "Điện thoại", "Email", "Địa chỉ", "Trạng thái", "Số SKU", "Số phiếu nhập", "Giá trị nhập", "Công nợ"], rows: items.map((row) => [row.code, row.name, row.contactName, row.phone, row.email, row.address, row.status, row.catalogCount, row.receiptCount, row.receivedValue, row.outstandingDebt]) };
  }
  async productOptions(query = {}) { return this.repository.listProductOptions(search(query.search).slice(0, 80)); }

  async createSupplier(payload, actor) {
    const data = normalizeSupplier(payload); const actorId = positiveId(actor?.id);
    try {
      const id = await this.transactionRunner((connection) => this.repository.createSupplier(data, actorId, connection));
      return this.repository.getSupplier(id);
    } catch (error) { if (isDuplicate(error)) throw conflict("Mã nhà cung cấp đã được sử dụng.", "SUPPLIER_CODE_EXISTS"); throw error; }
  }
  async updateSupplier(idValue, payload) {
    const id = requireId(idValue, "Nhà cung cấp không hợp lệ."); const data = normalizeSupplier(payload);
    const existing = await this.repository.getSupplier(id);
    if (!existing) throw missing("Không tìm thấy nhà cung cấp.", "SUPPLIER_NOT_FOUND");
    try { await this.repository.updateSupplier(id, data); }
    catch (error) { if (isDuplicate(error)) throw conflict("Mã nhà cung cấp đã được sử dụng.", "SUPPLIER_CODE_EXISTS"); throw error; }
    return this.repository.getSupplier(id);
  }
  async setSupplierStatus(idValue, status) {
    const id = requireId(idValue, "Nhà cung cấp không hợp lệ.");
    if (!["active", "inactive"].includes(status)) throw invalid("Trạng thái nhà cung cấp không hợp lệ.");
    if (!await this.repository.getSupplier(id)) throw missing("Không tìm thấy nhà cung cấp.", "SUPPLIER_NOT_FOUND");
    await this.repository.setSupplierStatus(id, status); return this.repository.getSupplier(id);
  }
  async catalog(idValue) {
    const id = requireId(idValue, "Nhà cung cấp không hợp lệ.");
    if (!await this.repository.getSupplier(id)) throw missing("Không tìm thấy nhà cung cấp.", "SUPPLIER_NOT_FOUND");
    return this.repository.getCatalog(id);
  }
  async saveCatalog(idValue, payload) {
    const supplierId = requireId(idValue, "Nhà cung cấp không hợp lệ.");
    const productId = requireId(payload.productId, "Sản phẩm không hợp lệ.");
    const variantId = payload.variantId == null || payload.variantId === "" ? null : requireId(payload.variantId, "Biến thể không hợp lệ.");
    const unitCost = money(payload.unitCost, "Giá nhập không hợp lệ.");
    const minimumOrderQuantity = Number(payload.minimumOrderQuantity || 1);
    if (!Number.isSafeInteger(minimumOrderQuantity) || minimumOrderQuantity < 1 || minimumOrderQuantity > 1000000) throw invalid("Số lượng đặt tối thiểu phải từ 1 trở lên.");
    const supplier = await this.repository.getSupplier(supplierId);
    if (!supplier) throw missing("Không tìm thấy nhà cung cấp.", "SUPPLIER_NOT_FOUND");
    if (supplier.status !== "active") throw conflict("Hãy kích hoạt nhà cung cấp trước khi liên kết sản phẩm.", "SUPPLIER_INACTIVE");
    return this.transactionRunner(async (connection) => {
      const target = await this.repository.lockProductTarget(productId, variantId, connection);
      if (!target || target.deleted_at || target.status === "deleted") throw missing("Sản phẩm hoặc biến thể không tồn tại.", "SUPPLIER_PRODUCT_NOT_FOUND");
      if (variantId && target.variant?.deleted_at) throw missing("Biến thể đã ngừng tồn tại.", "SUPPLIER_VARIANT_NOT_FOUND");
      if (!variantId && Number(target.variant_count || 0) > 0) throw conflict("Sản phẩm có biến thể. Hãy liên kết đúng SKU, size và màu.", "SUPPLIER_VARIANT_REQUIRED");
      const targetKey = variantId ? `V-${variantId}` : `P-${productId}`;
      const catalogId = await this.repository.upsertCatalog({ supplierId, productId, variantId, targetKey,
        supplierSku: optionalText(payload.supplierSku, 120), unitCost, minimumOrderQuantity, preferred: Boolean(payload.preferred) }, connection);
      return this.repository.getCatalogItem(catalogId, connection);
    });
  }
  async removeCatalog(idValue, catalogValue) {
    const supplierId = requireId(idValue, "Nhà cung cấp không hợp lệ."); const catalogId = requireId(catalogValue, "SKU liên kết không hợp lệ.");
    return this.transactionRunner(async (connection) => {
      const [rows] = await connection.execute("SELECT id FROM supplier_catalog WHERE supplier_id = ? AND id = ? FOR UPDATE", [supplierId, catalogId]);
      if (!rows[0]) throw missing("Không tìm thấy SKU đã liên kết.", "SUPPLIER_CATALOG_NOT_FOUND");
      await this.repository.deleteCatalogItem(supplierId, catalogId, connection); return { id: catalogId, removed: true };
    });
  }

  async listReceipts(query = {}) {
    const pagination = parsePagination(query); const supplierId = query.supplierId ? requireId(query.supplierId, "Nhà cung cấp không hợp lệ.") : null;
    const result = await this.repository.listReceipts({ ...pagination, search: search(query.search), status: receiptStatus(query.status), supplierId });
    return { items: result.items, pagination: createPaginationMeta(pagination, result.totalItems) };
  }
  async exportReceipts(query = {}) {
    const result = await this.repository.listReceipts({ page: 1, limit: 100, search: search(query.search), status: receiptStatus(query.status), supplierId: query.supplierId ? requireId(query.supplierId, "Nhà cung cấp không hợp lệ.") : null, exportAll: true });
    return { headers: ["Mã phiếu", "Nhà cung cấp", "Trạng thái", "Số dòng", "Tổng tiền", "Đã thanh toán", "Công nợ", "Ngày tạo", "Ngày nhập kho"], rows: result.items.map((row) => [row.code, row.supplierName, row.status, row.itemCount, row.totalCost, row.amountPaid, Math.max(0, row.totalCost - row.amountPaid), row.createdAt, row.confirmedAt]) };
  }
  async getReceipt(idValue) {
    const id = requireId(idValue, "Phiếu nhập không hợp lệ."); const receipt = await this.repository.getReceipt(id);
    if (!receipt) throw missing("Không tìm thấy phiếu nhập.", "SUPPLIER_RECEIPT_NOT_FOUND"); return receipt;
  }
  async createReceipt(payload, actor) {
    const supplierId = requireId(payload.supplierId, "Nhà cung cấp không hợp lệ.");
    const items = normalizeReceiptItems(payload.items); const note = optionalText(payload.note, 1000);
    const key = String(payload.idempotencyKey || "").trim();
    if (!/^[\w-]{16,80}$/.test(key)) throw invalid("Mã yêu cầu phiếu nhập không hợp lệ.");
    const requestHash = crypto.createHash("sha256").update(JSON.stringify({ supplierId, items: [...items].sort((a, b) => a.catalogId - b.catalogId), note })).digest("hex");
    try {
      const id = await this.transactionRunner(async (connection) => {
        const existing = await this.repository.findReceiptByIdempotencyKey(key, connection);
        if (existing) {
          if (existing.supplierId !== supplierId) throw conflict("Mã yêu cầu đã được sử dụng cho phiếu nhập khác.", "SUPPLIER_RECEIPT_KEY_REUSED");
          if (existing.requestHash && existing.requestHash !== requestHash) throw conflict("Mã yêu cầu đã được dùng với nội dung phiếu nhập khác.", "SUPPLIER_RECEIPT_KEY_REUSED");
          return existing.id;
        }
        const supplier = await this.repository.getSupplier(supplierId, connection, true);
        if (!supplier) throw missing("Không tìm thấy nhà cung cấp.", "SUPPLIER_NOT_FOUND");
        if (supplier.status !== "active") throw conflict("Nhà cung cấp đã ngừng hợp tác.", "SUPPLIER_INACTIVE");
        const catalog = await this.repository.getSupplierCatalogForUpdate(supplierId, items.map((item) => item.catalogId), connection);
        if (catalog.length !== items.length) throw invalid("Một hoặc nhiều sản phẩm không còn liên kết với nhà cung cấp.");
        const catalogById = new Map(catalog.map((row) => [row.id, row]));
        const normalized = items.map((item) => {
          const entry = catalogById.get(item.catalogId);
          if (!entry) throw invalid("SKU trong phiếu nhập không hợp lệ.");
          if (item.quantity < entry.minimumOrderQuantity) throw invalid(`Số lượng ${entry.productSku} thấp hơn mức đặt tối thiểu (${entry.minimumOrderQuantity}).`);
          const unitCost = entry.unitCost;
          return { ...entry, catalogId: item.catalogId, quantity: item.quantity, unitCost, lineTotal: Math.round(unitCost * item.quantity * 100) / 100 };
        });
        const totalCost = Math.round(normalized.reduce((sum, item) => sum + Math.round(item.lineTotal * 100), 0)) / 100;
        if (!Number.isFinite(totalCost) || totalCost > 999999999999.99) throw invalid("Tổng tiền phiếu nhập vượt giới hạn.");
        const receiptCode = `PN-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
        const receiptId = await this.repository.createReceipt({ receiptCode, supplierId, totalCost, idempotencyKey: key, requestHash, note, actorId: positiveId(actor?.id) }, connection);
        for (const item of normalized) await this.repository.insertReceiptItem(receiptId, item, connection);
        return receiptId;
      });
      return this.getReceipt(id);
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      const existing = await this.repository.findReceiptByIdempotencyKey(key);
      if (existing?.supplierId === supplierId && existing.requestHash === requestHash) return this.getReceipt(existing.id);
      throw conflict("Mã phiếu hoặc mã yêu cầu đã được sử dụng.", "SUPPLIER_RECEIPT_DUPLICATE");
    }
  }
  async confirmReceipt(idValue, actor) {
    const receiptId = requireId(idValue, "Phiếu nhập không hợp lệ.");
    const result = await this.transactionRunner(async (connection) => {
      const receipt = await this.repository.getReceiptForUpdate(receiptId, connection);
      if (!receipt) throw missing("Không tìm thấy phiếu nhập.", "SUPPLIER_RECEIPT_NOT_FOUND");
      if (receipt.status === "confirmed") return { id: receiptId, replayed: true };
      if (receipt.status !== "draft") throw conflict("Chỉ xác nhận được phiếu nhập nháp.", "SUPPLIER_RECEIPT_NOT_DRAFT");
      const items = await this.repository.listReceiptItems(receiptId, connection, true);
      if (!items.length) throw conflict("Phiếu nhập chưa có sản phẩm.", "SUPPLIER_RECEIPT_EMPTY");
      const ordered = [...items].sort((a, b) => a.productId - b.productId || (a.variantId || 0) - (b.variantId || 0) || a.id - b.id);
      for (const item of ordered) {
        if (!item.productId) throw conflict(`Không thể nhập kho ${item.sku || item.productName}: sản phẩm đã bị xóa.`, "SUPPLIER_RECEIPT_PRODUCT_MISSING");
        const product = await this.inventory.lockProduct(item.productId, connection);
        if (!product) throw conflict(`Không thể nhập kho ${item.sku || item.productName}: sản phẩm đã bị xóa.`, "SUPPLIER_RECEIPT_PRODUCT_MISSING");
        let variant = null;
        if (item.variantId) {
          variant = await this.inventory.lockVariant(item.productId, item.variantId, connection);
          if (!variant) throw conflict(`Không thể nhập kho SKU ${item.sku}: biến thể đã bị xóa.`, "SUPPLIER_RECEIPT_VARIANT_MISSING");
        } else if (Number(product.variant_count || 0) > 0) throw conflict(`Sản phẩm ${product.name} hiện có biến thể; cần liên kết đúng SKU.`, "SUPPLIER_RECEIPT_VARIANT_REQUIRED");
        const leaf = variant || product; const before = Number(leaf.stock || 0); const after = before + item.quantity;
        if (!Number.isSafeInteger(after) || after > 2147483647) throw conflict("Số lượng tồn vượt giới hạn cho phép.", "SUPPLIER_RECEIPT_STOCK_LIMIT");
        if (!await this.inventory.updateStock({ productId: item.productId, variantId: item.variantId, stock: after }, connection)) throw conflict("Không thể cập nhật tồn kho.", "SUPPLIER_RECEIPT_STOCK_UPDATE_FAILED");
        await this.inventory.insertMovement({ productId: item.productId, variantId: item.variantId, sku: leaf.sku || item.sku,
          productName: product.name || item.productName, size: variant?.size || item.size, color: variant?.color || item.color,
          type: "inbound", delta: item.quantity, stockBefore: before, stockAfter: after,
          reason: `Nhập hàng ${receipt.code} · ${receipt.supplierName}`, actorId: positiveId(actor?.id),
          referenceKey: `supplier-receipt:${receiptId}:item:${item.id}` }, connection);
        await this.repository.updateCurrentCost(item.productId, item.variantId, item.unitCost, connection);
      }
      await this.repository.updateReceiptConfirmed(receiptId, positiveId(actor?.id), connection);
      await this.auditRepository?.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "inventory", action: "inventory.adjust", entityType: "purchase_receipt", entityId: receiptId, entityLabel: receipt.code || String(receiptId), severity: "success", summary: "Phiếu nhập đã xác nhận; tồn kho và lịch sử được cập nhật cùng giao dịch.", changes: { movementType: "inbound", itemCount: ordered.length, status: "draft -> confirmed" } }, connection);
      return { id: receiptId, replayed: false };
    });
    return { ...(await this.getReceipt(receiptId)), replayed: result.replayed };
  }
  async cancelReceipt(idValue) {
    const receiptId = requireId(idValue, "Phiếu nhập không hợp lệ.");
    return this.transactionRunner(async (connection) => {
      const receipt = await this.repository.getReceiptForUpdate(receiptId, connection);
      if (!receipt) throw missing("Không tìm thấy phiếu nhập.", "SUPPLIER_RECEIPT_NOT_FOUND");
      if (receipt.status === "cancelled") return { id: receiptId, status: "cancelled", replayed: true };
      if (receipt.status !== "draft") throw conflict("Phiếu nhập đã ghi kho, không thể hủy. Hãy tạo phiếu xuất điều chỉnh nếu cần.", "SUPPLIER_RECEIPT_ALREADY_CONFIRMED");
      await this.repository.cancelReceipt(receiptId, connection); return { id: receiptId, status: "cancelled", replayed: false };
    });
  }
  async recordPayment(idValue, payload, actor) {
    const receiptId = requireId(idValue, "Phiếu nhập không hợp lệ."); const amount = money(payload.amount, "Số tiền thanh toán không hợp lệ.", 999999999999.99);
    if (amount <= 0) throw invalid("Số tiền thanh toán phải lớn hơn 0.");
    const method = String(payload.method || "bank_transfer").trim().toLowerCase();
    if (!["bank_transfer", "cash", "other"].includes(method)) throw invalid("Phương thức thanh toán không hợp lệ.");
    const reference = optionalText(payload.reference, 120); const note = optionalText(payload.note, 500); const key = String(payload.idempotencyKey || "").trim();
    if (!/^[\w-]{16,80}$/.test(key)) throw invalid("Mã giao dịch thanh toán không hợp lệ.");
    try {
      return await this.transactionRunner(async (connection) => {
        const duplicate = await this.repository.findPaymentByIdempotencyKey(key, connection);
        if (duplicate) {
          if (duplicate.receiptId !== receiptId || duplicate.amount !== amount || duplicate.method !== method || (duplicate.reference || null) !== reference) throw conflict("Mã yêu cầu đã dùng cho khoản thanh toán khác.", "SUPPLIER_PAYMENT_KEY_REUSED");
          return { id: duplicate.id, receiptId, amount: duplicate.amount, replayed: true };
        }
        const receipt = await this.repository.getReceiptForUpdate(receiptId, connection);
        if (!receipt) throw missing("Không tìm thấy phiếu nhập.", "SUPPLIER_RECEIPT_NOT_FOUND");
        if (receipt.status !== "confirmed") throw conflict("Chỉ ghi nhận thanh toán cho phiếu nhập đã xác nhận.", "SUPPLIER_PAYMENT_RECEIPT_NOT_CONFIRMED");
        const nextPaid = Math.round((Number(receipt.amountPaid) + amount) * 100) / 100;
        if (nextPaid > Number(receipt.totalCost)) throw conflict("Số tiền vượt quá công nợ còn lại.", "SUPPLIER_PAYMENT_EXCEEDS_BALANCE", { outstanding: Math.round((Number(receipt.totalCost) - Number(receipt.amountPaid)) * 100) / 100 });
        const id = await this.repository.insertPayment({ receiptId, supplierId: receipt.supplierId, amount, method, reference, idempotencyKey: key, note, actorId: positiveId(actor?.id) }, connection);
        await this.repository.updateAmountPaid(receiptId, nextPaid, connection);
        return { id, receiptId, amount, replayed: false };
      });
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      const duplicate = await this.repository.findPaymentByIdempotencyKey(key);
      if (duplicate?.receiptId === receiptId && duplicate.amount === amount && duplicate.method === method && (duplicate.reference || null) === reference) return { id: duplicate.id, receiptId, amount, replayed: true };
      throw conflict("Mã giao dịch hoặc mã yêu cầu thanh toán đã tồn tại.", "SUPPLIER_PAYMENT_DUPLICATE");
    }
  }
}

function normalizeSupplier(value = {}) {
  const code = String(value.code || "").trim().toUpperCase(); const name = String(value.name || "").trim();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code)) throw invalid("Mã nhà cung cấp cần 2–40 ký tự, gồm chữ, số, gạch ngang hoặc gạch dưới.");
  if (name.length < 2 || name.length > 180) throw invalid("Tên nhà cung cấp cần từ 2 đến 180 ký tự.");
  const email = optionalText(value.email, 180); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid("Email nhà cung cấp không hợp lệ.");
  return { code, name, contactName: optionalText(value.contactName, 150), phone: optionalText(value.phone, 30), email, address: optionalText(value.address, 500), notes: optionalText(value.notes, 1000) };
}
function normalizeReceiptItems(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) throw invalid("Phiếu nhập cần từ 1 đến 200 dòng sản phẩm.");
  const map = new Map();
  for (const row of value) { const catalogId = requireId(row?.catalogId, "SKU phiếu nhập không hợp lệ."); const quantity = Number(row?.quantity); if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000) throw invalid("Số lượng nhập phải là số nguyên dương."); if (map.has(catalogId)) throw invalid("Mỗi SKU chỉ được xuất hiện một lần trong phiếu nhập."); map.set(catalogId, { catalogId, quantity }); }
  return [...map.values()];
}
function search(value) { return String(value || "").trim().slice(0, 150); }
function supplierStatus(value) { return ["active", "inactive"].includes(String(value || "")) ? String(value) : "all"; }
function receiptStatus(value) { return ["draft", "confirmed", "cancelled"].includes(String(value || "")) ? String(value) : "all"; }
function optionalText(value, max) { const text = String(value || "").trim(); if (text.length > max) throw invalid(`Nội dung vượt quá ${max} ký tự.`); return text || null; }
function money(value, message, max = 9999999999.99) { const amount = Number(value); if (!Number.isFinite(amount) || amount < 0 || amount > max) throw invalid(message); return Math.round(amount * 100) / 100; }
function positiveId(value) { const number = Number(value); return Number.isSafeInteger(number) && number > 0 ? number : null; }
function requireId(value, message) { const id = positiveId(value); if (!id) throw invalid(message); return id; }
function invalid(message) { return new AppError(message, 422, "INVALID_SUPPLIER_REQUEST"); }
function missing(message, code) { return new AppError(message, 404, code); }
function conflict(message, code, details = null) { return new AppError(message, 409, code, details); }
function isDuplicate(error) { return error?.code === "ER_DUP_ENTRY" || error?.errno === 1062 || /duplicate/i.test(String(error?.message || "")); }
