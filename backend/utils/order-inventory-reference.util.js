import { AppError } from "./app-error.util.js";

export async function resolveLegacyVariantReferences(items, execute) {
  for (const item of items) {
    const rawVariantId = item.variantId ?? item.variant_id;
    if (rawVariantId === null || rawVariantId === undefined || rawVariantId === "") continue;

    const rawText = String(rawVariantId).trim();
    if (/^\d+$/.test(rawText) && Number.isSafeInteger(Number(rawText)) && Number(rawText) > 0) {
      item.variantId = Number(rawText);
      continue;
    }

    const productId = Number(item.productId || item.product_id);
    const size = String(item.size || "").trim();
    const color = String(item.color || "").trim();
    if (!Number.isSafeInteger(productId) || productId <= 0 || !size || !color) {
      throw new AppError("Order variant reference cannot be matched safely to its SKU.", 409, "ORDER_VARIANT_REFERENCE_UNRESOLVED");
    }

    const [rows] = await execute(
      `SELECT id FROM product_variants
       WHERE product_id = ? AND deleted_at IS NULL
         AND LOWER(size) = LOWER(?) AND LOWER(color) = LOWER(?)
       ORDER BY id ASC LIMIT 2`,
      [productId, size, color]
    );
    if (rows.length !== 1) {
      throw new AppError("Order variant reference is missing or ambiguous; inventory restoration was stopped safely.", 409, "ORDER_VARIANT_REFERENCE_UNRESOLVED");
    }
    item.variantId = Number(rows[0].id);
  }
  return items;
}
