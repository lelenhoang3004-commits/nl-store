import test from "node:test";
import assert from "node:assert/strict";
import { CartRepository } from "../repositories/cart.repository.js";
import { ProductVariantRepository } from "../repositories/product-variant.repository.js";
import { CartService } from "../services/cart.service.js";

test("product and variant inventory changes use conditional batched statements", async () => {
  const calls = [];
  const connection = {
    async execute(sql, values) {
      calls.push({ sql, values });
      return [{ affectedRows: 2 }];
    }
  };

  const productsUpdated = await new CartRepository({}).updateProductInventories([
    { productId: 20, quantity: 2 },
    { productId: 10, quantity: 1 },
    { productId: 20, quantity: 3 }
  ], connection);
  const variantsUpdated = await new ProductVariantRepository({}).updateInventories([
    { id: 202, quantity: 2 },
    { id: 201, quantity: 1 }
  ], connection);

  assert.equal(productsUpdated, true);
  assert.equal(variantsUpdated, true);
  assert.equal(calls.length, 2, "each inventory table should be updated in one round trip");
  assert.match(calls[0].sql, /UPDATE products/);
  assert.match(calls[0].sql, /stock >= CASE id/);
  assert.deepEqual(calls[0].values, [10, 1, 20, 5, 10, 1, 20, 5, 10, 20, 10, 1, 20, 5]);
  assert.match(calls[1].sql, /UPDATE product_variants/);
  assert.ok(calls[1].sql.indexOf("SET status =") < calls[1].sql.indexOf("stock = stock -"), "variant status is computed from pre-decrement stock");
  assert.match(calls[1].sql, /stock >= CASE id/);
  assert.deepEqual(calls[1].values, [201, 1, 202, 2, 201, 1, 202, 2, 201, 1, 202, 2, 201, 202, 201, 1, 202, 2]);
});

test("variant checkout locks are acquired by ascending id in one query", async () => {
  let call;
  const connection = {
    async execute(sql, values) {
      call = { sql, values };
      return [[
        { id: 201, product_id: 10, sku: "V-201", stock: 3, status: "active" },
        { id: 202, product_id: 10, sku: "V-202", stock: 2, status: "active" }
      ]];
    }
  };
  const variants = await new ProductVariantRepository({}).findByIds([202, 201], { connection, forUpdate: true });

  assert.match(call.sql, /ORDER BY id ASC FOR UPDATE/);
  assert.deepEqual(call.values, [201, 202]);
  assert.deepEqual([...variants.keys()], [201, 202]);
});

test("order detail inserts are batched without dropping or reordering cart lines", async () => {
  const calls = [];
  const repository = new CartRepository({});
  const connection = {
    async execute(sql, values) {
      calls.push({ sql, values });
      return [{ affectedRows: values.length / 12 }];
    }
  };
  const items = Array.from({ length: 101 }, (_, index) => ({
    productId: index + 1,
    productName: `Product ${index + 1}`,
    productSku: `SKU-${index + 1}`,
    productImageUrl: `/image-${index + 1}.webp`,
    variantId: null,
    size: null,
    color: null,
    quantity: 1,
    unitPrice: 1000 + index,
    totalPrice: 1000 + index
  }));

  await repository.createOrderDetails(77, items, connection);

  assert.equal(calls.length, 2, "101 line items should use two bounded SQL statements");
  assert.equal(calls[0].values.length, 1200);
  assert.equal(calls[1].values.length, 12);
  assert.match(calls[0].sql, /^INSERT INTO order_details/);
  assert.deepEqual(calls[0].values.slice(0, 12), [77, 1, "Product 1", "SKU-1", "/image-1.webp", null, null, null, 1, 1000, 0, 1000]);
  assert.deepEqual(calls[1].values, [77, 101, "Product 101", "SKU-101", "/image-101.webp", null, null, null, 1, 1100, 0, 1100]);
});

test("active cart upsert returns the existing id in one statement", async () => {
  const calls = [];
  const repository = new CartRepository({});
  const connection = {
    async execute(sql, values) {
      calls.push({ sql, values });
      return [{ insertId: 33 }];
    }
  };

  assert.equal(await repository.createActiveCart(9, connection), 33);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID\(id\)/);
  assert.deepEqual(calls[0].values, [9]);
});

test("checkout recovery performs one customer-scoped lookup using the unique order code", async () => {
  const calls = [];
  const repository = new CartRepository({
    getPool() {
      return {
        async execute(sql, values) {
          calls.push({ sql, values });
          return [[{
            id: 501,
            order_code: "ORD-ATTEMPT-501",
            customer_id: 9,
            payment_transaction_id: 601,
            payment_order_id: 501,
            transaction_method: "cod",
            transaction_status: "pending",
            transaction_currency: "VND",
            transaction_metadata: { checkoutAttemptId: "12345678-1234-4234-8234-123456789012" }
          }]];
        }
      };
    }
  });

  const record = await repository.findCheckoutAttempt(9, "ORD-ATTEMPT-501");
  assert.equal(record.order.id, 501);
  assert.equal(record.paymentTransaction.id, 601);
  assert.match(calls[0].sql, /o\.customer_id = \?/);
  assert.match(calls[0].sql, /o\.order_code = \?/);
  assert.deepEqual(calls[0].values, [9, "ORD-ATTEMPT-501"]);
  assert.equal(calls.length, 1);
});

test("product checkout locks unique products in ascending order with one query", async () => {
  let call;
  const repository = new CartRepository({});
  const connection = {
    async execute(sql, values) {
      call = { sql, values };
      return [[
        { id: 10, name: "First", status: "active", stock: 4, price: 100000, sku: "P-10" },
        { id: 20, name: "Second", status: "active", stock: 3, price: 200000, sku: "P-20" }
      ]];
    }
  };

  const products = await repository.findProductsForUpdate([20, 10, 20], connection);

  assert.match(call.sql, /ORDER BY id ASC\s+FOR UPDATE/);
  assert.deepEqual(call.values, [10, 20]);
  assert.deepEqual([...products.keys()], [10, 20]);
});

