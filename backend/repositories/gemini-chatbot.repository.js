import { databaseClient } from "../utils/database.util.js";
import { auditLogRepository } from "./audit-log.repository.js";

const USAGE_MODULE = "system";
const REQUEST_ACTION = "chatbot.gemini.request";
const RESULT_ACTION = "chatbot.gemini.result";
const CONFIG_ACTION = "settings.change";
const CONFIG_ENTITY = "chatbot_runtime";
const BUDGET_LOCK = "nl_gemini_usage_budget_v1";
const CONFIG_KEY_PREFIX = "systemInstructionPart";

export class GeminiChatbotRepository {
  constructor({ client = databaseClient, audit = auditLogRepository } = {}) {
    this.client = client;
    this.audit = audit;
  }

  async reserveRequest({ model, estimatedInputTokens, limits }) {
    const connection = await this.client.getConnection();
    let lockAcquired = false;
    let connectionDestroyed = false;
    try {
      const [lockRows] = await connection.execute("SELECT GET_LOCK(?, 1) AS acquired", [BUDGET_LOCK]);
      lockAcquired = Number(lockRows?.[0]?.acquired) === 1;
      if (!lockAcquired) return { allowed: false, reason: "lock_unavailable" };

      const [rows] = await connection.execute(
        `SELECT
          SUM(created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)) AS requests_today,
          SUM(created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND)) AS requests_this_minute,
          COALESCE(SUM(CASE WHEN created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND)
            THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(changes_json, '$.inputTokensEstimate')) AS UNSIGNED) ELSE 0 END), 0) AS input_tokens_this_minute
         FROM audit_logs
         WHERE module_key = ? AND action_code = ?
           AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)`,
        [USAGE_MODULE, REQUEST_ACTION]
      );
      const usage = mapBudgetRow(rows?.[0]);
      if (usage.requestsThisMinute >= limits.requestsPerMinute) return { allowed: false, reason: "minute_request_limit", usage };
      if (usage.requestsToday >= limits.requestsPerDay) return { allowed: false, reason: "daily_request_limit", usage };
      if (usage.estimatedInputTokensThisMinute + estimatedInputTokens > limits.inputTokensPerMinute) {
        return { allowed: false, reason: "minute_token_limit", usage };
      }

      await this.audit.recordEvent({
        actorRole: "SYSTEM",
        module: USAGE_MODULE,
        action: REQUEST_ACTION,
        entityType: "gemini_api",
        entityLabel: model,
        summary: "Reserved one Gemini generation request under the internal safety budget.",
        changes: { model, inputTokensEstimate: estimatedInputTokens }
      }, connection);

      return {
        allowed: true,
        usage: {
          ...usage,
          requestsThisMinute: usage.requestsThisMinute + 1,
          requestsToday: usage.requestsToday + 1,
          estimatedInputTokensThisMinute: usage.estimatedInputTokensThisMinute + estimatedInputTokens
        }
      };
    } finally {
      if (lockAcquired) {
        try {
          const [releaseRows] = await connection.execute("SELECT RELEASE_LOCK(?) AS released", [BUDGET_LOCK]);
          if (Number(releaseRows?.[0]?.released) !== 1) throw new Error("Could not release Gemini quota lock.");
        } catch {
          try { connection.destroy?.(); } catch {}
          connectionDestroyed = true;
        }
      }
      if (!connectionDestroyed) connection.release();
    }
  }

  async recordResult({ model, success, outputTokens = null, errorCode = null }) {
    return this.audit.recordEvent({
      actorRole: "SYSTEM",
      module: USAGE_MODULE,
      action: RESULT_ACTION,
      entityType: "gemini_api",
      entityLabel: model,
      outcome: success ? "success" : "failure",
      summary: success ? "Gemini generated a chatbot response." : "Gemini generation failed; fallback handling was applied.",
      changes: {
        model,
        ...(Number.isFinite(Number(outputTokens)) && outputTokens !== null ? { outputTokens: Number(outputTokens) } : {}),
        ...(errorCode ? { errorCode: String(errorCode).slice(0, 64) } : {})
      }
    });
  }

