import assert from "node:assert/strict";
import test from "node:test";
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
