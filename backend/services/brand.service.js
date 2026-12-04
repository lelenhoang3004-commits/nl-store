import { BrandRepository } from "../repositories/brand.repository.js";
import { ProductService } from "./product.service.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { databaseClient } from "../utils/database.util.js";
import { createPaginationMeta } from "../utils/query-options.util.js";
import { createSlug } from "../utils/slug.util.js";
import { AppError } from "../utils/app-error.util.js";

export class BrandService {
  constructor(repository = new BrandRepository(), productService = new ProductService(), transactionRunner = (callback) => databaseClient.withTransaction(callback)) {
    this.repository = repository; this.productService = productService; this.transactionRunner = transactionRunner;
    this.audit = repository instanceof BrandRepository ? auditLogRepository : null;
  }

  async listAdmin(query = {}) {
    const page = positiveInt(query.page, 1); const limit = Math.min(100, positiveInt(query.limit, 20));
    const result = await this.repository.listAdmin({ search: String(query.search || "").trim().slice(0, 120), status: ["active", "inactive"].includes(query.status) ? query.status : "all", page, limit });
    return { items: result.items, pagination: createPaginationMeta({ page, limit }, result.totalItems) };
  }

  listPublic(query = {}) { return this.repository.listPublic(query.limit); }

  async publicDetail(slug, query = {}) {
    const brand = await this.repository.findBySlug(slug);
    if (!brand || brand.status !== "active") throw new AppError("Không tìm thấy thương hiệu.", 404, "BRAND_NOT_FOUND");
    const result = await this.productService.getProducts({ ...queryPageDefaults(), ...query, status: "active", brand: brand.name });
    return { brand, products: result.products, pagination: result.meta.pagination };
  }

  async create(payload = {}, actor) {
    const normalized = normalizePayload(payload);
    return this.transactionRunner(async (connection) => {
      await this.assertUnique(normalized);
      const brand = await this.repository.create(normalized, actor?.id, connection);
      await this.audit?.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "brand", action: "brand.create", entityType: "brand", entityId: brand.id, entityLabel: brand.name, severity: "success", summary: "Đã tạo thương hiệu.", changes: { slug: brand.slug, status: brand.status } }, connection);
      return brand;
    });
  }

  async update(idValue, payload = {}, actor) {
    const id = positiveInt(idValue, 0); if (!id) throw invalid("ID thương hiệu không hợp lệ.");
    return this.transactionRunner(async (connection) => {
      const current = await this.repository.findById(id, connection, true);
      if (!current) throw new AppError("Không tìm thấy thương hiệu.", 404, "BRAND_NOT_FOUND");
      const normalized = normalizePayload(payload, current);
      await this.assertUnique(normalized, id);
      if (normalized.name !== current.name) {
        await connection.execute("UPDATE products SET brand=? WHERE LOWER(TRIM(brand))=LOWER(?) AND deleted_at IS NULL", [normalized.name, current.name]);
      }
      const brand = await this.repository.update(id, normalized, connection);
      await this.audit?.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "brand", action: "brand.update", entityType: "brand", entityId: id, entityLabel: brand.name, summary: "Đã cập nhật thương hiệu.", changes: { fields: changed(current, brand) } }, connection);
      return brand;
    });
  }

  async setStatus(idValue, status, actor) {
    const id = positiveInt(idValue, 0); if (!id || !["active", "inactive"].includes(status)) throw invalid("Trạng thái thương hiệu không hợp lệ.");
    return this.transactionRunner(async (connection) => {
      const current = await this.repository.findById(id, connection, true);
      if (!current) throw new AppError("Không tìm thấy thương hiệu.", 404, "BRAND_NOT_FOUND");
      const brand = await this.repository.updateStatus(id, status, connection);
      await this.audit?.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "brand", action: "brand.status_change", entityType: "brand", entityId: id, entityLabel: brand.name, summary: status === "active" ? "Đã hiển thị thương hiệu." : "Đã ngừng hiển thị thương hiệu.", changes: { status: `${current.status} -> ${status}` } }, connection);
      return brand;
    });
  }

  async assertUnique(payload, excludeId = null) {
    const existing = await this.repository.findBySlug(payload.slug);
    if (existing && Number(existing.id) !== Number(excludeId)) throw new AppError("Đường dẫn thương hiệu đã được sử dụng.", 409, "BRAND_SLUG_EXISTS");
    const named = await this.repository.findByName(payload.name);
    if (named && Number(named.id) !== Number(excludeId)) throw new AppError("Tên thương hiệu đã tồn tại.", 409, "BRAND_NAME_EXISTS");
  }
}

function normalizePayload(payload, current = {}) {
  const name = String(payload.name ?? current.name ?? "").trim().slice(0, 180);
  if (name.length < 2) throw invalid("Tên thương hiệu phải có ít nhất 2 ký tự.");
  const slugInput = String(payload.slug ?? current.slug ?? "").trim().slice(0, 220);
  const slug = createSlug(slugInput || name).slice(0, 220);
  if (!slug) throw invalid("Slug thương hiệu không hợp lệ.");
  const logoUrl = normalizeAssetUrl(payload.logoUrl ?? current.logoUrl);
  const website = normalizeUrl(payload.website ?? current.website, "website");
  const description = nullable(payload.description ?? current.description, 4000);
  const origin = nullable(payload.origin ?? current.origin, 120);
  const status = String(payload.status ?? current.status ?? "active");
  if (!["active", "inactive"].includes(status)) throw invalid("Trạng thái thương hiệu không hợp lệ.");
  const sortOrder = Number(payload.sortOrder ?? current.sortOrder ?? 0);
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) throw invalid("Thứ tự hiển thị không hợp lệ.");
  return { name, slug, logoUrl, description, origin, website, status, isFeatured: Boolean(payload.isFeatured ?? current.isFeatured), sortOrder };
}
function normalizeUrl(value, field) { const text = String(value || "").trim(); if (!text) return null; try { const url = new URL(text); if (!["https:", "http:"].includes(url.protocol)) throw new Error(); return url.toString().slice(0, 500); } catch { throw invalid(`${field} phải là liên kết http hoặc https.`); } }
function normalizeAssetUrl(value) { const text = String(value || "").trim(); if (!text) return null; if (/^\/(?!\/)/.test(text)) return text.slice(0, 1000); try { const url = new URL(text); if (!["https:", "http:"].includes(url.protocol)) throw new Error(); return url.toString().slice(0, 1000); } catch { throw invalid("Logo phải là địa chỉ ảnh HTTP, HTTPS hoặc đường dẫn nội bộ."); } }
function nullable(value, max) { const text = String(value ?? "").trim(); return text ? text.slice(0, max) : null; }
function positiveInt(value, fallback) { const number = Number.parseInt(value, 10); return Number.isInteger(number) && number > 0 ? number : fallback; }
function invalid(message) { return new AppError(message, 422, "INVALID_BRAND"); }
function changed(a, b) { return Object.fromEntries(["name", "slug", "logoUrl", "description", "origin", "website", "status", "isFeatured", "sortOrder"].filter((key) => a[key] !== b[key]).map((key) => [key, { before: a[key], after: b[key] }])); }
function queryPageDefaults() { return { page: 1, limit: 24 }; }
