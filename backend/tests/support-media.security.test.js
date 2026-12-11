import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSupportMedia } from "../services/support.service.js";

const ownMedia = { type: "image", objectKey: "private/support/17/11111111-1111-4111-8111-111111111111.webp", url: "https://untrusted.example/ignored.webp", sizeBytes: 100 };

test("support attachments accept only the authenticated customer's private upload prefix", () => {
  const [normalized] = normalizeSupportMedia([ownMedia], 17);
  assert.equal(normalized.url, `private-media://${ownMedia.objectKey}`);
  assert.equal(normalized.objectKey, ownMedia.objectKey);
  assert.throws(() => normalizeSupportMedia([ownMedia], 18), (error) => error.code === "SUPPORT_INVALID_REQUEST");
  assert.throws(() => normalizeSupportMedia([ownMedia], null), (error) => error.code === "SUPPORT_INVALID_REQUEST");
});

test("support attachments cannot attach legacy public URLs or a different media namespace", () => {
  assert.throws(() => normalizeSupportMedia([{ ...ownMedia, objectKey: "products/support/17/photo.webp" }], 17), (error) => error.code === "SUPPORT_INVALID_REQUEST");
  assert.throws(() => normalizeSupportMedia([{ ...ownMedia, objectKey: "private/returns/17/11111111-1111-4111-8111-111111111111.webp" }], 17), (error) => error.code === "SUPPORT_INVALID_REQUEST");
});
