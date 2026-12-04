import { databaseClient } from "../utils/database.util.js";
import { auditLogRepository } from "../repositories/audit-log.repository.js";
import { AppError } from "../utils/app-error.util.js";

const TYPES = new Set(["hero", "ad", "category_banner", "notice", "product_section", "about", "policy_delivery", "policy_return", "policy_privacy", "contact", "footer"]);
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

  async save(payload, actor, id = null) {
    const data = normalizePayload(payload);
    return databaseClient.withTransaction(async (connection) => {
      if (id) {
        const [currentRows] = await connection.execute("SELECT id, content_key AS contentKey, title FROM cms_contents WHERE id = ? FOR UPDATE", [id]);
        if (!currentRows[0]) throw new AppError("Không tìm thấy nội dung.", 404, "CMS_CONTENT_NOT_FOUND");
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
  return { contentKey, type, status, title: text(raw.title, 220, true), subtitle: text(raw.subtitle, 500), body: text(raw.body, 8000), imageUrl: safeUrl(raw.imageUrl, true), linkUrl: safeUrl(raw.linkUrl, false), content: content == null ? null : JSON.stringify(content), startsAt, endsAt, sortOrder };
}
function sqlValues(d) { return [d.contentKey, d.type, d.title, d.subtitle, d.body, d.imageUrl, d.linkUrl, d.content, d.status, d.startsAt, d.endsAt, d.sortOrder]; }
function normalizeRow(row) { if (!row) return null; let content = row.content_json ?? row.content ?? null; if (typeof content === "string") { try { content = JSON.parse(content); } catch { content = null; } } return { id: Number(row.id), contentKey: row.contentKey || row.content_key, type: row.type || row.content_type, title: row.title || "", subtitle: row.subtitle || null, body: row.body || null, imageUrl: row.imageUrl || row.image_url || null, linkUrl: row.linkUrl || row.link_url || null, content, status: row.status, startsAt: row.startsAt || row.starts_at || null, endsAt: row.endsAt || row.ends_at || null, sortOrder: Number(row.sortOrder ?? row.sort_order ?? 0), updatedAt: row.updated_at || row.updatedAt || null }; }
function containsUnsafeKey(value, depth = 0) { if (!value || typeof value !== "object") return false; if (depth > 24) return true; return Object.entries(value).some(([key, child]) => /^(html|rawhtml|markup|script|style|javascript)$/i.test(key) || containsUnsafeKey(child, depth + 1)); }
function safeUrl(value, image) { const textValue = String(value || "").trim(); if (!textValue) return null; if (/^(\/|#)/.test(textValue) && !textValue.startsWith("//")) return textValue.slice(0, 1000); try { const url = new URL(textValue); if (!/^(https?):$/.test(url.protocol)) throw new Error(); return url.toString().slice(0, image ? 1000 : 1000); } catch { throw invalid("Đường dẫn ảnh hoặc liên kết không hợp lệ."); } }
function text(value, max, required = false) { const output = String(value || "").trim(); if (required && !output) throw invalid("Tiêu đề là bắt buộc."); return output ? output.slice(0, max) : null; }
function date(value) { if (!value) return null; const dateValue = new Date(value); if (Number.isNaN(dateValue.getTime())) throw invalid("Thời gian xuất bản không hợp lệ."); return dateValue.toISOString().slice(0, 19).replace("T", " "); }
function positive(value, fallback) { const n = Number.parseInt(value, 10); return n > 0 ? n : fallback; }
function invalid(message) { return new AppError(message, 422, "CMS_INVALID_CONTENT"); }
