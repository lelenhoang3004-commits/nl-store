import test from "node:test";
import assert from "node:assert/strict";
import { ChatbotService } from "../services/chatbot.service.js";
import { GeminiChatbotService, redactPrivateText } from "../services/gemini-chatbot.service.js";

function makeFallback(overrides = {}) {
  return {
    repository: { getPublishedStorePolicies: async () => [{ title: "Đổi trả", content: "Trong 7 ngày." }] },
    replyToMessage: async () => ({
      success: true,
      reply: "Mình tìm thấy 1 sản phẩm phù hợp.",
      products: [{ name: "Áo thun xanh", sku: "AT-X", price: 200000, salePrice: null, finalPrice: 200000, stock: 4, productAttributes: { color: "xanh", size: "M", private: "không gửi" } }],
      orders: [],
      vouchers: [],
      suggestions: ["Tư vấn size"],
      handoffAvailable: false,
      ...overrides
    })
  };
}

function makeClient(generateContentStream) {
  return { models: { generateContentStream } };
}

function makeUsageRepository() {
  const requests = [];
  const results = [];
  let runtimeConfig = null;
  return {
    requests,
    results,
    async reserveRequest(request) {
      const minuteRequests = requests.filter((item) => Date.now() - item.at < 60_000);
      const dayRequests = requests.filter((item) => Date.now() - item.at < 86_400_000);
      const inputTokens = minuteRequests.reduce((sum, item) => sum + item.estimatedInputTokens, 0);
      if (minuteRequests.length >= request.limits.requestsPerMinute) return { allowed: false, reason: "minute_request_limit" };
      if (dayRequests.length >= request.limits.requestsPerDay) return { allowed: false, reason: "daily_request_limit" };
      if (inputTokens + request.estimatedInputTokens > request.limits.inputTokensPerMinute) return { allowed: false, reason: "minute_token_limit" };
      requests.push({ ...request, at: Date.now() });
      return { allowed: true };
    },
    async recordResult(result) { results.push({ ...result, at: Date.now() }); },
    async getUsageSnapshot() {
      const minute = requests.filter((item) => Date.now() - item.at < 60_000);
      const daily = requests.filter((item) => Date.now() - item.at < 86_400_000);
      const minuteResults = results.filter((item) => Date.now() - item.at < 60_000);
      const dayResults = results.filter((item) => Date.now() - item.at < 86_400_000);
      return {
        requestsThisMinute: minute.length,
        estimatedInputTokensThisMinute: minute.reduce((sum, item) => sum + item.estimatedInputTokens, 0),
        requestsToday: daily.length,
        successfulRequestsToday: dayResults.filter((item) => item.success).length,
        errorsToday: dayResults.filter((item) => !item.success).length,
        outputTokensToday: 0,
        minuteResetsAt: new Date(Date.now() + 60_000).toISOString(),
        dayResetsAt: new Date(Date.now() + 86_400_000).toISOString(),
        persistence: "test"
      };
    },
    async getRuntimeConfig() { return runtimeConfig; },
    async saveRuntimeConfig(config) { runtimeConfig = { enabled: config.enabled, systemInstruction: config.systemInstruction }; }
  };
}

test("Gemini stays off without explicit Free Tier confirmation and uses the existing chatbot", async () => {
  let generated = 0;
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: false,
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async () => { generated += 1; return (async function* () { yield { text: "AI" }; })(); })
  });

  const result = await service.replyToMessage({ message: "Tìm áo xanh", user: null });
  assert.equal(result.aiUsed, false);
  assert.equal(result.products.length, 1);
  assert.equal(generated, 0);
  assert.equal((await service.getStatus()).enabled, false);
});

