import { createValidationError, createValidationResult } from "./base.validator.js";
import { validateId } from "./id.validator.js";

export function validateProductTryOnAssetParams({ params }) {
  const errors = [...validateId(params.productId, { required: true, field: "productId", location: "params" }).errors];
  if (params.assetId != null) errors.push(...validateId(params.assetId, { required: true, field: "assetId", location: "params" }).errors);
  return createValidationResult(errors);
}
