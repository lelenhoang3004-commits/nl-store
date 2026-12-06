import {
  createValidationError,
  createValidationResult,
  VALIDATION_LOCATIONS
} from "./base.validator.js";

export function validateChatbotMessageRequest({ body }) {
  const errors = [];
  const message = typeof body?.message === "string" ? body.message : "";
  const conversationId = body?.conversationId;
  const history = body?.history;

  if (!message.trim()) {
    errors.push(createValidationError("message", "Message is required.", VALIDATION_LOCATIONS.BODY, "REQUIRED"));
  }

  if (message.length > 1000) {
    errors.push(createValidationError("message", "Message must be at most 1000 characters.", VALIDATION_LOCATIONS.BODY, "MAX_LENGTH"));
  }

  if (conversationId !== undefined && conversationId !== null && String(conversationId).length > 120) {
    errors.push(createValidationError("conversationId", "Conversation id is too long.", VALIDATION_LOCATIONS.BODY, "MAX_LENGTH"));
  }

  if (history !== undefined && !Array.isArray(history)) {
    errors.push(createValidationError("history", "History must be a list.", VALIDATION_LOCATIONS.BODY, "INVALID_TYPE"));
  } else if (Array.isArray(history)) {
    if (history.length > 20) errors.push(createValidationError("history", "History may contain at most 20 messages.", VALIDATION_LOCATIONS.BODY, "MAX_LENGTH"));
    history.slice(0, 20).forEach((entry, index) => {
      if (!entry || !["user", "assistant", "model"].includes(entry.role) || typeof entry.text !== "string" || entry.text.length > 1200) {
        errors.push(createValidationError(`history.${index}`, "History entry is invalid.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
      }
      if (entry?.productIds !== undefined && (!Array.isArray(entry.productIds) || entry.productIds.length > 5 || entry.productIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) < 1))) {
        errors.push(createValidationError(`history.${index}.productIds`, "Product references are invalid.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
      }
      if (entry?.productPrices !== undefined && (!Array.isArray(entry.productPrices) || entry.productPrices.length > 5 || entry.productPrices.some((price) => !Number.isFinite(Number(price)) || Number(price) < 0))) {
        errors.push(createValidationError(`history.${index}.productPrices`, "Product price references are invalid.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
      }
    });
  }

  return createValidationResult(errors);
}

export function validateChatbotAdminConfigRequest({ body }) {
  const errors = [];
  const hasEnabled = Object.hasOwn(body || {}, "enabled");
  const hasInstruction = Object.hasOwn(body || {}, "systemInstruction");
  if (!hasEnabled && !hasInstruction) {
    errors.push(createValidationError("body", "Provide an AI state or additional instruction.", VALIDATION_LOCATIONS.BODY, "REQUIRED"));
  }
  if (hasEnabled && typeof body.enabled !== "boolean") {
    errors.push(createValidationError("enabled", "AI state must be true or false.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
  }
  if (hasInstruction && (typeof body.systemInstruction !== "string" || body.systemInstruction.length > 2500)) {
    errors.push(createValidationError("systemInstruction", "Additional instruction must be text under 2500 characters.", VALIDATION_LOCATIONS.BODY, "MAX_LENGTH"));
  }
  return createValidationResult(errors);
}

export function validateStylistRecommendationRequest({ body }) {
  const errors = [];
  const styles = ["streetwear", "minimalist", "casual", "luxury", "office", "sporty", "dating"];
  const occasions = ["daily", "office", "date", "travel", "sport", "event"];
  const colors = ["black", "white", "blue", "navy", "red", "green", "beige", "brown", "pink", "gray"];
  const preferences = body?.preferences || {};
  if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) {
    errors.push(createValidationError("preferences", "Preferences must be an object.", VALIDATION_LOCATIONS.BODY, "INVALID_TYPE"));
    return createValidationResult(errors);
  }
  if (preferences.style != null && !styles.includes(String(preferences.style).toLowerCase())) errors.push(createValidationError("preferences.style", "Style is not supported.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
  if (preferences.occasion != null && !occasions.includes(String(preferences.occasion).toLowerCase())) errors.push(createValidationError("preferences.occasion", "Occasion is not supported.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
  if (preferences.budget != null && (!Number.isFinite(Number(preferences.budget)) || Number(preferences.budget) < 1 || Number(preferences.budget) > 50_000_000)) errors.push(createValidationError("preferences.budget", "Budget must be between 1 and 50,000,000 VND.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
  if (preferences.colors != null && (!Array.isArray(preferences.colors) || preferences.colors.length > 4 || preferences.colors.some((color) => !colors.includes(String(color).toLowerCase())))) errors.push(createValidationError("preferences.colors", "Choose up to four supported colors.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
  if (preferences.notes != null && (typeof preferences.notes !== "string" || preferences.notes.length > 200)) errors.push(createValidationError("preferences.notes", "Notes must be text under 200 characters.", VALIDATION_LOCATIONS.BODY, "MAX_LENGTH"));
  return createValidationResult(errors);
}