test("Gemini streams a grounded product answer and strips personal data before sending", async () => {
  let request;
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: true,
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async (parameters) => {
      request = parameters;
      return (async function* () { yield { text: "Áo thun xanh còn 4 chiếc, giá 200.000 ₫." }; yield { text: " Bạn có thể chọn size M." }; })();
    })
  });
  const deltas = [];
  const result = await service.replyToMessage({
    message: "Tìm áo xanh, email minh@example.com, số 0912345678",
    history: [{ role: "user", text: "Tôi thích màu xanh" }],
    user: null,
    onDelta: (text) => deltas.push(text)
  });

  assert.equal(result.aiUsed, true);
  assert.equal(result.products[0].stock, 4);
  assert.equal(deltas.join(""), result.reply);
  const serialized = JSON.stringify(request.contents);
  assert.doesNotMatch(serialized, /\[email đã ẩn\]|\[số điện thoại đã ẩn\]/);
  assert.doesNotMatch(serialized, /minh@example\.com|0912345678/);
  assert.doesNotMatch(serialized, /không gửi/);
  assert.equal(request.model, "gemini-3.5-flash-lite");
  assert.equal(request.config.store, false);
});

test("personal measurements in current and prior chat turns are removed before Gemini, including spaced height formats", async () => {
  let request;
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    apiKey: "test-key", enabled: true, freeTierConfirmed: true,
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async (parameters) => {
      request = parameters;
      return (async function* () { yield { text: "Mình đã tìm sản phẩm phù hợp." }; })();
    })
  });
  await service.replyToMessage({
    message: "Tôi cao 1m 61, nặng 49kg, chu vi cổ tay 160mm, vòng đầu 56cm, dây chuyền dài 45cm, muốn mua áo thun",
    history: [{ role: "user", text: "toi cao 161cm nang 49kg" }],
    user: null
  });
  const serialized = JSON.stringify(request.contents);
  assert.doesNotMatch(serialized, /1m\s?61|161cm|49kg/);
  assert.doesNotMatch(serialized, /160mm|56cm|45cm/);
  assert.match(serialized, /áo thun/);
  assert.match(serialized, /measurementsWereProvided\\":true/);
  assert.match(serialized, /không hỏi khách lặp lại số đo/i);
});

test("size advice resolved locally bypasses Gemini so derived body data is never sent", async () => {
  let generated = 0;
  const fallback = makeFallback({
    sizeAdvice: { status: "available", results: [{ productId: 1, recommendation: { size: "M" } }] }
  });
  const service = new GeminiChatbotService({
    fallbackService: fallback, apiKey: "test-key", enabled: true, freeTierConfirmed: true,
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async () => { generated += 1; return (async function* () { yield { text: "Không gửi số đo." }; })(); })
  });
  const result = await service.replyToMessage({ message: "Tôi cao 1m61 nặng 49kg mặc áo size nào?", user: null });
  assert.equal(result.aiUsed, false);
  assert.equal(generated, 0);
  assert.equal(result.sizeAdvice.results[0].recommendation.size, "M");
});

test("catalog size-information wording reaches Gemini without filtering variants or inventing a size", async () => {
  const message = "\u00C1o hoodie cao c\u1EA5p c\u1EE7a N&L Store, size ch\u1EC9 khi catalog c\u00F3 th\u00F4ng tin size";
  const product = { id: 8, name: "Ao hoodie cao cap", categoryName: "Ao nam", price: 250000, salePrice: 199999, finalPrice: 199999, stock: 9 };
  const variants = [
    { id: 1, productId: 8, size: "M", color: "Trang", price: 250000, salePrice: 199999, stock: 4, status: "active" },
    { id: 2, productId: 8, size: "S", color: "Trang", price: 250000, salePrice: 199999, stock: 2, status: "active" },
    { id: 3, productId: 8, size: "S", color: "Den", price: 250000, salePrice: 199999, stock: 1, status: "active" }
  ];
  const catalogService = new ChatbotService({
    searchProducts: async () => [product],
    getActiveProductSamples: async () => [product],
    getRecentOrdersByCustomer: async () => []
  }, {
    sizeAssistantRepository: { findChartForProduct: async () => null },
    variantRepository: { findByProductIds: async () => new Map([[product.id, variants]]) }
  });
  let generated = 0;
  let request;
  const service = new GeminiChatbotService({
    fallbackService: catalogService,
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: true,
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async (parameters) => {
      request = parameters;
      generated += 1;
      return (async function* () { yield { text: "Verified product facts only." }; })();
    })
  });

  const result = await service.replyToMessage({ message, user: null });
  const promptPayload = JSON.parse(request?.contents?.[0]?.parts?.[0]?.text || "{}");
  const groundedData = promptPayload.relevantStoreData;

  assert.equal(generated, 1);
  assert.equal(result.aiUsed, true);
  assert.equal(result.model, "gemini-3.5-flash-lite");
  assert.equal(result.sizeAdvice.status, "insufficient_data");
  assert.equal(result.products[0].stock, 7);
  assert.deepEqual([...new Set(result.products[0].variants.map((variant) => variant.size))].sort(), ["M", "S"]);
  assert.equal(groundedData.products[0].stock, 7);
  assert.deepEqual([...new Set(groundedData.products[0].variants.map((variant) => variant.size))].sort(), ["M", "S"]);
  assert.equal(groundedData.sizeGuides.status, "insufficient_data");
  assert.doesNotMatch(JSON.stringify(groundedData), /bodyMeasurements|userId|availablePoints/);
});

