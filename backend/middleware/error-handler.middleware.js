/**
 * Centralized error handler.
 * Controllers and services throw AppError; unexpected errors are normalized here.
 */
import { appConfig } from "../config/app.config.js";
import { ApiResponse } from "../utils/api-response.util.js";
import { AppError } from "../utils/app-error.util.js";
import { logger } from "../utils/logger.util.js";
import { redactLogSecrets, safeRequestPath } from "../utils/request-log.util.js";

export function errorHandler(error, request, response, next) {
  const isNotFound = Number(error?.statusCode || error?.status) === 404;
  const normalizedError = error instanceof AppError
    ? error
    : error?.type === "entity.parse.failed"
      ? new AppError("Request body contains invalid JSON.", 400, "INVALID_JSON")
      : isNotFound
        ? new AppError("Requested resource was not found.", 404, "RESOURCE_NOT_FOUND")
      : new AppError("Internal server error.", 500, "INTERNAL_SERVER_ERROR");
  const details = normalizedError.statusCode < 500 || appConfig.env === "development"
    ? normalizedError.details
    : null;

  logger.error(normalizedError.message, {
    message: redactLogSecrets(error?.message || normalizedError.message),
    stack: appConfig.isProduction ? undefined : redactLogSecrets(error?.stack || ""),
    code: error?.code || normalizedError.code,
    sqlMessage: error?.sqlMessage,
    sql: error?.sql,
    validationFields: normalizedError.code === "VALIDATION_ERROR" && Array.isArray(normalizedError.details)
      ? normalizedError.details.map(({ field, code }) => ({ field, code }))
      : undefined,
    origin: normalizedError.code === "CORS_ORIGIN_FORBIDDEN" ? request.get("origin") : undefined,
    statusCode: normalizedError.statusCode,
    method: request.method,
    path: safeRequestPath(request)
  });

  return response
    .status(normalizedError.statusCode)
    .json(ApiResponse.error(
      normalizedError.message,
      normalizedError.code,
      details,
      normalizedError.statusCode
    ));
}
