import { databaseClient } from "../utils/database.util.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { AppError } from "../utils/app-error.util.js";
import { appConfig } from "../config/app.config.js";
import sharp from "sharp";

const TYPES = new Set(["hero", "ad", "category_banner", "notice", "product_section", "about", "policy_delivery", "policy_return", "policy_privacy", "contact", "footer", "mix_match_collection", "mix_match_tryon"]);
const STATUSES = new Set(["draft", "published", "archived"]);
const pool = () => databaseClient.getPool();

export class CmsService {
  async getPublic({ type } = {}) {
    const params = [];
    const typeSql = TYPES.has(String(type || "")) ? "AND content_type = ?" : "";
    if (typeSql) params.push(type);
    const [rows] = await pool().execute(`SELECT content_key AS contentKey, content_type AS type, title, subtitle, body,
      image_url AS imageUrl, link_url AS linkUrl, content_json AS content, sort_order AS sortOrder
      FROM cms_contents WHERE status = 'published' AND (starts_at IS NULL OR starts_at <= NOW())
      AND (ends_at IS NULL OR ends_at > NOW()) ${typeSql} ORDER BY sort_order ASC, id ASC`, params);
    return rows.map(normalizeRow);
  }

  async recordMixMatchEvent({ action, contentKey, lookKey }) {
    if (action !== "view") throw invalid("Sự kiện phối đồ không hợp lệ.");
    const safeContentKey = String(contentKey || "").trim().toLowerCase();
    const safeLookKey = String(lookKey || "").trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,119}$/.test(safeContentKey) || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(safeLookKey)) {
      throw invalid("Mã bộ phối không hợp lệ.");
    }
    const [rows] = await pool().execute(
      `SELECT content_json AS content FROM cms_contents
       WHERE content_key = ? AND content_type = 'mix_match_collection' AND status = 'published'
         AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW())
       LIMIT 1`,
      [safeContentKey]
    );
    if (!rows[0]) throw new AppError("Không tìm thấy bộ phối đang hiển thị.", 404, "MIX_MATCH_LOOK_NOT_FOUND");
    const content = parseJson(rows[0].content);
    const looks = Array.isArray(content?.looks) ? content.looks : [{ key: "main", productIds: content?.productIds || [] }];
    if (!looks.some((look, index) => normalizeLookKey(look, index) === safeLookKey)) {
      throw new AppError("Không tìm thấy bộ phối đang hiển thị.", 404, "MIX_MATCH_LOOK_NOT_FOUND");
    }
    await auditLogRepository.recordEvent({
      actorRole: "GUEST",
      module: "mix_match",
      action: "mix_match.view",
      entityType: "lookbook",
      entityLabel: `${safeContentKey}:${safeLookKey}`,
      summary: "Khách đã xem bộ phối mẫu."
    });
    return { recorded: true };
  }

  async getMixMatchStats() {
    const [contentRows] = await pool().execute(
      `SELECT id, content_key AS contentKey, title, content_json AS content, status
       FROM cms_contents WHERE content_type = 'mix_match_collection' ORDER BY sort_order, id`
    );
    const [eventRows] = await pool().execute(
      `SELECT entity_label AS entityLabel, action_code AS action, COUNT(*) AS total
       FROM audit_logs WHERE module_key = 'mix_match'
         AND action_code IN ('mix_match.view', 'mix_match.add_cart')
       GROUP BY entity_label, action_code`
    );
    const eventCounts = new Map(eventRows.map((row) => [`${row.entityLabel}|${row.action}`, Number(row.total || 0)]));
    const collections = [];

    for (const row of contentRows) {
      const content = parseJson(row.content);
      const looks = Array.isArray(content?.looks) ? content.looks : [{ key: "main", name: row.title, productIds: content?.productIds || [] }];
      const stats = [];
      for (const [index, look] of looks.entries()) {
        const key = normalizeLookKey(look, index);
        const productIds = [...new Set(lookProductIds(look)
          .map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 12);
        let ordersContainingLook = 0;
        if (productIds.length) {
          const marks = productIds.map(() => "?").join(",");
          const [purchaseRows] = await pool().execute(
            `SELECT COUNT(*) AS total FROM (
               SELECT od.order_id FROM order_details od
               INNER JOIN orders o ON o.id = od.order_id AND o.deleted_at IS NULL
               WHERE od.product_id IN (${marks})
                 AND LOWER(COALESCE(o.status, '')) NOT IN ('cancelled', 'refunded', 'failed')
               GROUP BY od.order_id HAVING COUNT(DISTINCT od.product_id) = ?
             ) matched_orders`,
            [...productIds, productIds.length]
          );
          ordersContainingLook = Number(purchaseRows[0]?.total || 0);
        }
        const eventKey = `${row.contentKey}:${key}`;
        stats.push({
          key,
          name: String(look?.name || look?.title || row.title).slice(0, 220),
          views: eventCounts.get(`${eventKey}|mix_match.view`) || 0,
          addToCart: eventCounts.get(`${eventKey}|mix_match.add_cart`) || 0,
          ordersContainingLook,
          purchaseCountAvailable: productIds.length > 0
        });
      }
      collections.push({
        id: Number(row.id),
        contentKey: row.contentKey,
        title: row.title,
        status: row.status,
        looks: stats
      });
    }
    return { collections };
  }

  async listAdmin(query = {}) {
    const page = positive(query.page, 1); const limit = Math.min(100, positive(query.limit, 20));
    const filters = []; const values = [];
    if (STATUSES.has(query.status)) { filters.push("status = ?"); values.push(query.status); }
    if (TYPES.has(query.type)) { filters.push("content_type = ?"); values.push(query.type); }
    const search = String(query.search || "").trim().slice(0, 120);
    if (search) { filters.push("(content_key LIKE ? OR title LIKE ? OR body LIKE ?)"); values.push(...Array(3).fill(`%${search}%`)); }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const [counts] = await pool().execute(`SELECT COUNT(*) AS total FROM cms_contents ${where}`, values);
    const [rows] = await pool().execute(`SELECT * FROM cms_contents ${where} ORDER BY sort_order, updated_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, values);
    return { items: rows.map(normalizeRow), pagination: { page, limit, totalItems: Number(counts[0]?.total || 0), totalPages: Math.ceil(Number(counts[0]?.total || 0) / limit) } };
  }

  async listProductTryOnAssets(productId) {
    const [rows] = await pool().execute(
      `SELECT * FROM cms_contents
       WHERE content_type = 'mix_match_tryon'
         AND CAST(JSON_UNQUOTE(JSON_EXTRACT(content_json, '$.productId')) AS UNSIGNED) = ?
       ORDER BY updated_at DESC, id DESC`,
      [Number(productId)]
    );
    return rows.map(normalizeRow);
  }

  async getProductTryOnStats() {
    const [rows] = await pool().execute(
      `SELECT COUNT(DISTINCT p.id) AS totalProducts,
        COUNT(DISTINCT CASE WHEN c.id IS NOT NULL THEN p.id END) AS configuredProducts,
        COUNT(DISTINCT CASE WHEN c.id IS NULL THEN p.id END) AS unconfiguredProducts,
        COUNT(DISTINCT c.id) AS publishedAssets
       FROM products p
       LEFT JOIN cms_contents c ON c.content_type = 'mix_match_tryon' AND c.status = 'published'
         AND CAST(JSON_UNQUOTE(JSON_EXTRACT(c.content_json, '$.productId')) AS UNSIGNED) = p.id
       WHERE p.status = 'active' AND p.deleted_at IS NULL`
    );
    return Object.fromEntries(["totalProducts", "configuredProducts", "unconfiguredProducts", "publishedAssets"]
      .map((key) => [key, Number(rows[0]?.[key] || 0)]));
  }

  async saveProductTryOnAsset(productId, payload, actor, id = null) {
    const expectedProductId = Number(productId);
    const content = typeof payload?.content === "string" ? parseJson(payload.content) : payload?.content;
    if (payload?.type !== "mix_match_tryon" || Number(content?.productId) !== expectedProductId) {
      throw invalid("Ảnh thử đồ phải thuộc đúng sản phẩm đang được chỉnh sửa.");
    }
    return this.save(payload, actor, id, expectedProductId);
  }

  async removeProductTryOnAsset(productId, assetId, actor) {
    return databaseClient.withTransaction(async (connection) => {
      const [rows] = await connection.execute(
        `SELECT content_key AS contentKey, title, content_type AS type, content_json AS content
         FROM cms_contents WHERE id = ? FOR UPDATE`,
        [assetId]
      );
      const current = rows[0];
      if (!current || current.type !== "mix_match_tryon" || Number(parseJson(current.content).productId) !== Number(productId)) {
        throw new AppError("Không tìm thấy ảnh thử đồ thuộc sản phẩm này.", 404, "PRODUCT_TRYON_ASSET_NOT_FOUND");
      }
      await connection.execute("DELETE FROM cms_contents WHERE id = ?", [assetId]);
      await auditLogRepository.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "content", action: "content.change", entityType: "cms_content", entityId: assetId, entityLabel: current.contentKey, severity: "warning", summary: "Đã gỡ ảnh thử đồ khỏi sản phẩm." }, connection);
      return { id: Number(assetId), deleted: true };
    });
  }

  async save(payload, actor, id = null, expectedTryOnProductId = null) {
    const data = normalizePayload(payload);
    if (data.tryOnConfig) await validateTransparentTryOnImage(data.imageUrl);
    return databaseClient.withTransaction(async (connection) => {
      if (data.tryOnConfig) await validateTryOnReferences(connection, data.tryOnConfig);
      if (id) {
        const [currentRows] = await connection.execute("SELECT id, content_key AS contentKey, title, content_type AS type, content_json AS content FROM cms_contents WHERE id = ? FOR UPDATE", [id]);
        if (!currentRows[0]) throw new AppError("Không tìm thấy nội dung.", 404, "CMS_CONTENT_NOT_FOUND");
        if (expectedTryOnProductId !== null && (currentRows[0].type !== "mix_match_tryon" || Number(parseJson(currentRows[0].content).productId) !== expectedTryOnProductId)) {
          throw new AppError("Không tìm thấy ảnh thử đồ thuộc sản phẩm này.", 404, "PRODUCT_TRYON_ASSET_NOT_FOUND");
        }
        await connection.execute(`UPDATE cms_contents SET content_key=?, content_type=?, title=?, subtitle=?, body=?, image_url=?, link_url=?,
          content_json=?, status=?, starts_at=?, ends_at=?, sort_order=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`, [...sqlValues(data), id]);
      } else {
        const [result] = await connection.execute(`INSERT INTO cms_contents (content_key, content_type, title, subtitle, body, image_url, link_url,
          content_json, status, starts_at, ends_at, sort_order, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...sqlValues(data), actor?.id || null]);
        id = result.insertId;
      }
      const [rows] = await connection.execute("SELECT * FROM cms_contents WHERE id = ?", [id]);
      await auditLogRepository.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "content", action: "content.change", entityType: "cms_content", entityId: id, entityLabel: data.contentKey, summary: "Đã cập nhật nội dung website.", changes: { type: data.type, status: data.status } }, connection);
      return normalizeRow(rows[0]);
    });
  }

  async remove(id, actor) {
    return databaseClient.withTransaction(async (connection) => {
      const [rows] = await connection.execute("SELECT content_key AS contentKey, title FROM cms_contents WHERE id = ? FOR UPDATE", [id]);
      if (!rows[0]) throw new AppError("Không tìm thấy nội dung.", 404, "CMS_CONTENT_NOT_FOUND");
      await connection.execute("DELETE FROM cms_contents WHERE id = ?", [id]);
      await auditLogRepository.recordEvent({ actorId: actor?.id, actorRole: actor?.role, module: "content", action: "content.change", entityType: "cms_content", entityId: id, entityLabel: rows[0].contentKey, severity: "warning", summary: "Đã xóa nội dung website." }, connection);
      return { id: Number(id), deleted: true };
    });
  }
}

