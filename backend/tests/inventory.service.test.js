import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { InventoryService } from "../services/inventory.service.js";
import { AppError } from "../utils/app-error.util.js";

function createHarness({ stock = 10, variantStock = 5, variantCount = 0, failInsert = false } = {}) {
  const state = {
    product: { id: 1, name: "Jacket", sku: "JKT", stock, sold: 0, variant_count: variantCount },
    variant: { id: 7, product_id: 1, sku: "JKT-BLK-M", size: "M", color: "Black", stock: variantStock, sold: 0 },
    movements: [], references: new Map()
  };
  let nextId = 1;
  const repository = {
    async findExistingReference(key) { return state.references.get(key) || null; },
    async findExistingReferenceOutsideTransaction(key) { return state.references.get(key) || null; },
    async lockProduct() { return { ...state.product }; },
    async lockVariant(productId, variantId) { return Number(productId) === 1 && Number(variantId) === 7 ? { ...state.variant } : null; },
    async updateStock({ variantId, stock: next }) {
      if (variantId) {
        state.variant.stock = next;
        state.product.stock = state.variant.stock;
      } else state.product.stock = next;
      return true;
    },
    async insertMovement(movement) {
      if (failInsert) throw new Error("ledger write failed");
      const stored = { id: nextId++, ...movement };
      state.movements.push(stored);
      if (movement.referenceKey) state.references.set(movement.referenceKey, stored);
      return stored.id;
    }
  };
  let queue = Promise.resolve();
  const transactionRunner = async (callback) => {
    const previous = queue;
    let release;
    queue = new Promise((resolve) => { release = resolve; });
    await previous;
    const snapshot = structuredClone(state);
    try { return await callback({}); }
    catch (error) { Object.assign(state, snapshot); throw error; }
    finally { release(); }
  };
  return { service: new InventoryService(repository, {}, transactionRunner), state };
}

function request(type, quantity, requestKey = crypto.randomUUID(), extra = {}) {
  return { productId: 1, type, quantity, reason: "Kiểm thử phiếu kho", requestKey, ...extra };
}

test("inbound, outbound, and stocktake record exact before and after quantities", async () => {
  const { service, state } = createHarness({ stock: 10 });
  await service.adjust(request("inbound", 3), { id: 4 });
  await service.adjust(request("outbound", 4), { id: 4 });
  await service.adjust(request("stocktake", 6), { id: 4 });

  assert.equal(state.product.stock, 6);
  assert.deepEqual(state.movements.map(({ type, stockBefore, stockAfter, delta }) => ({ type, stockBefore, stockAfter, delta })), [
    { type: "inbound", stockBefore: 10, stockAfter: 13, delta: 3 },
    { type: "outbound", stockBefore: 13, stockAfter: 9, delta: -4 },
    { type: "stocktake", stockBefore: 9, stockAfter: 6, delta: -3 }
  ]);
});

test("variant adjustments update the shared aggregate and product-only adjustment is rejected", async () => {
  const { service, state } = createHarness({ stock: 5, variantStock: 5, variantCount: 1 });
  await service.adjust(request("inbound", 2, crypto.randomUUID(), { variantId: 7 }), { id: 4 });
  assert.equal(state.variant.stock, 7);
  assert.equal(state.product.stock, 7);
  await assert.rejects(service.adjust(request("outbound", 1), { id: 4 }), (error) => error.code === "INVENTORY_VARIANT_REQUIRED");
  assert.equal(state.product.stock, 7);
});

test("repeated request keys are idempotent and concurrent outbound cannot make stock negative", async () => {
  const { service, state } = createHarness({ stock: 5, variantStock: 5, variantCount: 1 });
  const key = crypto.randomUUID();
  await service.adjust(request("outbound", 2, key, { variantId: 7 }), { id: 4 });
  const replay = await service.adjust(request("outbound", 2, key, { variantId: 7 }), { id: 4 });
  assert.equal(replay.replayed, true);
  assert.equal(state.variant.stock, 3);

  const results = await Promise.allSettled([
    service.adjust(request("outbound", 2, crypto.randomUUID(), { variantId: 7 }), { id: 4 }),
    service.adjust(request("outbound", 2, crypto.randomUUID(), { variantId: 7 }), { id: 4 })
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected" && result.reason instanceof AppError).length, 1);
  assert.equal(state.variant.stock, 1);
  assert.ok(state.variant.stock >= 0);
});

test("ledger failure rolls back a stock update", async () => {
  const { service, state } = createHarness({ stock: 10, variantStock: 5, variantCount: 1, failInsert: true });
  await assert.rejects(service.adjust(request("inbound", 4, crypto.randomUUID(), { variantId: 7 }), { id: 4 }), /ledger write failed/);
  assert.equal(state.variant.stock, 5);
  assert.equal(state.product.stock, 10);
  assert.equal(state.movements.length, 0);
});
