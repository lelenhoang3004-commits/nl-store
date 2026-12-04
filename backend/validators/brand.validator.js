import { createValidationError, createValidationResult, isEmpty } from "./base.validator.js";

export function validateBrandList({ query }) {
  const errors = [];
  if (query.search && String(query.search).length > 120) errors.push(createValidationError("search", "Search must be 120 characters or less.", "query"));
  for (const field of ["page", "limit"]) if (!isEmpty(query[field]) && (!/^\d+$/.test(String(query[field])) || Number(query[field]) < 1 || Number(query[field]) > (field === "limit" ? 100 : 1000000))) errors.push(createValidationError(field, `${field} is invalid.`, "query"));
  if (!isEmpty(query.status) && !["all", "active", "inactive"].includes(String(query.status))) errors.push(createValidationError("status", "status is invalid.", "query"));
  return createValidationResult(errors);
}
export function validateBrandId({ params }) { return createValidationResult(validId(params.id) ? [] : [createValidationError("id", "Brand ID is invalid.", "params")]); }
export function validateBrandSlug({ params }) { return createValidationResult(/^[a-z0-9][a-z0-9-]{0,219}$/.test(String(params.slug || "")) ? [] : [createValidationError("slug", "Brand slug is invalid.", "params")]); }
export function validateBrandBody({ body }) {
  const errors = [];
  if (!String(body.name || "").trim() || String(body.name).trim().length > 180) errors.push(createValidationError("name", "Brand name is required and must be at most 180 characters."));
  for (const [field, max] of [["slug", 220], ["logoUrl", 1000], ["description", 4000], ["origin", 120], ["website", 500]]) if (body[field] != null && String(body[field]).length > max) errors.push(createValidationError(field, `${field} is too long.`));
  if (body.status != null && !["active", "inactive"].includes(String(body.status))) errors.push(createValidationError("status", "status is invalid."));
  if (body.sortOrder != null && (!Number.isInteger(Number(body.sortOrder)) || Number(body.sortOrder) < 0 || Number(body.sortOrder) > 100000)) errors.push(createValidationError("sortOrder", "sortOrder is invalid."));
  return createValidationResult(errors);
}
export function validateBrandStatus({ body }) { return createValidationResult(["active", "inactive"].includes(String(body.status)) ? [] : [createValidationError("status", "status must be active or inactive.")]); }
function validId(value) { return /^[1-9]\d*$/.test(String(value || "")); }
