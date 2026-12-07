import { createValidationError, createValidationResult } from "./base.validator.js";

export function validateShippingListRequest({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 150) errors.push(error("search", "Search is too long.", "query"));
  if (query.status && !["all", "unassigned", "assigned", "accepted", "picked_up", "in_transit", "delivered", "failed", "returning", "returned"].includes(String(query.status))) errors.push(error("status", "Shipment status is invalid.", "query"));
  return createValidationResult(errors);
}

export function validateReturnTaskListRequest({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 150) errors.push(error("search", "Search is too long.", "query"));
  if (query.status && !["all", "unassigned", "assigned", "accepted", "picked_up", "delivered", "failed", "returning", "returned_to_store", "returned"].includes(String(query.status))) errors.push(error("status", "Return task status is invalid.", "query"));
  return createValidationResult(errors);
}

export function validateShipperListRequest({ query = {} }) {
  const errors = [];
  if (query.search !== undefined && String(query.search).length > 150) errors.push(error("search", "Search is too long.", "query"));
  if (query.status && !["all", "active", "inactive"].includes(String(query.status))) errors.push(error("status", "Shipper status is invalid.", "query"));
  for (const field of ["wardCode", "provinceCode"]) {
    if (query[field] !== undefined && query[field] !== "" && !/^\d{1,16}$/.test(String(query[field]))) errors.push(error(field, "Administrative region code is invalid.", "query"));
  }
  return createValidationResult(errors);
}

export function validateCreateShipperRequest({ body = {} }) { return validateShipperPayload(body, true); }
export function validateUpdateShipperRequest({ params, body = {} }) {
  const errors = [];
  if (!positiveId(params.id)) errors.push(error("id", "Shipper id is invalid.", "params"));
  errors.push(...(validateShipperPayload(body, false).errors || []));
  return createValidationResult(errors);
}
export function validateAssignShipmentRequest({ params, body = {} }) {
  const errors = [];
  if (!positiveId(params.orderId)) errors.push(error("orderId", "Order id is invalid.", "params"));
  if (!positiveId(body.shipperId)) errors.push(error("shipperId", "Shipper id is invalid."));
  if (body.note && String(body.note).length > 500) errors.push(error("note", "Note is too long."));
  return createValidationResult(errors);
}
export function validateShipmentIdRequest({ params }) { return createValidationResult(positiveId(params.id) ? [] : [error("id", "Shipment id is invalid.", "params")]); }

function validateShipperPayload(body, creating) {
  const errors = [];
  if (!/^\S+@\S+\.\S+$/.test(String(body.email || "").trim())) errors.push(error("email", "A valid email is required."));
  if (!String(body.fullName || body.full_name || "").trim()) errors.push(error("fullName", "Full name is required."));
  if (creating && String(body.password || "").length < 8 || body.password && String(body.password).length < 8) errors.push(error("password", "Password must contain at least 8 characters."));
  if (body.serviceArea !== undefined && String(body.serviceArea).trim().length > 255) errors.push(error("serviceArea", "Service area is too long."));
  const serviceAreas = body.serviceAreas ?? body.service_areas;
  if (serviceAreas !== undefined) {
    if (!Array.isArray(serviceAreas) || serviceAreas.length > 6000) errors.push(error("serviceAreas", "Service areas must be a list of up to 6000 regions."));
    else serviceAreas.forEach((area, index) => {
      if (!area || typeof area !== "object" || Array.isArray(area)) { errors.push(error(`serviceAreas[${index}]`, "Service area is invalid.")); return; }
      const level = String(area.regionLevel || area.region_level || "");
      const regionCode = String(area.regionCode || area.region_code || "");
      const provinceCode = String(area.provinceCode || area.province_code || "");
      const regionName = String(area.regionName || area.region_name || "").trim();
      const provinceName = String(area.provinceName || area.province_name || "").trim();
      if (!["province", "ward"].includes(level) || !/^\d{1,16}$/.test(regionCode) || !/^\d{1,16}$/.test(provinceCode) || !regionName || regionName.length > 150 || !provinceName || provinceName.length > 150) errors.push(error(`serviceAreas[${index}]`, "Service area fields are invalid."));
      else if (level === "province" && regionCode !== provinceCode) errors.push(error(`serviceAreas[${index}].regionCode`, "Province code must match region code."));
    });
  }
  if (!creating && body.status && !["active", "inactive"].includes(String(body.status))) errors.push(error("status", "Status is invalid."));
  return createValidationResult(errors);
}
function positiveId(value) { const number = Number(value); return Number.isSafeInteger(number) && number > 0; }
function error(field, message, location = "body") { return createValidationError(field, message, location, "INVALID_SHIPPING_REQUEST"); }