test("order lookups stay in the authenticated backend and never reach Gemini", async () => {
  let generated = 0;
  const fallback = makeFallback({
    reply: "Mình tìm thấy một đơn hàng gần đây.",
    products: [],
    orders: [{ orderCode: "ORD-PRIVATE-123456", grandTotal: 500000 }]
  });
  const service = new GeminiChatbotService({
    fallbackService: fallback,
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: true,
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async () => { generated += 1; return (async function* () { yield { text: "Không" }; })(); })
  });

  const result = await service.replyToMessage({ message: "Kiểm tra đơn hàng của tôi", user: { id: 42 } });
  assert.equal(result.orders.length, 1);
  assert.equal(result.aiUsed, false);
  assert.equal(generated, 0);
});

test("personal Rewards balance questions stay in the backend and never reach Gemini", async () => {
  let generated = 0;
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    rewardsPolicyRepository: { getPolicy: async () => { throw new Error("must not look up private points for Gemini"); } },
    apiKey: "test-key", enabled: true, freeTierConfirmed: true, usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async () => { generated += 1; return (async function* () { yield { text: "Không gửi câu trả lời cá nhân." }; })(); })
  });
  const result = await service.replyToMessage({ message: "Điểm của tôi hiện có bao nhiêu?", user: { id: 17 } });
  assert.equal(result.aiUsed, false);
  assert.equal(generated, 0);
});

test("Gemini receives only published aggregate Rewards policy for tier-benefit questions", async () => {
  let request;
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    rewardsPolicyRepository: { getPolicy: async () => ({
      settings: { isEnabled: true, pointValueVnd: 100, maxRedemptionPercent: 20, pointExpiryDays: 365 },
      tiers: [{ tierCode: "silver", displayName: "Silver", minimumSpend: 1_000_000, earnRatePercent: 2, perks: ["Voucher Silver"] }]
    }) },
    apiKey: "test-key", enabled: true, freeTierConfirmed: true, usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async (parameters) => { request = parameters; return (async function* () { yield { text: "Silver tích điểm 2%." }; })(); })
  });
  const result = await service.replyToMessage({ message: "Quyền lợi thành viên Silver và tích điểm ra sao?", user: null });
  assert.equal(result.aiUsed, true);
  assert.match(JSON.stringify(request.contents), /Silver: chi tiêu hợp lệ từ/);
  assert.doesNotMatch(JSON.stringify(request.contents), /availablePoints|userId|pointsDebt/);
});

test("falls back to the verified backup model when the primary generation fails", async () => {
  const models = [];
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: true,
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async ({ model }) => {
      models.push(model);
      if (model === "gemini-3.5-flash-lite") {
        const error = new Error("provider unavailable");
        error.status = 503;
        error.code = "ServiceUnavailable";
        throw error;
      }
      return (async function* () { yield { text: "Câu trả lời dự phòng." }; })();
    })
  });

  const result = await service.replyToMessage({ message: "Tìm áo xanh", user: null });
  assert.equal(result.aiUsed, true);
  assert.deepEqual(models, ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
  const status = await service.getStatus();
  assert.equal(status.usage.requestsToday, 2);
  assert.equal(status.diagnostics.scope, "current_process");
  assert.deepEqual(status.diagnostics.lastExecution, {
    outcome: "success",
    reason: "backup_model_succeeded",
    model: "gemini-3.1-flash-lite",
    errorCode: "503",
    occurredAt: status.diagnostics.lastExecution.occurredAt
  });
  assert.doesNotMatch(JSON.stringify(status), /test-key|provider unavailable/);
});

