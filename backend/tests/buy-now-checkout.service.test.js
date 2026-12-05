import test from "node:test";
import assert from "node:assert/strict";
import { CartService, calculateCheckoutTotals } from "../services/cart.service.js";
import { validateCheckoutRequest } from "../validators/cart.validator.js";

test("buy-now validator accepts one product item", () => {
  const result = validateCheckoutRequest({
    body: {
      checkoutMode: "buy_now",
      items: [{ product_id: 9, variant_id: null, quantity: 1 }],
      customerName: "Nguyen Van A",
      customerEmail: "customer@example.com",
      customerPhone: "0912345678",
      shippingAddress: {
        receiver_name: "Nguyen Van A",
        receiver_phone: "0912345678",
        detail_address: "123 Nguyen Hue",
        province_name: "TP. Ho Chi Minh",
        ward_name: "Ben Nghe"
      },
      paymentMethod: "cod"
    }
  });

  assert.equal(result.isValid, true);
});

test("buy-now validator accepts a bounded outfit bundle and validates each item", () => {
  const result = validateCheckoutRequest({
    body: {
      checkoutMode: "buy_now",
      items: [
        { product_id: 9, variant_id: 91, quantity: 1 },
        { product_id: 10, quantity: 1 }
      ],
      customerName: "Nguyen Van A",
      customerEmail: "customer@example.com",
      customerPhone: "0912345678",
      shippingAddress: {
        receiver_name: "Nguyen Van A",
        receiver_phone: "0912345678",
        detail_address: "123 Nguyen Hue",
        province_name: "TP. Ho Chi Minh",
        ward_name: "Ben Nghe"
      },
      paymentMethod: "cod"
    }
  });

  assert.equal(result.isValid, true);
});

test("checkout validator requires an explicit payment method", () => {
  const result = validateCheckoutRequest({
    body: {
      checkoutMode: "cart",
      customerName: "Nguyen Van A",
      customerEmail: "customer@example.com",
      customerPhone: "0912345678",
      shippingAddress: {
        receiver_name: "Nguyen Van A",
        receiver_phone: "0912345678",
        detail_address: "123 Nguyen Hue",
        province_name: "TP. Ho Chi Minh",
        ward_name: "Ben Nghe"
      }
    }
  });

  assert.equal(result.isValid, false);
  assert.ok(result.errors.some((error) => error.code === "PAYMENT_METHOD_REQUIRED"));
});

test("buy-now rebuilds price, sku and image from database product", async () => {
  const product = {
    id: 9,
    name: "Day chuyen",
    sku: "SP006",
    status: "active",
    stock: 5,
    price: 12000000,
    salePrice: 9999000,
    thumbnailUrl: "/uploads/red.webp",
    galleryUrls: ["/uploads/black.webp"]
  };
  const repository = {
    async findProductForUpdate() { return product; },
    async countActiveVariantsForProduct() { return 0; }
  };
  const service = new CartService(repository, {}, {});

  const [item] = await service.buildBuyNowItems([{
    product_id: 9,
    quantity: 2,
    unit_price: 1,
    selected_image_url: "/uploads/black.webp"
  }], {});

  assert.equal(item.unitPrice, 9999000);
  assert.equal(item.totalPrice, 19998000);
  assert.equal(item.productImageUrl, "/uploads/black.webp");
  assert.equal(item.productSku, "SP006");
});

test("buy-now bundle rebuilds current prices and stock for every selected product", async () => {
  const products = new Map([
    [9, { id: 9, name: "Áo", sku: "SP009", status: "active", stock: 5, price: 200000, salePrice: 180000, thumbnailUrl: "/uploads/top.webp", galleryUrls: [] }],
    [10, { id: 10, name: "Quần", sku: "SP010", status: "active", stock: 4, price: 300000, salePrice: null, thumbnailUrl: "/uploads/bottom.webp", galleryUrls: [] }]
  ]);
  const lockOrder = [];
  const repository = {
    async findProductForUpdate(id) { lockOrder.push(Number(id)); return products.get(Number(id)); },
    async countActiveVariantsForProduct() { return 0; }
  };
  const service = new CartService(repository, {}, {});

  const items = await service.buildBuyNowItems([
    { product_id: 10, quantity: 2, unit_price: 1 },
    { product_id: 9, quantity: 1, unit_price: 1 }
  ], {});

  assert.equal(items.length, 2);
  assert.deepEqual(lockOrder, [9, 10], "product row locks use a stable order to avoid opposing bundle deadlocks");
  assert.deepEqual(items.map(({ productId, unitPrice, totalPrice }) => ({ productId, unitPrice, totalPrice })), [
    { productId: 10, unitPrice: 300000, totalPrice: 600000 },
    { productId: 9, unitPrice: 180000, totalPrice: 180000 },
  ]);
});

test("buy-now requires a variant when the product has variants", async () => {
  const repository = {
    async findProductForUpdate() {
      return { id: 2, status: "active", stock: 10, price: 100000, thumbnailUrl: "/shirt.webp", galleryUrls: [] };
    },
    async countActiveVariantsForProduct() { return 2; }
  };
  const service = new CartService(repository, {}, {});

  await assert.rejects(
    service.buildBuyNowItems([{ product_id: 2, quantity: 1 }], {}),
    (error) => error.code === "CART_VARIANT_REQUIRED"
  );
});

test("checkout totals expose included VAT and free shipping threshold", () => {
  assert.deepEqual(calculateCheckoutTotals({ subtotal: 199000, discountTotal: 0 }), {
    subtotal: 199000,
    discountTotal: 0,
    eligibleAmount: 199000,
    taxTotal: 18091,
    shippingFee: 30000,
    grandTotal: 229000
  });

  assert.deepEqual(calculateCheckoutTotals({ subtotal: 500000, discountTotal: 0 }), {
    subtotal: 500000,
    discountTotal: 0,
    eligibleAmount: 500000,
    taxTotal: 45455,
    shippingFee: 0,
    grandTotal: 500000
  });

  assert.equal(calculateCheckoutTotals({ subtotal: 199000, discountTotal: 0, shippingDiscountPercent: 50 }).shippingFee, 15000);
  assert.equal(calculateCheckoutTotals({ subtotal: 199000, discountTotal: 0, shippingDiscountPercent: 150 }).shippingFee, 0);
});
