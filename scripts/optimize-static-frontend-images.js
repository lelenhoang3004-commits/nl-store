import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { stat, writeFile } from "node:fs/promises";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(projectRoot, "backend", "package.json"));
const sharp = require("sharp");
const images = [
  { file: "frontend/assets/images/nl-store-logo.png", width: 256, quality: 90 },
  { file: "frontend/customer/assets/images/chatbotai.png", width: 256, quality: 88 },
  { file: "frontend/customer/assets/images/hero/hero-slide-1.png", width: 1200, quality: 84 },
  { file: "frontend/customer/assets/images/hero/hero-slide-2.png", width: 1200, quality: 84 },
  { file: "frontend/customer/assets/images/hero/hero-slide-3.png", width: 1200, quality: 84 }
];
let originalBytes = 0;
let optimizedBytes = 0;

for (const image of images) {
  const sourcePath = path.join(projectRoot, image.file);
  const destinationPath = sourcePath.replace(/\.png$/i, ".webp");
  const source = await stat(sourcePath);
  const output = await sharp(sourcePath, { failOn: "none" })
    .rotate()
    .resize({ width: image.width, withoutEnlargement: true })
    .webp({ quality: image.quality })
    .toBuffer();
  await writeFile(destinationPath, output);
  originalBytes += source.size;
  optimizedBytes += output.length;
}

console.log(JSON.stringify({ images: images.length, originalBytes, optimizedBytes, reductionPercent: Number((100 * (1 - optimizedBytes / originalBytes)).toFixed(1)) }));