test("enforces request and token budgets lower than the supplied provider quota", async () => {
  let generated = 0;
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: true,
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async () => { generated += 1; return (async function* () { yield { text: "Đã tìm thấy sản phẩm." }; })(); })
  });

  for (let index = 0; index < 7; index += 1) await service.replyToMessage({ message: "Tìm áo xanh", user: null });
  assert.equal(generated, 6);
  const status = await service.getStatus();
  assert.equal(status.limits.requestsPerMinute, 6);
  assert.equal(status.limits.requestsPerDay, 60);
  assert.equal(status.usage.fallbackRepliesThisProcess, 1);
});

test("admin cannot enable Gemini until Free Tier is explicitly confirmed", async () => {
  const service = new GeminiChatbotService({ apiKey: "test-key", enabled: false, freeTierConfirmed: false, usageRepository: makeUsageRepository() });
  await assert.rejects(service.updateRuntimeConfig({ enabled: true }), { code: "GEMINI_FREE_TIER_NOT_CONFIRMED" });
});

test("admin runtime config survives a service restart through the durable config store", async () => {
  const usageRepository = makeUsageRepository();
  const first = new GeminiChatbotService({ apiKey: "test-key", enabled: false, freeTierConfirmed: true, usageRepository });
  await first.updateRuntimeConfig({ enabled: true, systemInstruction: "Trả lời ngắn gọn." }, { id: 9, role: "ADMIN" });

  const restarted = new GeminiChatbotService({ apiKey: "test-key", enabled: false, freeTierConfirmed: true, usageRepository });
  const status = await restarted.getStatus();
  assert.equal(status.requestedEnabled, true);
  assert.equal(status.systemInstruction, "Trả lời ngắn gọn.");
});

test("database runtime disablement overrides the environment default and is diagnosable", async () => {
  const usageRepository = makeUsageRepository();
  usageRepository.getRuntimeConfig = async () => ({ enabled: false, systemInstruction: "" });
  let generated = 0;
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: true,
    usageRepository,
    clientFactory: () => makeClient(async () => { generated += 1; return (async function* () { yield { text: "must not run" }; })(); })
  });

  const result = await service.replyToMessage({ message: "find blue shirt", user: null });
  const status = await service.getStatus();

  assert.equal(result.aiUsed, false);
  assert.equal(generated, 0);
  assert.equal(status.requestedEnabled, false);
  assert.equal(status.diagnostics.lastExecution.reason, "runtime_disabled");
  assert.doesNotMatch(JSON.stringify(status), /test-key|must not run|find blue shirt/);
});

test("quota denials remain fail-closed and expose only a safe diagnostic code", async () => {
  const usageRepository = makeUsageRepository();
  usageRepository.reserveRequest = async () => ({ allowed: false, reason: "minute_request_limit" });
  let generated = 0;
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: true,
    usageRepository,
    clientFactory: () => makeClient(async () => { generated += 1; return (async function* () { yield { text: "must not run" }; })(); })
  });

  const result = await service.replyToMessage({ message: "find blue shirt", user: null });
  const status = await service.getStatus();

  assert.equal(result.aiUsed, false);
  assert.equal(generated, 0);
  assert.equal(status.diagnostics.lastExecution.reason, "quota_limit_reached");
  assert.equal(status.diagnostics.lastExecution.errorCode, "minute_request_limit");
  assert.doesNotMatch(JSON.stringify(status), /test-key|must not run|find blue shirt/);
});

test("provider diagnostics redact unrecognized error codes", async () => {
  const service = new GeminiChatbotService({
    fallbackService: makeFallback(),
    apiKey: "test-key",
    enabled: true,
    freeTierConfirmed: true,
    primaryModel: "gemini-3.5-flash-lite",
    fallbackModel: "gemini-3.5-flash-lite",
    usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async () => {
      const error = new Error("provider failure");
      error.code = "secret-shaped-provider-detail";
      throw error;
    })
  });

  const result = await service.replyToMessage({ message: "find blue shirt", user: null });
  const status = await service.getStatus();

  assert.equal(result.aiUsed, false);
  assert.equal(status.diagnostics.lastExecution.errorCode, "provider_error");
  assert.doesNotMatch(JSON.stringify(status), /test-key|secret-shaped-provider-detail|provider failure|find blue shirt/);
});