test("checkout locks shared products once in stable order and decrements aggregate stock once", async () => {
  const lockCalls = [];
  const dbCalls = [];
  const variantUpdates = [];
  const productUpdates = [];
  const products = new Map([
    [10, { id: 10, name: "Variant product", status: "active", stock: 10, price: 100000, salePrice: null, sku: "P-10", thumbnailUrl: "/p10.webp", galleryUrls: [] }],
    [20, { id: 20, name: "Simple product", status: "active", stock: 5, price: 200000, salePrice: null, sku: "P-20", thumbnailUrl: "/p20.webp", galleryUrls: [] }]
  ]);
  const variants = new Map([
    [201, { id: 201, productId: 10, status: "active", stock: 5, size: "M", color: "Black", price: 100000 }],
    [202, { id: 202, productId: 10, status: "active", stock: 5, size: "L", color: "Black", price: 100000 }]
  ]);
  const selectedItems = [
    { id: 1, productId: 10, variantId: 202, variantKey: "v202", size: "L", color: "Black", quantity: 1, unitPrice: 100000, totalPrice: 100000, isSelected: true, productName: "Variant product", productSku: "P-10", productImageUrl: "/p10.webp" },
    { id: 2, productId: 20, variantId: null, quantity: 2, unitPrice: 200000, totalPrice: 400000, isSelected: true, productName: "Simple product", productSku: "P-20", productImageUrl: "/p20.webp" },
    { id: 3, productId: 10, variantId: 201, variantKey: "v201", size: "M", color: "Black", quantity: 2, unitPrice: 100000, totalPrice: 200000, isSelected: true, productName: "Variant product", productSku: "P-10", productImageUrl: "/p10.webp" }
  ];
  let createdOrderPayload;
  const repository = {
    async createActiveCart() { dbCalls.push("cart upsert"); return 33; },
    async findSelectedItemsByCartId() { dbCalls.push("selected cart items"); return selectedItems; },
    async findProductsForUpdate(productIds) {
      dbCalls.push("product lock batch");
      productIds.forEach((productId) => lockCalls.push(`product:${productId}`));
      return new Map(productIds.map((productId) => [productId, products.get(Number(productId))]));
    },
    async findProductForUpdate(productId) { dbCalls.push("product lock"); lockCalls.push(`product:${productId}`); return products.get(Number(productId)); },
    async createOrder(payload) { dbCalls.push("order insert"); createdOrderPayload = payload; return 501; },
    async createOrderDetails() { dbCalls.push("order details batch"); },
    async addOrderHistory() { dbCalls.push("order history"); },
    async createPaymentTransaction() { dbCalls.push("payment insert"); return 601; },
    async addPaymentHistory() { dbCalls.push("payment history"); },
    async updateProductInventories(updates) {
      dbCalls.push("product inventory batch");
      productUpdates.push(...updates.map(({ productId, quantity }) => [productId, quantity]));
      return true;
    },
    async deleteItems() { dbCalls.push("cart cleanup"); },
    async findOrderById() { throw new Error("checkout response should not re-read the inserted order"); }
  };
  const variantsRepository = {
    async findByIds(ids, options) {
      assert.equal(options.forUpdate, true);
      dbCalls.push("variant lock batch");
      const sortedIds = [...ids].map(Number).sort((left, right) => left - right);
      sortedIds.forEach((id) => lockCalls.push(`variant:${id}`));
      return new Map(sortedIds.filter((id) => variants.has(id)).map((id) => [id, variants.get(id)]));
    },
    async updateInventories(updates) {
      dbCalls.push("variant inventory batch");
      variantUpdates.push(...updates.map(({ id, quantity }) => [id, quantity]));
      return true;
    }
  };
  const service = new CartService(
    repository,
    variantsRepository,
    { async validateVoucher() { return null; } },
    { async notifyAdminMany(payloads) { dbCalls.push(`admin notification batch:${payloads.length}`); } },
    {},
    async (callback) => callback({}),
    false
  );

  const result = await service.checkout(9, {
    checkoutMode: "cart",
    customerName: "QA shopper",
    customerEmail: "qa@example.invalid",
    customerPhone: "0900000000",
    shippingAddress: { detail_address: "QA address", province_name: "QA city", ward_name: "QA ward", full_address: "QA address" },
    paymentMethod: "cod"
  });

  assert.equal(result.order.orderCode, createdOrderPayload.orderCode);
  assert.equal(result.order.id, 501);
  assert.equal(result.order.customerId, 9);
  assert.equal(result.order.customerEmail, "qa@example.invalid");
  assert.equal(result.order.status, "pending");
  assert.equal(result.order.grandTotal, 700000);
  assert.equal(result.order.createdAt, null, "the immediate checkout result does not wait for a timestamp-only reread");
  assert.equal(dbCalls.length, 13, "cart checkout batches product and variant locks and inventory writes");
  assert.equal(dbCalls.filter((call) => call === "product lock batch").length, 1);
  assert.equal(dbCalls.filter((call) => call === "variant lock batch").length, 1);
  assert.equal(dbCalls.filter((call) => call.startsWith("admin notification batch:")).length, 1);
  assert.deepEqual(lockCalls, ["product:10", "product:20", "variant:201", "variant:202"]);
  assert.deepEqual(variantUpdates, [[201, 2], [202, 1]]);
  assert.deepEqual(productUpdates, [[10, 3], [20, 2]]);
});
