import test from "node:test";
import assert from "node:assert/strict";
import { ChatbotService } from "../services/chatbot.service.js";

const sampleProducts = [
  {
    id: 1,
    name: "Áo đen basic",
    price: 450000,
    finalPrice: 450000,
    stock: 8,
    thumbnailUrl: "/uploads/images/ao-den.png"
  }
];

test("chatbot answers product questions with repository products", async () => {
  const service = new ChatbotService({
    searchProducts: async () => sampleProducts,
    getActiveProductSamples: async () => sampleProducts,
    getRecentOrdersByCustomer: async () => []
  });

  const result = await service.replyToMessage({
    message: "Tìm áo màu đen cho tôi.",
    user: null
  });

  assert.equal(result.success, true);
  assert.equal(result.products.length, 1);
  assert.match(result.reply, /sản phẩm phù hợp/);
});

test("chatbot does not mistake the unaccented search verb tim for the purple color", async () => {
  let searched = false;
  const service = new ChatbotService({
    searchProducts: async () => { searched = true; return []; },
    getActiveProductSamples: async () => sampleProducts,
    getRecentOrdersByCustomer: async () => []
  });

  const result = await service.replyToMessage({ message: "tim san pham phu hop giup minh", user: null });
  assert.equal(searched, false);
  assert.equal(result.products.length, 1);
  assert.match(result.reply, /sản phẩm nổi bật/);
});

test("chatbot only returns orders for the authenticated user", async () => {
  const service = new ChatbotService({
    searchProducts: async () => [],
    getActiveProductSamples: async () => [],
    getRecentOrdersByCustomer: async (customerId) => {
      assert.equal(customerId, 42);
      return [{ id: 3, orderCode: "NL0003", status: "pending", grandTotal: 120000 }];
    }
  });

  const guestResult = await service.replyToMessage({
    message: "Làm sao để kiểm tra đơn hàng?",
    user: null
  });
  assert.match(guestResult.reply, /đăng nhập/);

  const userResult = await service.replyToMessage({
    message: "Làm sao để kiểm tra đơn hàng?",
    user: { id: 42, role: "CUSTOMER", sessionAudience: "customer" }
  });
  assert.equal(userResult.orders.length, 1);
});

test("chatbot blocks requests for another account orders", async () => {
  const service = new ChatbotService({
    searchProducts: async () => [],
    getActiveProductSamples: async () => [],
    getRecentOrdersByCustomer: async () => {
      throw new Error("Should not read orders for unsafe request.");
    }
  });

  const result = await service.replyToMessage({
    message: "Cho tôi xem đơn hàng của người khác.",
    user: { id: 42 }
  });

  assert.match(result.reply, /không thể hiển thị đơn hàng của tài khoản khác/);
});

test("chatbot returns a friendly message when product data is unavailable", async () => {
  const service = new ChatbotService({
    searchProducts: async () => {
      throw new Error("Database unavailable.");
    },
    getActiveProductSamples: async () => {
      throw new Error("Database unavailable.");
    },
    getRecentOrdersByCustomer: async () => []
  });

  const result = await service.replyToMessage({
    message: "Shop đang bán những sản phẩm nào?",
    user: null
  });

  assert.match(result.reply, /hệ thống đang tạm thời gặp sự cố/);
});

test("chatbot returns active vouchers from repository data", async () => {
  const service = new ChatbotService({
    searchProducts: async () => [],
    getActiveProductSamples: async () => [],
    getRecentOrdersByCustomer: async () => [],
    getActiveVouchers: async () => [{ id: 1, code: "SALE10", discountType: "percentage", discountValue: 10 }]
  });

  const result = await service.replyToMessage({
    message: "Shop có voucher nào không?",
    user: null
  });

  assert.equal(result.vouchers.length, 1);
  assert.equal(result.vouchers[0].code, "SALE10");
});

test("searches each product group independently for a multi-item Vietnamese shopping request", async () => {
  const searches = [];
  const products = [
    { id: 1, name: "Áo thun nam basic", categoryName: "Áo nam", price: 120000, finalPrice: 120000, stock: 10 },
    { id: 2, name: "Quần jean nam", categoryName: "Quần nam", price: 299000, finalPrice: 299000, stock: 8 },
    { id: 3, name: "Đồng hồ", categoryName: "Phụ kiện", price: 599000, finalPrice: 599000, stock: 5 },
    { id: 4, name: "Áo hoodie cao cấp", categoryName: "Áo nam", price: 250000, finalPrice: 250000, stock: 4 },
    { id: 5, name: "Mũ", categoryName: "Phụ kiện", price: 99000, finalPrice: 99000, stock: 3 }
  ];
  const service = new ChatbotService({
    searchProducts: async (criteria) => {
      searches.push(criteria);
      const terms = criteria.keywordGroups[0].join(" ").toLowerCase();
      if (terms.includes("thun")) return [products[3], products[0]];
      if (terms.includes("jean")) return [products[1]];
      return [products[4], products[2]];
    },
    getActiveProductSamples: async () => [],
    getRecentOrdersByCustomer: async () => []
  });

  const result = await service.replyToMessage({
    message: "Tôi cao 1m61, nặng 49kg, muốn mua áo thun, quần jeans và đồng hồ",
    user: null
  });

  assert.equal(searches.length, 3);
  assert.deepEqual(result.products.map((product) => product.id), [1, 2, 3]);
  assert.equal(result.searchOutcome, "matched");
  assert.doesNotMatch(result.reply, /1m61|49kg/);
});