  async getUsageSnapshot() {
    const [rows] = await this.client.getPool().execute(
      `SELECT
        COALESCE(SUM(action_code = ? AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)), 0) AS requests_today,
        COALESCE(SUM(action_code = ? AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND)), 0) AS requests_this_minute,
        COALESCE(SUM(CASE WHEN action_code = ? AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND)
          THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(changes_json, '$.inputTokensEstimate')) AS UNSIGNED) ELSE 0 END), 0) AS input_tokens_this_minute,
        COALESCE(SUM(action_code = ? AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY) AND outcome = 'success'), 0) AS successful_requests_today,
        COALESCE(SUM(action_code = ? AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY) AND outcome = 'failure'), 0) AS errors_today,
        COALESCE(SUM(CASE WHEN action_code = ? AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)
          THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(changes_json, '$.outputTokens')) AS UNSIGNED) ELSE 0 END), 0) AS output_tokens_today,
        MIN(CASE WHEN action_code = ? AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 60 SECOND) THEN created_at END) AS oldest_minute_request,
        MIN(CASE WHEN action_code = ? AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY) THEN created_at END) AS oldest_daily_request
       FROM audit_logs
       WHERE module_key = ? AND action_code IN (?, ?)
         AND created_at >= DATE_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY)`,
      [REQUEST_ACTION, REQUEST_ACTION, REQUEST_ACTION, RESULT_ACTION, RESULT_ACTION, RESULT_ACTION,
        REQUEST_ACTION, REQUEST_ACTION, USAGE_MODULE, REQUEST_ACTION, RESULT_ACTION]
    );
    const row = rows?.[0] || {};
    const now = Date.now();
    return {
      requestsThisMinute: toCount(row.requests_this_minute),
      estimatedInputTokensThisMinute: toCount(row.input_tokens_this_minute),
      requestsToday: toCount(row.requests_today),
      successfulRequestsToday: toCount(row.successful_requests_today),
      errorsToday: toCount(row.errors_today),
      outputTokensToday: toCount(row.output_tokens_today),
      minuteResetsAt: addWindow(row.oldest_minute_request, 60_000, now),
      dayResetsAt: addWindow(row.oldest_daily_request, 86_400_000, now),
      persistence: "tidb_audit_log"
    };
  }

  async getRuntimeConfig() {
    const [rows] = await this.client.getPool().execute(
      `SELECT changes_json AS changes FROM audit_logs
       WHERE module_key = ? AND action_code = ? AND entity_type = ?
       ORDER BY id DESC LIMIT 1`,
      ["settings", CONFIG_ACTION, CONFIG_ENTITY]
    );
    const changes = parseJson(rows?.[0]?.changes);
    if (!changes || typeof changes.enabled !== "boolean") return null;
    const partCount = Math.min(14, Math.max(0, Number(changes.instructionPartCount) || 0));
    const parts = [];
    for (let index = 0; index < partCount; index += 1) {
      const part = changes[`${CONFIG_KEY_PREFIX}${String(index).padStart(2, "0")}`];
      if (typeof part !== "string") return null;
      parts.push(part);
    }
    return { enabled: changes.enabled, systemInstruction: parts.join("").slice(0, 2500) };
  }

  async saveRuntimeConfig({ enabled, systemInstruction, actor }) {
    const instructionParts = splitText(String(systemInstruction || ""), 180);
    const changes = { enabled: Boolean(enabled), instructionPartCount: instructionParts.length };
    instructionParts.forEach((part, index) => { changes[`${CONFIG_KEY_PREFIX}${String(index).padStart(2, "0")}`] = part; });
    return this.audit.recordEvent({
      actorId: actor?.id,
      actorRole: actor?.role,
      module: "settings",
      action: CONFIG_ACTION,
      entityType: CONFIG_ENTITY,
      entityLabel: "N&L AI Assistant",
      summary: "Updated persistent N&L AI Assistant runtime configuration.",
      changes
    });
  }
}

function mapBudgetRow(row = {}) {
  return {
    requestsToday: toCount(row.requests_today),
    requestsThisMinute: toCount(row.requests_this_minute),
    estimatedInputTokensThisMinute: toCount(row.input_tokens_this_minute)
  };
}

function toCount(value) {
  const count = Number(value || 0);
  return Number.isFinite(count) ? Math.max(0, count) : 0;
}

function addWindow(value, duration, now) {
  if (!value) return new Date(now + duration).toISOString();
  const timestamp = value instanceof Date ? value.getTime() : new Date(`${String(value).replace(" ", "T")}Z`).getTime();
  return new Date((Number.isFinite(timestamp) ? timestamp : now) + duration).toISOString();
}

function parseJson(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return null; }
}

function splitText(value, maxLength) {
  const parts = [];
  let current = "";
  for (const point of Array.from(value)) {
    if (current.length + point.length > maxLength) {
      parts.push(current);
      current = "";
    }
    current += point;
  }
  if (current) parts.push(current);
  return parts.slice(0, 14);
}

export const geminiChatbotRepository = new GeminiChatbotRepository();
