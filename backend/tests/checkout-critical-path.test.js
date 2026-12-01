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

test("checkout locks shared products once in stable order and decrements aggregate stock once", async () => {
  const lockCalls = [];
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
  const repository = {
    async createActiveCart() { return 33; },
    async findSelectedItemsByCartId() { return selectedItems; },
    async findProductForUpdate(productId) { lockCalls.push(`product:${productId}`); return products.get(Number(productId)); },
    async createOrder() { return 501; },
    async createOrderDetails() {},
    async addOrderHistory() {},
    async createPaymentTransaction() { return 601; },
    async addPaymentHistory() {},
    async updateProductInventory(productId, quantity) { productUpdates.push([productId, quantity]); return true; },
    async deleteItems() {},
    async findOrderById() { return { toJSON: () => ({ id: 501, orderCode: "ORD-QA-501", status: "pending", paymentMethod: "cod", grandTotal: 530000 }) }; }
  };
  const variantsRepository = {
    async findById(id) { lockCalls.push(`variant:${id}`); return variants.get(Number(id)); },
    async updateInventory(id, quantity) { variantUpdates.push([Number(id), quantity]); return true; }
  };
  const service = new CartService(
    repository,
    variantsRepository,
    { async validateVoucher() { return null; } },
    { async notifyAdmin() {} },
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

  assert.equal(result.order.orderCode, "ORD-QA-501");
  assert.deepEqual(lockCalls, ["product:10", "variant:201", "variant:202", "product:20"]);
  assert.deepEqual(variantUpdates, [[202, 1], [201, 2]]);
  assert.deepEqual(productUpdates, [[10, 3], [20, 2]]);
});
