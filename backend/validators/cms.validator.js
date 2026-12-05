import { createValidationError, createValidationResult } from "./base.validator.js";
const TYPES = ["hero", "ad", "category_banner", "notice", "product_section", "about", "policy_delivery", "policy_return", "policy_privacy", "contact", "footer", "mix_match_collection", "mix_match_tryon"];
const STATUSES = ["draft", "published", "archived"];
export function validateCmsBody({ body }) {
  const errors = [];
  if (!/^[a-z0-9][a-z0-9_-]{1,119}$/.test(String(body.contentKey || "").trim().toLowerCase())) errors.push(createValidationError("contentKey", "Content key is invalid."));
  if (!TYPES.includes(body.type)) errors.push(createValidationError("type", "Content type is invalid."));
  if (!String(body.title || "").trim() || String(body.title).length > 220) errors.push(createValidationError("title", "Title is required and must be 220 characters or less."));
  if (body.status != null && !STATUSES.includes(body.status)) errors.push(createValidationError("status", "Content status is invalid."));
  for (const [key, max] of [["subtitle", 500], ["body", 8000], ["imageUrl", 1000], ["linkUrl", 1000]]) if (body[key] != null && String(body[key]).length > max) errors.push(createValidationError(key, `${key} is too long.`));
  if (body.type === "mix_match_tryon") {
    let content = body.content;
    if (typeof content === "string") { try { content = JSON.parse(content); } catch { content = null; } }
    const productId = Number(content?.productId);
    const variantId = content?.variantId == null || content.variantId === "" ? null : Number(content.variantId);
    const zones = ["head", "neck", "top", "outer", "bottom", "dress", "wrist-left", "wrist-right", "shoes", "bag", "accessory"];
    if (!Number.isSafeInteger(productId) || productId < 1 || (variantId !== null && (!Number.isSafeInteger(variantId) || variantId < 1))) errors.push(createValidationError("content", "Try-on image must reference a product and its variant."));
    if (!["male", "female", "both"].includes(content?.gender) || !zones.includes(content?.zone)) errors.push(createValidationError("content", "Try-on gender and body zone are invalid."));
    const numbers = ["x", "y", "width", "height", "rotation", "zIndex"].map((key) => Number(content?.[key]));
    const [x, y, width, height, rotation, zIndex] = numbers;
    if (numbers.some((value) => !Number.isFinite(value)) || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 100 || y + height > 100 || rotation < -180 || rotation > 180 || zIndex < -10 || zIndex > 100) errors.push(createValidationError("content", "Try-on placement is outside the allowed bounds."));
    try { const image = new URL(String(body.imageUrl || "")); if (image.protocol !== "https:" || !/\.(?:png|webp)$/i.test(image.pathname)) throw new Error(); }
    catch { errors.push(createValidationError("imageUrl", "Try-on images must be HTTPS PNG or WebP assets.")); }
  }
  return createValidationResult(errors);
}
export function validateCmsId({ params }) { return createValidationResult(/^[1-9]\d*$/.test(String(params.id || "")) ? [] : [createValidationError("id", "id is invalid.", "params")]); }
export function validateMixMatchEventRequest({ body }) {
  const errors = [];
  if (body?.action !== "view") errors.push(createValidationError("action", "Only public view events can be recorded here."));
  if (!/^[a-z0-9][a-z0-9_-]{1,119}$/.test(String(body?.contentKey || "").trim().toLowerCase())) errors.push(createValidationError("contentKey", "Content key is invalid."));
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(String(body?.lookKey || "").trim().toLowerCase())) errors.push(createValidationError("lookKey", "Look key is invalid."));
  return createValidationResult(errors);
}
