import { createValidationError, createValidationResult } from "./base.validator.js";

export function validateReturnOrderId({ params = {} }) { return idResult(params.orderId, "orderId"); }
export function validateReturnRequestId({ params = {} }) { return idResult(params.requestId, "requestId"); }
export function validateReturnTaskId({ params = {} }) { return idResult(params.taskId, "taskId"); }
export function validateReturnRefundId({ params = {} }) { return idResult(params.refundId, "refundId"); }

export function validateReturnList({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 120) errors.push(error("search", "Search is too long.", "query"));
  if (query.status && !["all", "requested", "approved", "rejected", "pickup_assigned", "pickup_accepted", "pickup_in_progress", "pickup_failed", "awaiting_warehouse", "inspected", "refund_prepared", "exchange_delivery_assigned", "exchange_delivery_in_progress", "exchange_delivery_failed", "resolved", "cancelled"].includes(String(query.status))) errors.push(error("status", "Return status is invalid.", "query"));
  if (query.requestType && !["all", "refund", "exchange"].includes(String(query.requestType))) errors.push(error("requestType", "Return type is invalid.", "query"));
  for (const key of ["page", "limit"]) if (query[key] !== undefined && (!/^\d+$/.test(String(query[key])) || Number(query[key]) < 1)) errors.push(error(key, `${key} must be a positive integer.`, "query"));
  return createValidationResult(errors);
}

export function validateReturnDecision({ body = {} }) {
  const errors = [];
  if (!["approve", "reject"].includes(String(body.decision || ""))) errors.push(error("decision", "Choose approve or reject."));
  if (body.note !== undefined && String(body.note).length > 1000) errors.push(error("note", "Note is too long."));
  return createValidationResult(errors);
}

export function validateReturnAssignment({ body = {} }) {
  const errors = [];
  if (!positive(body.shipperId)) errors.push(error("shipperId", "An active shipper is required."));
  return createValidationResult(errors);
}

export function validateReturnInspection({ body = {} }) {
  const errors = [];
  const items = parseArray(body.items);
  if (!items || !items.length || items.length > 10) errors.push(error("items", "Inspection items are invalid."));
  if (body.note !== undefined && String(body.note).length > 1000) errors.push(error("note", "Note is too long."));
  return createValidationResult(errors);
}

export function validateExchangePaymentConfirmation({ body = {} }) {
  const errors = [];
  const reference = String(body.reference || "").trim();
  if (reference.length < 4 || reference.length > 120) errors.push(error("reference", "A payment reference between 4 and 120 characters is required."));
  return createValidationResult(errors);
}

export function validateRefundPrepare({ body = {} }) {
  const errors = [];
  if (!Number.isFinite(Number(body.amount)) || Number(body.amount) <= 0) errors.push(error("amount", "Refund amount must be greater than zero."));
  if (String(body.method || "") !== "bank_transfer") errors.push(error("method", "Refunds must be recorded as external bank transfers."));
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(String(body.idempotencyKey || ""))) errors.push(error("idempotencyKey", "Refund request key is invalid."));
  if (body.note !== undefined && String(body.note).length > 500) errors.push(error("note", "Note is too long."));
  return createValidationResult(errors);
}

export function validateRefundCompletion({ body = {} }) {
  const errors = [];
  if (String(body.transactionReference || "").trim().length < 4 || String(body.transactionReference || "").length > 120) errors.push(error("transactionReference", "External transaction reference is required."));
  if (body.note !== undefined && String(body.note).length > 500) errors.push(error("note", "Note is too long."));
  return createValidationResult(errors);
}

export function validateExchangeCatalog({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 80) errors.push(error("search", "Search is too long.", "query"));
  return createValidationResult(errors);
}

export function validateShipperReturnStatus({ body = {} }) {
  const errors = [];
  if (!["accepted", "picked_up", "delivered", "failed", "returning", "returned_to_store"].includes(String(body.status || ""))) errors.push(error("status", "Return task status is invalid."));
  if (body.reason !== undefined && String(body.reason).length > 500) errors.push(error("reason", "Reason is too long."));
  if (body.status === "failed" && String(body.reason || "").trim().length < 5) errors.push(error("reason", "A clear failure reason is required."));
  return createValidationResult(errors);
}

function idResult(value, field) { return createValidationResult(positive(value) ? [] : [error(field, `${field} must be a positive integer.`, "params")]); }
function positive(value) { return /^\d+$/.test(String(value || "")) && Number.isSafeInteger(Number(value)) && Number(value) > 0; }
function parseArray(value) { if (Array.isArray(value)) return value; try { return JSON.parse(String(value || "")); } catch { return null; } }
function error(field, message, location = "body") { return createValidationError(field, message, location, "INVALID_RETURN_REQUEST"); }
