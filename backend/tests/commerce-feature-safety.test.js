import assert from "node:assert/strict";
import test from "node:test";
import { databaseClient } from "../utils/database.util.js";
import { BrandService } from "../services/brand.service.js";
import { CmsService } from "../services/cms.service.js";
import { FlashSaleService } from "../services/flash-sale.service.js";
import { SupportService } from "../services/support.service.js";

test("API route registry imports without startup-time reference errors", async () => {
  const routes = await import("../routes/index.js");
  assert.equal(typeof routes.default, "function");
});

test("brand logo URLs reject executable protocols", async () => {
  const repo = {
    async findBySlug() { return null; },
    async findByName() { return null; }
  };
  const service = new BrandService(repo, {}, (callback) => callback({}));
  await assert.rejects(service.create({ name: "N&L", logoUrl: "javascript:alert(1)" }, { id: 1, role: "ADMIN" }), (error) => error.code === "INVALID_BRAND");
});

test("renaming a brand keeps products linked through the existing brand field", async () => {
  const calls = [];
  const current = { id: 4, name: "Old Label", slug: "old-label", status: "active", isFeatured: false, sortOrder: 0 };
  const repository = {
    async findById() { return current; },
    async findByName() { return null; },
    async findBySlug() { return null; },
    async update(_id, value) { return { ...current, ...value }; }
  };
  const service = new BrandService(repository, {}, (callback) => callback({ async execute(sql, params) { calls.push({ sql, params }); } }));
  await service.update(4, { name: "New Label" }, { id: 2, role: "ADMIN" });
  assert.match(calls[0].sql, /UPDATE products SET brand/);
  assert.deepEqual(calls[0].params, ["New Label", "Old Label"]);
});

test("CMS rejects raw markup fields and invalid publication windows before writing", async () => {
  const service = new CmsService();
  await assert.rejects(service.save({ contentKey: "home-banner", type: "notice", title: "Notice", content: { nested: { script: "alert(1)" } } }, { id: 1, role: "ADMIN" }), (error) => error.code === "CMS_INVALID_CONTENT");
  await assert.rejects(service.save({ contentKey: "home-banner", type: "notice", title: "Notice", startsAt: "2026-12-05T12:00:00Z", endsAt: "2026-12-04T12:00:00Z" }, { id: 1, role: "ADMIN" }), (error) => error.code === "CMS_INVALID_CONTENT");
});

test("Flash Sale pricing uses a matching server rule and reserves its capped units", async () => {
  const service = new FlashSaleService();
  const queries = [];
  const connection = {
    async execute(sql, params) {
      queries.push({ sql, params });
      if (sql.includes("FROM flash_sale_rules r JOIN flash_sale_campaigns")) return [[{
        campaignId: 7, discountType: "percentage", discountValue: 20, campaignLimit: 10, campaignSold: 2,
        ruleId: 9, ruleLimit: 5, ruleSold: 1, specificity: 2
      }]];
      return [{ affectedRows: 1 }];
    }
  };
  const item = { productId: 4, variantId: 3, quantity: 2, _product: { price: 1000, salePrice: null, categoryId: 2, brand: "N&L" }, _variant: { price: 1000, salePrice: null } };

  const reservations = await service.applyPrices([item], connection);

  assert.equal(item.unitPrice, 800);
  assert.equal(item.totalPrice, 1600);
  assert.deepEqual(reservations, [{ campaignId: 7, ruleId: 9, productId: 4, variantId: 3, quantity: 2 }]);
  assert.equal(queries.filter((query) => query.sql.startsWith("UPDATE flash_sale_")).length, 2);
});

test("public Flash Sale catalog returns only active eligible products with bounded pagination", async () => {
  const originalGetPool = databaseClient.getPool;
  const seen = [];
  databaseClient.getPool = () => ({ async execute(sql, params) {
    seen.push({ sql, params });
    if (sql.includes("FROM flash_sale_campaigns WHERE id=?")) return [[{ id: 7, name: "Weekend", status: "active", discount_type: "percentage", discount_value: 15, starts_at: new Date(), ends_at: new Date(Date.now() + 60_000) }]];
    if (sql.startsWith("SELECT COUNT(DISTINCT p.id)")) return [[{ total: 1 }]];
    return [[{ id: 4, name: "Jacket", price: 1000, categoryId: 2, stock: 3, sold: 7, variantCount: 1 }]];
  } });
  try {
    const service = new FlashSaleService();
    const result = await service.listPublicProducts(7, { page: 2, limit: 1000 });
    assert.equal(result.pagination.limit, 48);
    assert.deepEqual(result.pagination, { page: 2, limit: 48, totalItems: 1, totalPages: 1 });
    assert.equal(result.items[0].id, 4);
    assert.match(seen[1].sql, /p\.status='active'/);
    assert.match(seen[1].sql, /r\.quantity_limit IS NULL OR r\.sold_quantity<r\.quantity_limit/);
    assert.match(seen[2].sql, /LIMIT 48 OFFSET 48/);
  } finally {
    databaseClient.getPool = originalGetPool;
  }
});

test("customer support detail is scoped to its owner and hides internal event notes", async () => {
  const originalGetPool = databaseClient.getPool;
  const seen = [];
  databaseClient.getPool = () => ({
    async execute(sql, params) {
      seen.push({ sql, params });
      if (sql.includes("FROM support_tickets WHERE id=? AND customer_id=?")) return [[{ id: 55, customer_id: 12, ticket_code: "NLH-55", subject: "Order help", status: "open" }]];
      if (sql.includes("FROM support_messages")) return [[]];
      if (sql.includes("FROM support_ticket_events")) return [[{ type: "admin_update", note: null, actorName: null }]];
      throw new Error(`Unexpected query: ${sql}`);
    }
  });
  try {
    const service = new SupportService({});
    const result = await service.customerDetail(55, 12);
    assert.deepEqual(seen[0].params, [55, 12]);
    assert.match(seen[0].sql, /customer_id=\?/);
    assert.equal(result.events[0].note, null);
    assert.equal(result.events[0].actorName, null);
    assert.match(seen[2].sql, /NULL AS note,NULL AS actorName/);
  } finally {
    databaseClient.getPool = originalGetPool;
  }
});
