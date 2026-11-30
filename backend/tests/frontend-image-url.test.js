import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../../frontend/assets/js/app-config.js", import.meta.url), "utf8");

function loadImageConfig() {
  const window = {
    FASHION_API_BASE_URL: "https://nl-store.onrender.com/api/v1",
    FASHION_API_ORIGIN: "https://nl-store.onrender.com",
    FASHION_IMAGE_PLACEHOLDER: "data:image/svg+xml,placeholder",
    addEventListener() {}
  };
  vm.runInNewContext(source, { window, URL });
  return window;
}

test("relative upload image URLs resolve to the configured API origin", () => {
  const config = loadImageConfig();
  assert.equal(
    config.normalizeImageUrl("/uploads/images/product.png"),
    "https://nl-store.onrender.com/uploads/images/product.png"
  );
  assert.equal(
    config.normalizeImageUrl("uploads/images/product.png"),
    "https://nl-store.onrender.com/uploads/images/product.png"
  );
});

test("image fallback remains in use for missing image values", () => {
  const config = loadImageConfig();
  assert.equal(config.normalizeImageUrl(""), config.FASHION_IMAGE_PLACEHOLDER);
});
