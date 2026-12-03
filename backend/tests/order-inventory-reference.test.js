import assert from "node:assert/strict";
import test from "node:test";
import { resolveLegacyVariantReferences } from "../utils/order-inventory-reference.util.js";

test("order inventory references keep numeric variant IDs and resolve legacy size/color keys", async () => {
  const rows = [{ productId: 4, variantId: "12", size: "M", color: "Navy" }, { productId: 4, variantId: "4-M-Navy", size: "M", color: "Navy" }];
  const queries = [];

  await resolveLegacyVariantReferences(rows, async (sql, params) => {
    queries.push([sql, params]);
    return [[{ id: 12 }]];
  });

  assert.deepEqual(rows.map((item) => item.variantId), [12, 12]);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0][1], [4, "M", "Navy"]);
});

test("order inventory restoration rejects a missing or ambiguous legacy SKU instead of using base stock", async () => {
  const item = { productId: 4, variantId: "4-M-Navy", size: "M", color: "Navy" };

  await assert.rejects(
    resolveLegacyVariantReferences([item], async () => [[{ id: 12 }, { id: 13 }]]),
    (error) => error.code === "ORDER_VARIANT_REFERENCE_UNRESOLVED"
  );
  assert.equal(item.variantId, "4-M-Navy");
});
