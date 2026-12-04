import { createValidationError, createValidationResult } from "./base.validator.js";
const TYPES = ["hero", "ad", "category_banner", "notice", "product_section", "about", "policy_delivery", "policy_return", "policy_privacy", "contact", "footer", "mix_match_collection"];
const STATUSES = ["draft", "published", "archived"];
export function validateCmsBody({ body }) {
  const errors = [];
  if (!/^[a-z0-9][a-z0-9_-]{1,119}$/.test(String(body.contentKey || "").trim().toLowerCase())) errors.push(createValidationError("contentKey", "Content key is invalid."));
  if (!TYPES.includes(body.type)) errors.push(createValidationError("type", "Content type is invalid."));
  if (!String(body.title || "").trim() || String(body.title).length > 220) errors.push(createValidationError("title", "Title is required and must be 220 characters or less."));
  if (body.status != null && !STATUSES.includes(body.status)) errors.push(createValidationError("status", "Content status is invalid."));
  for (const [key, max] of [["subtitle", 500], ["body", 8000], ["imageUrl", 1000], ["linkUrl", 1000]]) if (body[key] != null && String(body[key]).length > max) errors.push(createValidationError(key, `${key} is too long.`));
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
