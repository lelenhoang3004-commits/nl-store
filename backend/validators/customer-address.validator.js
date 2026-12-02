import { createValidationError, createValidationResult, isEmpty, mergeValidationResults, validateRequired } from "./base.validator.js";
import { validateEmail } from "./email.validator.js";
import { validateId } from "./id.validator.js";
import { validatePhone } from "./phone.validator.js";

const ADDRESS_LABELS = new Set(["home", "office", "other"]);
const ADDRESS_FIELDS = [
  "recipientName", "phone", "email", "detailAddress", "provinceCode",
  "provinceName", "wardCode", "wardName"
];

export function validateCustomerAddressRequest({ body }) {
  const errors = [];
  ADDRESS_FIELDS.forEach((field) => {
    const error = validateRequired(body[field], field, "body");
    if (error) errors.push(error);
    if (!isEmpty(body[field]) && String(body[field]).trim().length > maxLength(field)) {
      errors.push(createValidationError(field, `${field} is too long.`, "body", "CUSTOMER_ADDRESS_FIELD_TOO_LONG"));
    }
  });
  const label = String(body.label || "home").toLowerCase();
  if (!ADDRESS_LABELS.has(label)) {
    errors.push(createValidationError("label", "label must be home, office, or other.", "body", "CUSTOMER_ADDRESS_LABEL_INVALID"));
  }
  if (body.isDefault !== undefined && typeof body.isDefault !== "boolean") {
    errors.push(createValidationError("isDefault", "isDefault must be a boolean.", "body", "CUSTOMER_ADDRESS_DEFAULT_INVALID"));
  }
  return mergeValidationResults([
    validateEmail(body.email, { required: true }),
    validatePhone(body.phone, { required: true, country: "VN" }),
    createValidationResult(errors)
  ]);
}

export function validateCustomerAddressIdRequest({ params }) {
  return validateId(params.addressId, { required: true, field: "addressId", location: "params" });
}

function maxLength(field) {
  return field === "recipientName" ? 150
    : field === "email" ? 150
      : field === "detailAddress" ? 500
        : field.endsWith("Name") ? 150 : 32;
}
