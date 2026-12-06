import assert from "node:assert/strict";
import test from "node:test";
import { CmsService } from "../services/cms.service.js";
import { databaseClient } from "../utils/database.util.js";
import { validateCmsBody } from "../validators/cms.validator.js";

const validTryOn = {
  contentKey: "tryon-p12-v34-male",
  type: "mix_match_tryon",
  title: "Áo thử đồ",
  imageUrl: "https://cdn.example.com/try-on/shirt.png",
  content: { productId: 12, variantId: 34, gender: "male", zone: "top", x: 20, y: 15, width: 60, height: 30, rotation: 0, zIndex: 20 }
};

test("CMS accepts bounded try-on geometry and a variant-scoped transparent asset record", () => {
  assert.equal(validateCmsBody({ body: validTryOn }).isValid, true);
});

test("CMS rejects try-on coordinates outside the mannequin and non-raster assets", () => {
  const offMannequin = validateCmsBody({ body: { ...validTryOn, content: { ...validTryOn.content, x: 45, width: 60 } } });
  assert.equal(offMannequin.isValid, false);
  assert.ok(offMannequin.errors.some((error) => error.field === "content"));
  const opaqueFormat = validateCmsBody({ body: { ...validTryOn, imageUrl: "https://cdn.example.com/marketing-photo.jpg" } });
  assert.equal(opaqueFormat.isValid, false);
  assert.ok(opaqueFormat.errors.some((error) => error.field === "imageUrl"));
});

test("CMS rejects try-on records without a real variant reference or known body zone", () => {
  const invalid = validateCmsBody({ body: { ...validTryOn, content: { ...validTryOn.content, productId: 0, variantId: "bad", zone: "whole-page" } } });
  assert.equal(invalid.isValid, false);
  assert.ok(invalid.errors.filter((error) => error.field === "content").length >= 2);
});

test("product-scoped try-on endpoints list only assets linked to the requested product", async () => {
  const original = databaseClient.getPool;
  let captured;
  databaseClient.getPool = () => ({ execute: async (sql, params) => { captured = { sql, params }; return [[{ id: 91, content_key: "tryon-p12-v34-male", content_type: "mix_match_tryon", title: "Shirt fitting", image_url: "https://cdn.example.com/try-on/shirt.png", content_json: JSON.stringify(validTryOn.content), status: "published" }]]; } });
  try {
    const items = await new CmsService().listProductTryOnAssets("12");
    assert.match(captured.sql, /content_type = 'mix_match_tryon'/);
    assert.match(captured.sql, /JSON_EXTRACT\(content_json, '\$\.productId'\)/);
    assert.deepEqual(captured.params, [12]);
    assert.equal(items.length, 1);
    assert.equal(items[0].content.productId, 12);
  } finally { databaseClient.getPool = original; }
});

test("try-on coverage reports only active products and published fitting assets", async () => {
  const original = databaseClient.getPool;
  let sqlCaptured = "";
  databaseClient.getPool = () => ({ execute: async (sql) => {
    sqlCaptured = sql;
    return [[{ totalProducts: "12", configuredProducts: "5", unconfiguredProducts: "7", publishedAssets: "9" }]];
  } });
  try {
    assert.deepEqual(await new CmsService().getProductTryOnStats(), { totalProducts: 12, configuredProducts: 5, unconfiguredProducts: 7, publishedAssets: 9 });
    assert.match(sqlCaptured, /p\.status = 'active'/);
    assert.match(sqlCaptured, /c\.status = 'published'/);
  } finally { databaseClient.getPool = original; }
});

test("product-scoped try-on writes cannot target another product's asset", async () => {
  const service = new CmsService();
  await assert.rejects(service.saveProductTryOnAsset(12, { ...validTryOn, content: { ...validTryOn.content, productId: 13 } }, { id: 1 }), (error) => error.statusCode === 422);

  const original = databaseClient.withTransaction;
  let deleted = false;
  databaseClient.withTransaction = (callback) => callback({ execute: async (sql) => {
    if (sql.startsWith("SELECT content_key")) return [[{ contentKey: "tryon-p13-v34-male", type: "mix_match_tryon", content: JSON.stringify({ productId: 13 }) }]];
    deleted = true;
    return [{ affectedRows: 1 }];
  } });
  try {
    await assert.rejects(service.removeProductTryOnAsset(12, 91, { id: 1 }), (error) => error.statusCode === 404);
    assert.equal(deleted, false, "a mismatched product ID never reaches DELETE");
  } finally { databaseClient.withTransaction = original; }
});
