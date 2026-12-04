import assert from "node:assert/strict";
import test from "node:test";
import { SupplierService } from "../services/supplier.service.js";

function createConfirmHarness({ initialStock = 4, failMovement = false, status = "draft" } = {}) {
  let stock = initialStock;
  const movements = [];
  const receipt = { id: 19, code: "PN-TEST", supplierId: 2, supplierName: "Supplier", status };
  const item = { id: 32, productId: 5, variantId: 9, sku: "SKU-9", productName: "Shirt", size: "M", color: "Blue", quantity: 3, unitCost: 125000 };
  const repository = {
    async getReceiptForUpdate() { return receipt; },
    async listReceiptItems() { return [item]; },
    async updateCurrentCost(_productId, _variantId, cost) { item.currentCost = cost; },
    async updateReceiptConfirmed() { receipt.status = "confirmed"; },
    async getReceipt() { return { ...receipt, items: [item], payments: [] }; }
  };
  const inventory = {
    async lockProduct(id) { return { id, name: "Shirt", sku: "P-5", variant_count: 1 }; },
    async lockVariant(_productId, id) { return { id, sku: "SKU-9", size: "M", color: "Blue", stock }; },
    async updateStock({ stock: next }) { stock = next; return true; },
    async insertMovement(entry) { movements.push(entry); if (failMovement) throw new Error("movement write failed"); return movements.length; }
  };
  const connection = {};
  const transactionRunner = async (callback) => {
    const originalStock = stock; const originalMovements = movements.length; const originalStatus = receipt.status; const originalCost = item.currentCost;
    try { return await callback(connection); }
    catch (error) { stock = originalStock; movements.length = originalMovements; receipt.status = originalStatus; item.currentCost = originalCost; throw error; }
  };
  return { service: new SupplierService(repository, inventory, transactionRunner), movements, receipt, get stock() { return stock; } };
}

test("confirming a supplier receipt updates the selected SKU, cost and inventory ledger atomically", async () => {
  const harness = createConfirmHarness();
  const result = await harness.service.confirmReceipt(19, { id: 7 });
  assert.equal(harness.stock, 7);
  assert.equal(harness.movements.length, 1);
  assert.equal(harness.movements[0].type, "inbound");
  assert.equal(harness.movements[0].delta, 3);
  assert.equal(harness.movements[0].stockBefore, 4);
  assert.equal(harness.movements[0].stockAfter, 7);
  assert.equal(harness.movements[0].referenceKey, "supplier-receipt:19:item:32");
  assert.equal(harness.receipt.status, "confirmed");
  assert.equal(result.items[0].currentCost, 125000);
  assert.equal(result.replayed, false);
});

test("reconfirming a completed supplier receipt never adds the stock twice", async () => {
  const harness = createConfirmHarness({ initialStock: 7, status: "confirmed" });
  const result = await harness.service.confirmReceipt(19, { id: 7 });
  assert.equal(harness.stock, 7);
  assert.equal(harness.movements.length, 0);
  assert.equal(result.replayed, true);
});

test("a ledger failure rolls back supplier receipt stock, cost and status", async () => {
  const harness = createConfirmHarness({ failMovement: true });
  await assert.rejects(harness.service.confirmReceipt(19, { id: 7 }), /movement write failed/);
  assert.equal(harness.stock, 4);
  assert.equal(harness.movements.length, 0);
  assert.equal(harness.receipt.status, "draft");
});

test("a purchase receipt snapshots supplier prices and creates a draft without changing stock", async () => {
  let savedReceipt;
  let savedItem;
  const repository = {
    async findReceiptByIdempotencyKey() { return null; },
    async getSupplier() { return { id: 2, status: "active" }; },
    async getSupplierCatalogForUpdate() { return [{ id: 3, productId: 5, variantId: null, productName: "Shirt", productSku: "SHIRT-1", unitCost: 12.34, minimumOrderQuantity: 2 }]; },
    async createReceipt(data) { savedReceipt = data; return 19; },
    async insertReceiptItem(_receiptId, data) { savedItem = data; },
    async getReceipt(id) { return { id, status: "draft" }; }
  };
  const service = new SupplierService(repository, {}, async (callback) => callback({}));
  const receipt = await service.createReceipt({ supplierId: 2, items: [{ catalogId: 3, quantity: 2 }], idempotencyKey: "12345678-1234-4234-8234-123456789012" }, { id: 7 });
  assert.equal(savedReceipt.totalCost, 24.68);
  assert.equal(savedItem.unitCost, 12.34);
  assert.equal(savedItem.lineTotal, 24.68);
  assert.equal(receipt.status, "draft");
});

test("an idempotent receipt retry returns the same receipt and rejects changed contents", async () => {
  const key = "12345678-1234-4234-8234-123456789012";
  let createCalls = 0;
  const repository = {
    async findReceiptByIdempotencyKey() { return { id: 19, supplierId: 2, requestHash: "will-be-set" }; },
    async getReceipt(id) { return { id, status: "draft" }; },
    async getSupplier() { return { id: 2, status: "active" }; },
    async createReceipt() { createCalls += 1; return 19; }
  };
  const items = [{ catalogId: 3, quantity: 2 }];
  const crypto = await import("node:crypto");
  repository.findReceiptByIdempotencyKey = async () => ({ id: 19, supplierId: 2, requestHash: crypto.createHash("sha256").update(JSON.stringify({ supplierId: 2, items, note: null })).digest("hex") });
  const service = new SupplierService(repository, {}, async (callback) => callback({}));
  const result = await service.createReceipt({ supplierId: 2, items, idempotencyKey: key });
  assert.equal(result.id, 19);
  assert.equal(createCalls, 0);
  await assert.rejects(service.createReceipt({ supplierId: 2, items: [{ catalogId: 3, quantity: 3 }], idempotencyKey: key }), (error) => error.code === "SUPPLIER_RECEIPT_KEY_REUSED");
});

test("supplier payments are idempotent and cannot exceed the confirmed receipt balance", async () => {
  const receipt = { id: 19, supplierId: 2, status: "confirmed", amountPaid: 50, totalCost: 250 };
  const payments = [];
  const repository = {
    async findPaymentByIdempotencyKey(key) { return payments.find((payment) => payment.key === key) || null; },
    async getReceiptForUpdate() { return receipt; },
    async insertPayment(data) { const saved = { id: payments.length + 1, receiptId: data.receiptId, amount: data.amount, method: data.method, reference: data.reference, key: data.idempotencyKey }; payments.push(saved); return saved.id; },
    async updateAmountPaid(_id, amount) { receipt.amountPaid = amount; }
  };
  const service = new SupplierService(repository, {}, async (callback) => callback({}));
  const payload = { amount: 100, method: "bank_transfer", reference: "BANK-100", idempotencyKey: "pay-12345678-1234-4234-8234" };
  const first = await service.recordPayment(19, payload, { id: 7 });
  const retry = await service.recordPayment(19, payload, { id: 7 });
  assert.equal(first.replayed, false);
  assert.equal(retry.replayed, true);
  assert.equal(receipt.amountPaid, 150);
  assert.equal(payments.length, 1);
  await assert.rejects(service.recordPayment(19, { ...payload, amount: 101, idempotencyKey: "pay-22345678-1234-4234-8234" }, { id: 7 }), (error) => error.code === "SUPPLIER_PAYMENT_EXCEEDS_BALANCE");
  assert.equal(receipt.amountPaid, 150);
  assert.equal(payments.length, 1);
});
