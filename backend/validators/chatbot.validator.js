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
    if (history.length > 8) errors.push(createValidationError("history", "History may contain at most 8 messages.", VALIDATION_LOCATIONS.BODY, "MAX_LENGTH"));
    history.slice(0, 8).forEach((entry, index) => {
      if (!entry || !["user", "assistant", "model"].includes(entry.role) || typeof entry.text !== "string" || entry.text.length > 1200) {
        errors.push(createValidationError(`history.${index}`, "History entry is invalid.", VALIDATION_LOCATIONS.BODY, "INVALID_VALUE"));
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
