import { BaseRepository } from "./base.repository.js";

export class AuditLogRepository extends BaseRepository {
  async recordEvent(event, connection = null) {
    const safe = normalizeEvent(event);
    const executor = connection || this.client.getPool();
    const [result] = await executor.execute(
      `INSERT INTO audit_logs
        (actor_id, actor_role, module_key, action_code, entity_type, entity_id, entity_label,
         outcome, severity, summary, changes_json, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [safe.actorId, safe.actorRole, safe.module, safe.action, safe.entityType, safe.entityId, safe.entityLabel,
        safe.outcome, safe.severity, safe.summary, safe.changes, safe.ipAddress, safe.userAgent]
    );
    return Number(result.insertId || 0);
  }

  async getSummary({ dateFrom = null, dateTo = null } = {}) {
    const { where, params } = filters({ dateFrom, dateTo });
    const [rows] = await this.client.getPool().execute(
      `SELECT COUNT(*) AS total,
        SUM(module_key = 'auth') AS security,
        SUM(module_key IN ('order','payment','shipping','returns')) AS commerce,
        SUM(severity IN ('warning','critical') OR outcome = 'failure') AS alerts
       FROM audit_logs ${where}`, params
    );
    const row = rows[0] || {};
    return { total: Number(row.total || 0), security: Number(row.security || 0), commerce: Number(row.commerce || 0), alerts: Number(row.alerts || 0) };
  }

  async list({ page = 1, limit = 20, search = "", module = "all", action = "all", outcome = "all", severity = "all", actorId = null, dateFrom = null, dateTo = null, exportAll = false } = {}) {
    const clauses = []; const params = [];
    if (search) { const like = `%${search}%`; clauses.push("(l.action_code LIKE ? OR l.module_key LIKE ? OR l.entity_type LIKE ? OR l.entity_id LIKE ? OR l.entity_label LIKE ? OR l.summary LIKE ? OR u.full_name LIKE ? OR u.email LIKE ? OR l.ip_address LIKE ?)"); params.push(like, like, like, like, like, like, like, like, like); }
    if (module && module !== "all") { clauses.push("l.module_key = ?"); params.push(module); }
    if (action && action !== "all") { clauses.push("l.action_code = ?"); params.push(action); }
    if (["success", "failure"].includes(outcome)) { clauses.push("l.outcome = ?"); params.push(outcome); }
    if (["info", "success", "warning", "critical"].includes(severity)) { clauses.push("l.severity = ?"); params.push(severity); }
    if (actorId) { clauses.push("l.actor_id = ?"); params.push(actorId); }
    if (dateFrom) { clauses.push("l.created_at >= ?"); params.push(vietnamDateBoundary(dateFrom)); }
    if (dateTo) { clauses.push("l.created_at < ?"); params.push(vietnamDateBoundary(dateTo, 1)); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const [countRows] = await this.client.getPool().execute(`SELECT COUNT(*) AS total FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id ${where}`, params);
    const safeLimit = exportAll ? 20000 : Math.min(Math.max(Number(limit) || 20, 1), 100);
    const offset = exportAll ? 0 : (Math.max(Number(page) || 1, 1) - 1) * safeLimit;
    const [rows] = await this.client.getPool().execute(
      `SELECT l.id, l.actor_id, l.actor_role, COALESCE(u.full_name, u.email, 'Tài khoản đã xóa') AS actor_name,
        l.module_key, l.action_code, l.entity_type, l.entity_id, l.entity_label, l.outcome, l.severity,
        l.summary, l.changes_json, l.ip_address, l.created_at
       FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id ${where}
       ORDER BY l.created_at DESC, l.id DESC LIMIT ${safeLimit} OFFSET ${offset}`, params
    );
    return { items: rows.map(mapEntry), totalItems: Number(countRows[0]?.total || 0) };
  }
}

function normalizeEvent(value = {}) {
  const module = safeText(value.module, 32, "system").toLowerCase();
  const action = safeText(value.action, 64, "unknown").toLowerCase();
  const changes = sanitizeChanges(value.changes);
  return {
    actorId: safeId(value.actorId), actorRole: safeText(value.actorRole, 24, "SYSTEM").toUpperCase(),
    module, action, entityType: safeText(value.entityType, 48, null), entityId: safeText(value.entityId, 64, null),
    entityLabel: safeText(value.entityLabel, 180, null), outcome: value.outcome === "failure" ? "failure" : "success",
    severity: ["success", "warning", "critical"].includes(value.severity) ? value.severity : "info",
    summary: safeText(value.summary, 500, ""), changes: changes ? JSON.stringify(changes) : null,
    ipAddress: safeIp(value.ipAddress), userAgent: safeText(value.userAgent, 255, null)
  };
}
function sanitizeChanges(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const output = {};
  for (const [key, item] of Object.entries(value).slice(0, 24)) {
    if (/password|token|otp|secret|credential|authorization|cookie|card|cvv|bank|accountnumber|account_number|email|phone|address|proofurl/i.test(key)) continue;
    if (item === null || ["string", "number", "boolean"].includes(typeof item)) output[key.slice(0, 48)] = typeof item === "string" ? safeText(item, 180, "") : item;
  }
  return Object.keys(output).length ? output : null;
}
function safeText(value, max, fallback) {
  if (value == null || value === "") return fallback;
  const text = String(value).replace(/[\u0000-\u001f\u007f]/g, " ").trim()
    .replace(/\b(password|passwd|token|otp|secret|credential|authorization|cookie|api[_ -]?key|access[_ -]?key)\b\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [REDACTED]");
  return text.slice(0, max) || fallback;
}
function safeId(value) { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null; }
function safeIp(value) { const text = safeText(value, 45, null); return text && /^[\da-f:.]+$/i.test(text) ? text : null; }
function filters({ dateFrom, dateTo }) { const clauses = []; const params = []; if (dateFrom) { clauses.push("created_at >= ?"); params.push(vietnamDateBoundary(dateFrom)); } if (dateTo) { clauses.push("created_at < ?"); params.push(vietnamDateBoundary(dateTo, 1)); } return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params }; }
function vietnamDateBoundary(value, addDays = 0) {
  const [year, month, day] = String(value).split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + addDays) - 7 * 60 * 60 * 1000);
  return `${utc.toISOString().slice(0, 10)} ${utc.toISOString().slice(11, 19)}`;
}
function mapEntry(row) { let changes = null; try { changes = typeof row.changes_json === "string" ? JSON.parse(row.changes_json) : row.changes_json; } catch { changes = null; } return { id: Number(row.id), actorId: row.actor_id == null ? null : Number(row.actor_id), actorRole: row.actor_role, actorName: row.actor_name, module: row.module_key, action: row.action_code, entityType: row.entity_type, entityId: row.entity_id, entityLabel: row.entity_label, outcome: row.outcome, severity: row.severity, summary: row.summary, changes, ipAddress: row.ip_address, createdAt: row.created_at }; }

export const auditLogRepository = new AuditLogRepository();
