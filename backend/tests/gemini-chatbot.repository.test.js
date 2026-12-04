import test from "node:test";
import assert from "node:assert/strict";
import { GeminiChatbotRepository } from "../repositories/gemini-chatbot.repository.js";

function createLedger({ lockAvailable = true } = {}) {
  const records = [];
  let locked = false;
  let runtimeConfig = null;
  const waitForLock = async () => {
    const deadline = Date.now() + 1000;
    while (locked && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 1));
    if (locked || !lockAvailable) return false;
    locked = true;
    return true;
  };
  const client = {
    async getConnection() {
      return {
        async execute(sql) {
          if (sql.includes("GET_LOCK")) return [[{ acquired: await waitForLock() ? 1 : 0 }]];
          if (sql.includes("RELEASE_LOCK")) { locked = false; return [[{ released: 1 }]]; }
          if (sql.includes("JSON_EXTRACT") && sql.includes("SUM(created_at")) {
            const now = Date.now();
            const requests = records.filter((item) => item.action === "chatbot.gemini.request" && now - item.at < 86_400_000);
            const minuteRequests = requests.filter((item) => now - item.at < 60_000);
            return [[{
              requests_today: requests.length,
              requests_this_minute: minuteRequests.length,
              input_tokens_this_minute: minuteRequests.reduce((sum, item) => sum + item.estimatedInputTokens, 0)
            }]];
          }
          if (sql.includes("SELECT changes_json AS changes")) return [[{ changes: runtimeConfig }].filter(Boolean)];
          throw new Error(`Unexpected SQL in test double: ${sql}`);
        },
        release() { if (locked) locked = false; },
        destroy() { locked = false; }
      };
    },
    getPool() {
      return {
        async execute(sql) {
          if (sql.includes("SELECT changes_json AS changes")) return [[{ changes: runtimeConfig }].filter((row) => row.changes)];
          if (!sql.includes("FROM audit_logs")) throw new Error(`Unexpected SQL in test double: ${sql}`);
          const now = Date.now();
          const requests = records.filter((item) => item.action === "chatbot.gemini.request" && now - item.at < 86_400_000);
          const minuteRequests = requests.filter((item) => now - item.at < 60_000);
          const results = records.filter((item) => item.action === "chatbot.gemini.result" && now - item.at < 86_400_000);
          const oldest = (items) => items.length ? new Date(Math.min(...items.map((item) => item.at))) : null;
          return [[{
            requests_today: requests.length,
            requests_this_minute: minuteRequests.length,
            input_tokens_this_minute: minuteRequests.reduce((sum, item) => sum + item.estimatedInputTokens, 0),
            successful_requests_today: results.filter((item) => item.outcome === "success").length,
            errors_today: results.filter((item) => item.outcome === "failure").length,
            output_tokens_today: results.reduce((sum, item) => sum + Number(item.outputTokens || 0), 0),
            oldest_minute_request: oldest(minuteRequests),
            oldest_daily_request: oldest(requests)
          }]];
        }
      };
    }
  };
  const audit = {
    async recordEvent(event) {
      if (event.entityType === "chatbot_runtime") runtimeConfig = structuredClone(event.changes);
      if (event.action === "chatbot.gemini.request") records.push({ action: event.action, at: Date.now(), estimatedInputTokens: event.changes.inputTokensEstimate, outcome: "success" });
      if (event.action === "chatbot.gemini.result") records.push({ action: event.action, at: Date.now(), outputTokens: event.changes.outputTokens, outcome: event.outcome });
    }
  };
  return { repository: new GeminiChatbotRepository({ client, audit }), records };
}

test("distributed quota reservations stay within 6 requests across concurrent callers and a restart", async () => {
  const { repository, records } = createLedger();
  const limits = { requestsPerMinute: 6, requestsPerDay: 60, inputTokensPerMinute: 20_000 };
  const attempts = await Promise.all(Array.from({ length: 10 }, () => repository.reserveRequest({ model: "gemini-3.5-flash-lite", estimatedInputTokens: 1000, limits })));

  assert.equal(attempts.filter((attempt) => attempt.allowed).length, 6);
  assert.equal(records.filter((item) => item.action === "chatbot.gemini.request").length, 6);
  const restartedRepository = new GeminiChatbotRepository({ client: repository.client, audit: repository.audit });
  const next = await restartedRepository.reserveRequest({ model: "gemini-3.1-flash-lite", estimatedInputTokens: 1000, limits });
  assert.equal(next.allowed, false);
  assert.equal(next.reason, "minute_request_limit");
});

test("persistent reservations enforce the 20,000-token input limit", async () => {
  const { repository } = createLedger();
  const limits = { requestsPerMinute: 6, requestsPerDay: 60, inputTokensPerMinute: 20_000 };
  assert.equal((await repository.reserveRequest({ model: "gemini-3.5-flash-lite", estimatedInputTokens: 12_000, limits })).allowed, true);
  const result = await repository.reserveRequest({ model: "gemini-3.5-flash-lite", estimatedInputTokens: 8_001, limits });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "minute_token_limit");
});

test("quota reservation fails closed when the shared TiDB lock is unavailable", async () => {
  const { repository } = createLedger({ lockAvailable: false });
  const result = await repository.reserveRequest({
    model: "gemini-3.5-flash-lite",
    estimatedInputTokens: 100,
    limits: { requestsPerMinute: 6, requestsPerDay: 60, inputTokensPerMinute: 20_000 }
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "lock_unavailable");
});

test("Admin instructions persist in append-only audit storage without losing Unicode text", async () => {
  const { repository } = createLedger();
  const instruction = `${"Ưu tiên tiếng Việt 🇻🇳 ".repeat(40)}x`;
  const expected = instruction.slice(0, 2500);
  await repository.saveRuntimeConfig({ enabled: true, systemInstruction: expected, actor: { id: 2, role: "ADMIN" } });
  const saved = await repository.getRuntimeConfig();
  assert.deepEqual(saved, { enabled: true, systemInstruction: expected });
});
