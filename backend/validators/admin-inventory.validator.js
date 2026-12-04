import { createValidationError, createValidationResult } from "./base.validator.js";

const TYPES = new Set(["inbound", "outbound", "stocktake"]);

export function validateInventoryListRequest({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 150) errors.push(error("search", "Search is too long.", "query"));
  if (query.status && !["all", "low", "out", "available"].includes(String(query.status))) errors.push(error("status", "Inventory status is invalid.", "query"));
  return createValidationResult(errors);
}

export function validateInventoryMovementListRequest({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 150) errors.push(error("search", "Search is too long.", "query"));
  if (query.type && !["all", "inbound", "outbound", "stocktake", "sale", "cancellation", "return", "exchange", "opening"].includes(String(query.type))) errors.push(error("type", "Movement type is invalid.", "query"));
  for (const field of ["dateFrom", "dateTo"]) if (query[field] && !/^\d{4}-\d{2}-\d{2}$/.test(String(query[field]))) errors.push(error(field, `${field} must use YYYY-MM-DD.`, "query"));
  return createValidationResult(errors);
}

export function validateInventoryAdjustmentRequest({ body = {} }) {
  const errors = [];
  if (!TYPES.has(String(body.type || ""))) errors.push(error("type", "Movement type is invalid."));
  if (!Number.isSafeInteger(Number(body.productId)) || Number(body.productId) < 1) errors.push(error("productId", "Product is required."));
  if (body.variantId !== undefined && body.variantId !== null && body.variantId !== "" && (!Number.isSafeInteger(Number(body.variantId)) || Number(body.variantId) < 1)) errors.push(error("variantId", "Variant is invalid."));
  if (!Number.isInteger(Number(body.quantity)) || Number(body.quantity) < 0 || String(body.type) !== "stocktake" && Number(body.quantity) <= 0) errors.push(error("quantity", "Quantity is invalid."));
  if (String(body.reason || "").trim().length < 3 || String(body.reason || "").length > 500) errors.push(error("reason", "Reason is required (3–500 characters)."));
  if (String(body.requestKey || "").trim().length < 8 || String(body.requestKey || "").length > 128) errors.push(error("requestKey", "Request key is invalid."));
  return createValidationResult(errors);
}

function error(field, message, location = "body") { return createValidationError(field, message, location, "INVALID_INVENTORY_REQUEST"); }
