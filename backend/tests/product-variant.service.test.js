import test from 'node:test';
import assert from 'node:assert/strict';
import { ProductVariantService } from '../services/product-variant.service.js';
import { AppError } from '../utils/app-error.util.js';

test('createVariant converts duplicate database errors into a conflict response', async () => {
  const repository = {
    create: async () => {
      const error = new Error('Duplicate entry');
      error.code = 'ER_DUP_ENTRY';
      throw error;
    },
    findBySku: async () => null,
    findByProductColorSize: async () => null,
    syncProductInventory: async () => {},
    findById: async () => null,
    findByProductId: async () => []
  };

  const productRepository = {
    findById: async () => ({ id: 7 })
  };

  const service = new ProductVariantService(repository, productRepository);

  await assert.rejects(
    () => service.createVariant(7, { sku: 'TEST-SKU', size: 'S', color: 'Blue', stock: 1, status: 'active' }),
    (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 409);
      assert.equal(error.code, 'VARIANT_DUPLICATE_EXISTS');
      return true;
    }
  );
});

test('deleteVariant keeps a zero-stock SKU while an order can still ship or return it', async () => {
  const calls = [];
  const repository = {
    findById: async () => ({ id: 9, productId: 7, stock: 0 }),
    countOpenOrderReferencesByVariantIds: async (ids) => { calls.push(['open-orders', ids]); return 1; },
    softDelete: async () => { calls.push(['delete']); return true; },
    syncProductInventory: async () => { calls.push(['sync']); }
  };
  const productRepository = { findById: async () => ({ id: 7 }) };
  const service = new ProductVariantService(repository, productRepository);

  await assert.rejects(
    () => service.deleteVariant(7, 9),
    (error) => error.code === 'VARIANT_HAS_OPEN_ORDERS'
  );
  assert.deepEqual(calls, [['open-orders', [9]]]);
});
