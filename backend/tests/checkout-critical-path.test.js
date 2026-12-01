import test from "node:test";
import assert from "node:assert/strict";
import { CartRepository } from "../repositories/cart.repository.js";
import { CartService } from "../services/cart.service.js";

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
    async findProductForUpdate(productId) { dbCalls.push("product lock"); lockCalls.push(`product:${productId}`); return products.get(Number(productId)); },
    async createOrder(payload) { dbCalls.push("order insert"); createdOrderPayload = payload; return 501; },
    async createOrderDetails() { dbCalls.push("order details batch"); },
    async addOrderHistory() { dbCalls.push("order history"); },
    async createPaymentTransaction() { dbCalls.push("payment insert"); return 601; },
    async addPaymentHistory() { dbCalls.push("payment history"); },
    async updateProductInventory(productId, quantity) { dbCalls.push("product inventory"); productUpdates.push([productId, quantity]); return true; },
    async deleteItems() { dbCalls.push("cart cleanup"); },
    async findOrderById() { throw new Error("checkout response should not re-read the inserted order"); }
  };
  const variantsRepository = {
    async findById(id) { dbCalls.push("variant lock"); lockCalls.push(`variant:${id}`); return variants.get(Number(id)); },
    async updateInventory(id, quantity) { dbCalls.push("variant inventory"); variantUpdates.push([Number(id), quantity]); return true; }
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
  assert.equal(dbCalls.length, 17, "three checkout lines use 17 serialized repository round trips in this mock path");
  assert.equal(dbCalls.filter((call) => call.startsWith("admin notification batch:")).length, 1);
  assert.deepEqual(lockCalls, ["product:10", "variant:201", "variant:202", "product:20"]);
  assert.deepEqual(variantUpdates, [[202, 1], [201, 2]]);
  assert.deepEqual(productUpdates, [[10, 3], [20, 2]]);
});
