import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const mappingSource = await readFile(path.join(projectRoot, "frontend/assets/js/catalog-image-derivatives.js"), "utf8");
const window = {};
vm.runInNewContext(mappingSource, { window, Object });

test("generated public catalog derivative map contains only local WebP asset paths", () => {
  const entries = Object.entries(window.FASHION_IMAGE_DERIVATIVES || {});
  assert.ok(entries.length > 0);
  for (const [source, derivatives] of entries) {
    assert.equal(new URL(source).protocol, "https:");
    assert.ok(derivatives.thumb.startsWith("/assets/images/catalog/"));
    assert.ok(derivatives.medium.startsWith("/assets/images/catalog/"));
    assert.ok(derivatives.thumb.endsWith("-thumb.webp"));
    assert.ok(derivatives.medium.endsWith("-medium.webp"));
  }
});

test("every catalog thumbnail and medium derivative exists and is WebP", async () => {
  const entries = Object.values(window.FASHION_IMAGE_DERIVATIVES || {});
  for (const derivative of entries.flatMap((entry) => [entry.thumb, entry.medium])) {
    const filePath = path.join(projectRoot, "frontend", derivative.replace(/^\//, ""));
    const [image, metadata] = await Promise.all([readFile(filePath), stat(filePath)]);
    assert.ok(metadata.size > 0);
    assert.equal(image.toString("ascii", 0, 4), "RIFF");
    assert.equal(image.toString("ascii", 8, 12), "WEBP");
  }
});