function normalizePayload(raw = {}) {
  const contentKey = String(raw.contentKey || "").trim().toLowerCase();
  const type = String(raw.type || ""); const status = String(raw.status || "draft");
  if (!/^[a-z0-9][a-z0-9_-]{1,119}$/.test(contentKey) || !TYPES.has(type) || !STATUSES.has(status)) throw invalid("Mã nội dung, loại hoặc trạng thái không hợp lệ.");
  const sortOrder = Number(raw.sortOrder || 0);
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) throw invalid("Thứ tự hiển thị không hợp lệ.");
  let content = raw.content ?? null;
  if (typeof content === "string" && content.trim()) { try { content = JSON.parse(content); } catch { throw invalid("Dữ liệu cấu hình không phải JSON hợp lệ."); } }
  if (content != null && (!content || typeof content !== "object" || JSON.stringify(content).length > 12000 || containsUnsafeKey(content))) throw invalid("Dữ liệu cấu hình vượt giới hạn hoặc chứa trường không an toàn.");
  const startsAt = date(raw.startsAt), endsAt = date(raw.endsAt);
  if (startsAt && endsAt && new Date(startsAt) >= new Date(endsAt)) throw invalid("Thời gian kết thúc phải sau thời gian bắt đầu.");
  const imageUrl = safeUrl(raw.imageUrl, true);
  const tryOnConfig = type === "mix_match_tryon" ? normalizeTryOnConfig(content, imageUrl) : null;
  return { contentKey, type, status, title: text(raw.title, 220, true), subtitle: text(raw.subtitle, 500), body: text(raw.body, 8000), imageUrl, linkUrl: safeUrl(raw.linkUrl, false), content: content == null ? null : JSON.stringify(content), tryOnConfig, startsAt, endsAt, sortOrder };
}
function normalizeTryOnConfig(content, imageUrl) {
  const zones = new Set(["head", "neck", "top", "outer", "bottom", "dress", "wrist-left", "wrist-right", "shoes", "bag", "accessory"]);
  const productId = Number(content?.productId);
  const variantId = content?.variantId == null || content.variantId === "" ? null : Number(content.variantId);
  if (!content || !Number.isSafeInteger(productId) || productId < 1 || (variantId !== null && (!Number.isSafeInteger(variantId) || variantId < 1))) throw invalid("Ảnh thử đồ cần gắn với sản phẩm và biến thể hợp lệ.");
  if (!["male", "female", "both"].includes(content.gender) || !zones.has(content.zone)) throw invalid("Mẫu người hoặc vùng cơ thể của ảnh thử đồ không hợp lệ.");
  const values = Object.fromEntries(["x", "y", "width", "height", "rotation", "zIndex"].map((key) => [key, Number(content[key])]));
  if (Object.values(values).some((value) => !Number.isFinite(value)) || values.x < 0 || values.y < 0 || values.width <= 0 || values.height <= 0 || values.x + values.width > 100 || values.y + values.height > 100 || values.rotation < -180 || values.rotation > 180 || values.zIndex < -10 || values.zIndex > 100) throw invalid("Tọa độ, kích thước, góc xoay hoặc thứ tự lớp ảnh thử đồ không hợp lệ.");
  let parsed;
  try { parsed = new URL(imageUrl); } catch { throw invalid("Ảnh thử đồ phải được tải lên Cloudflare R2."); }
  if (parsed.protocol !== "https:" || !/\.(?:png|webp)$/i.test(parsed.pathname)) throw invalid("Ảnh thử đồ chỉ nhận PNG/WebP được lưu an toàn trên HTTPS.");
  return { productId, variantId };
}
async function validateTryOnReferences(connection, config) {
  const [products] = await connection.execute("SELECT id FROM products WHERE id=? LIMIT 1", [config.productId]);
  if (!products[0]) throw invalid("Không tìm thấy sản phẩm đã chọn.");
  if (config.variantId !== null) {
    const [variants] = await connection.execute("SELECT id FROM product_variants WHERE id=? AND product_id=? AND deleted_at IS NULL LIMIT 1", [config.variantId, config.productId]);
    if (!variants[0]) throw invalid("Biến thể không thuộc sản phẩm đã chọn hoặc không còn tồn tại.");
  }
}
async function validateTransparentTryOnImage(imageUrl) {
  const publicRoot = String(appConfig.r2PublicUrl || "").replace(/\/+$/, "");
  const folder = String(appConfig.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
  let url;
  try { url = new URL(imageUrl); } catch { throw invalid("Ảnh thử đồ phải nằm trong kho ảnh N&L."); }
  if (!publicRoot) throw invalid("Kho ảnh N&L chưa được cấu hình để xác thực ảnh thử đồ.");
  let root;
  try { root = new URL(publicRoot); } catch { throw invalid("Địa chỉ kho ảnh N&L không hợp lệ."); }
  const expectedPath = `${root.pathname.replace(/\/+$/, "")}/${folder}/`;
  if (!publicRoot || url.origin !== root.origin || !url.pathname.startsWith(expectedPath) || url.search || url.hash) throw invalid("Ảnh thử đồ phải được tải lên kho ảnh N&L.");
  let response;
  try { response = await fetch(url, { signal: AbortSignal.timeout(8_000), redirect: "error" }); }
  catch { throw invalid("Không thể kiểm tra ảnh thử đồ trong Cloudflare R2. Hãy tải ảnh lên lại."); }
  if (!response.ok) throw invalid("Ảnh thử đồ không thể được đọc từ Cloudflare R2.");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > 5 * 1024 * 1024) throw invalid("Ảnh thử đồ không được vượt quá 5 MB.");
  const reader = response.body?.getReader();
  if (!reader) throw invalid("Không thể đọc nội dung ảnh thử đồ.");
  const chunks = []; let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      total += value.byteLength;
      if (total > 5 * 1024 * 1024) { await reader.cancel(); throw invalid("Ảnh thử đồ không được vượt quá 5 MB."); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock?.(); }
  try {
    const { data, info } = await sharp(Buffer.concat(chunks), { failOn: "error", limitInputPixels: 40_000_000 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (!info.width || !info.height || info.width > 8192 || info.height > 8192) throw invalid("Kích thước ảnh thử đồ không hợp lệ.");
    let transparent = 0;
    for (let i = 3; i < data.length; i += info.channels) if (data[i] < 250) transparent++;
    if (transparent / (info.width * info.height) < 0.005) throw invalid("Ảnh thử đồ cần có nền trong suốt. Ảnh quảng cáo không được chấp nhận.");
  } catch (error) {
    if (error?.code === "CMS_INVALID_CONTENT") throw error;
    throw invalid("Ảnh thử đồ không phải PNG/WebP hợp lệ hoặc chưa tách nền.");
  }
}
function sqlValues(d) { return [d.contentKey, d.type, d.title, d.subtitle, d.body, d.imageUrl, d.linkUrl, d.content, d.status, d.startsAt, d.endsAt, d.sortOrder]; }
function normalizeRow(row) { if (!row) return null; let content = row.content_json ?? row.content ?? null; if (typeof content === "string") { try { content = JSON.parse(content); } catch { content = null; } } return { id: Number(row.id), contentKey: row.contentKey || row.content_key, type: row.type || row.content_type, title: row.title || "", subtitle: row.subtitle || null, body: row.body || null, imageUrl: row.imageUrl || row.image_url || null, linkUrl: row.linkUrl || row.link_url || null, content, status: row.status, startsAt: row.startsAt || row.starts_at || null, endsAt: row.endsAt || row.ends_at || null, sortOrder: Number(row.sortOrder ?? row.sort_order ?? 0), updatedAt: row.updated_at || row.updatedAt || null }; }
function parseJson(value) { if (!value) return {}; if (typeof value === "object") return value; try { return JSON.parse(value) || {}; } catch { return {}; } }
function normalizeLookKey(look, index) { return String(look?.key || look?.slug || (index === 0 ? "main" : `look-${index + 1}`)).trim().toLowerCase().slice(0, 64); }
function lookProductIds(look = {}) {
  if (Array.isArray(look.productIds)) return look.productIds;
  if (Array.isArray(look.items)) return look.items.map((item) => typeof item === "number" ? item : item?.productId ?? item?.product_id).filter(Boolean);
  return [];
}
function containsUnsafeKey(value, depth = 0) { if (!value || typeof value !== "object") return false; if (depth > 24) return true; return Object.entries(value).some(([key, child]) => /^(html|rawhtml|markup|script|style|javascript)$/i.test(key) || containsUnsafeKey(child, depth + 1)); }
function safeUrl(value, image) { const textValue = String(value || "").trim(); if (!textValue) return null; if (/^(\/|#)/.test(textValue) && !textValue.startsWith("//")) return textValue.slice(0, 1000); try { const url = new URL(textValue); if (!/^(https?):$/.test(url.protocol)) throw new Error(); return url.toString().slice(0, image ? 1000 : 1000); } catch { throw invalid("Đường dẫn ảnh hoặc liên kết không hợp lệ."); } }
function text(value, max, required = false) { const output = String(value || "").trim(); if (required && !output) throw invalid("Tiêu đề là bắt buộc."); return output ? output.slice(0, max) : null; }
function date(value) { if (!value) return null; const dateValue = new Date(value); if (Number.isNaN(dateValue.getTime())) throw invalid("Thời gian xuất bản không hợp lệ."); return dateValue.toISOString().slice(0, 19).replace("T", " "); }
function positive(value, fallback) { const n = Number.parseInt(value, 10); return n > 0 ? n : fallback; }
function invalid(message) { return new AppError(message, 422, "CMS_INVALID_CONTENT"); }