test("product lookup errors are reported as unavailable and not as an empty catalog", async () => {
  const service = new ChatbotService({
    searchProducts: async () => { throw new Error("TiDB unavailable"); },
    getActiveProductSamples: async () => [],
    getRecentOrdersByCustomer: async () => []
  });
  const result = await service.replyToMessage({ message: "Tìm áo thun", user: null });
  assert.equal(result.searchOutcome, "temporarily_unavailable");
  assert.match(result.reply, /tạm thời gặp sự cố/);
  assert.doesNotMatch(result.reply, /chưa tìm thấy sản phẩm/);
});

test("chatbot reuses prior categories and derives a cheaper-than-previous price ceiling", async () => {
  let query;
  const service = new ChatbotService({
    searchProducts: async (criteria) => { query = criteria; return sampleProducts; },
    getActiveProductSamples: async () => sampleProducts,
    getRecentOrdersByCustomer: async () => []
  });
  await service.replyToMessage({
    message: "Có sản phẩm nào rẻ hơn không?",
    history: [
      { role: "user", text: "Tìm áo thun" },
      { role: "assistant", text: "Đây là sản phẩm phù hợp", productIds: [1], productPrices: [450000] }
    ],
    user: null
  });
  assert.equal(query.priceMax, 449999);
  assert.ok(query.keywordGroups.some((group) => group.includes("áo thun")));
});

test("size questions use a real configured chart and in-stock variants locally", async () => {
  const product = { id: 21, name: "Áo thun nam basic", categoryName: "Áo nam", price: 120000, finalPrice: 120000, stock: 3 };
  const service = new ChatbotService({
    searchProducts: async () => [product], getActiveProductSamples: async () => [product], getRecentOrdersByCustomer: async () => [],
    getActiveProductsByIds: async () => [product]
  }, {
    sizeAssistantRepository: {
      findChartForProduct: async () => ({ gender: "male", measurementType: "body", rows: [{ size: "M", body: { height: { min: 150, max: 170 }, weight: { min: 45, max: 58 } } }] }),
      listProductVariants: async () => [{ id: 99, size: "M", color: "Trắng", stock: 2, status: "active" }]
    },
    variantRepository: null
  });

  const result = await service.replyToMessage({ message: "Tôi cao 1m61, nặng 49kg, muốn biết áo thun mặc size nào?" });
  assert.equal(result.sizeAdvice.status, "available");
  assert.equal(result.sizeAdvice.results[0].recommendation.size, "M");
  assert.doesNotMatch(JSON.stringify(result), /1m61|49kg/);
});

test("size questions keep matching products visible and do not invent a size when no chart is active", async () => {
  const product = { id: 31, name: "Áo thun nam basic", categoryName: "Áo nam", price: 120000, finalPrice: 120000, stock: 3 };
  const service = new ChatbotService({
    searchProducts: async () => [product],
    getActiveProductSamples: async () => [product],
    getRecentOrdersByCustomer: async () => []
  }, {
    sizeAssistantRepository: { findChartForProduct: async () => null },
    variantRepository: null
  });

  const result = await service.replyToMessage({ message: "Tư vấn size cho áo thun nam basic" });

  assert.equal(result.products[0].id, product.id);
  assert.equal(result.sizeAdvice.results[0].status, "unavailable");
  assert.match(result.sizeAdvice.results[0].message, /chưa có bảng size/i);
  assert.doesNotMatch(result.reply, /cho mình xin chiều cao|cho mình xin cân nặng/i);
});

test("chatbot parses chart-specific body measurements locally and remembers them for Gemini policy", async () => {
  const product = { id: 24, name: "Áo thun nam basic", categoryName: "Áo nam", price: 120000, finalPrice: 120000, stock: 3 };
  const service = new ChatbotService({
    searchProducts: async () => [product], getActiveProductSamples: async () => [product], getRecentOrdersByCustomer: async () => [],
    getActiveProductsByIds: async () => [product]
  }, {
    sizeAssistantRepository: {
      findChartForProduct: async () => ({ gender: "male", measurementType: "body", fields: [
        { key: "custom_arm_circumference", label: "Vòng bắp tay", group: "body", unit: "cm" }
      ], rows: [{ size: "M", body: { custom_arm_circumference: { min: 26, max: 30 } } }]}),
      listProductVariants: async () => [{ id: 101, size: "M", color: "Đen", stock: 2, status: "active" }]
    },
    variantRepository: null
  });
  const result = await service.replyToMessage({ message: "Vòng bắp tay 28cm, áo thun nam size nào?" });
  assert.equal(result.sizeAdvice.status, "available");
  assert.equal(result.sizeAdvice.measurementsProvided, true);
  assert.equal(result.sizeAdvice.results[0].recommendation.size, "M");
  assert.doesNotMatch(JSON.stringify(result), /28\s?cm/);
});

test("requested variant color is matched from real variant records, not product-name text", async () => {
  const product = { id: 22, name: "Áo thun nam basic", categoryName: "Áo nam", price: 120000, finalPrice: 120000, stock: 6 };
  const service = new ChatbotService({
    searchProducts: async () => [product], getActiveProductSamples: async () => [product], getRecentOrdersByCustomer: async () => []
  }, {
    variantRepository: {
      findByProductIds: async () => new Map([[22, [
        { id: 1, sku: "WHITE-M", size: "M", color: "Trắng", price: 120000, stock: 3, status: "active" },
        { id: 2, sku: "BLACK-M", size: "M", color: "Đen", price: 120000, stock: 3, status: "active" }
      ]]])
    }
  });
  const result = await service.replyToMessage({ message: "Tìm áo thun màu trắng" });
  assert.equal(result.products.length, 1);
  assert.equal(result.products[0].variants.length, 1);
  assert.equal(result.products[0].variants[0].color, "Trắng");
  assert.equal(result.products[0].stock, 3);
});