test("redacts emails, phones, order references and addresses", () => {
  const result = redactPrivateText("Mail a@example.com, gọi 0901234567, đơn ORD-AB123456, địa chỉ: 12 Lê Lợi, Q1");
  assert.doesNotMatch(result, /a@example\.com|0901234567|ORD-AB123456|12 Lê Lợi/);
});

test("redacts volunteered names, sizing measurements, birth dates, and Gemini keys", () => {
  const fakeKey = `AIza${"1".repeat(36)}`;
  const result = redactPrivateText(`Tôi tên là Nguyễn Văn A, tư vấn size giúp tôi cao 1m65 nặng 58kg, sinh ngày 01/02/2000; key ${fakeKey}`);
  assert.doesNotMatch(result, /Nguyễn Văn A|1m65|58kg|01\/02\/2000|AIza123/);
  assert.match(result, /tư vấn size/);
});

test("AI stylist only returns in-stock catalog products and passes its grounding instruction", async () => {
  let request;
  const products = [
    { id: 1, name: "Áo thun", categoryName: "Áo", brand: "N&L", price: 200000, finalPrice: 200000, stock: 4, sold: 2, status: "active", thumbnailUrl: "/top.webp" },
    { id: 2, name: "Quần jeans", categoryName: "Quần", brand: "N&L", price: 350000, finalPrice: 350000, stock: 3, sold: 1, status: "active", thumbnailUrl: "/pants.webp" }
  ];
  const service = new GeminiChatbotService({
    fallbackService: { ...makeFallback(), repository: { getActiveProductsForStyling: async () => products } },
    variantRepository: { async findByProductIds() { return new Map([[1, [{ id: 11, productId: 1, status: "active", stock: 4, size: "M", color: "Đen", price: 200000, sku: "TOP-M" }]]]); } },
    apiKey: "test-key", enabled: true, freeTierConfirmed: true, usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async (parameters) => {
      request = parameters;
      return (async function* () { yield { text: '{"items":[{"productId":1,"variantId":11},{"productId":2}],"reason":"Phối áo và quần theo phong cách casual trong ngân sách.","alternatives":[]}' }; })();
    })
  });

  const result = await service.recommendOutfit({ style: "casual", budget: 600000, colors: ["black"] });

  assert.equal(result.aiUsed, true, JSON.stringify(result));
  assert.deepEqual(result.items.map((item) => item.productId), [1, 2]);
  assert.equal(result.items[0].stock, 4);
  assert.equal(result.items[0].finalPrice, 200000);
  assert.match(request.config.systemInstruction, /không đoán chất liệu/);
  assert.equal(request.config.store, false);
});

test("AI stylist falls back to deterministic in-stock recommendations without consuming Gemini", async () => {
  let generated = 0;
  const products = [
    { id: 1, name: "Áo thun basic", category_name: "Áo", brand: "N&L", price: 200000, finalPrice: 200000, stock: 4, sold: 2, status: "active" },
    { id: 2, name: "Quần jeans", category_name: "Quần", brand: "N&L", price: 300000, finalPrice: 300000, stock: 3, sold: 1, status: "active" },
    { id: 3, name: "Áo hết hàng", category_name: "Áo", brand: "N&L", price: 100000, finalPrice: 100000, stock: 0, sold: 20, status: "active" }
  ];
  const service = new GeminiChatbotService({
    fallbackService: { ...makeFallback(), repository: { getActiveProductsForStyling: async () => products } },
    variantRepository: { async findByProductIds() { return new Map(); } },
    enabled: false, usageRepository: makeUsageRepository(),
    clientFactory: () => makeClient(async () => { generated += 1; return (async function* () { yield { text: "{}" }; })(); })
  });

  const result = await service.recommendOutfit({ budget: 600000 });

  assert.equal(result.aiUsed, false);
  assert.equal(generated, 0);
  assert.deepEqual(result.items.map((item) => item.productId), [1, 2]);
  assert.ok(result.items.every((item) => item.stock > 0));
  assert.ok(result.items.reduce((sum, item) => sum + item.finalPrice, 0) <= 600000);
});
