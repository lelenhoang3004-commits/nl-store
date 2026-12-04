import { createValidationError, createValidationResult, isEmpty } from "./base.validator.js";

const PERIODS = new Set(["day", "week", "month", "quarter", "year"]);
const SECTIONS = new Set(["overview", "products", "operations"]);

export function validateAdminReportsRequest({ query }) {
  const errors = [];
  for (const field of ["dateFrom", "dateTo"]) {
    const value = query[field];
    if (isEmpty(value)) continue;
    const date = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      errors.push(createValidationError(field, `${field} must be a valid date in YYYY-MM-DD format.`, "query", "INVALID_REPORT_DATE"));
    }
  }
  if (!isEmpty(query.period) && !PERIODS.has(String(query.period))) {
    errors.push(createValidationError("period", "period must be day, week, month, quarter or year.", "query", "INVALID_REPORT_PERIOD"));
  }
  if (!isEmpty(query.section) && !SECTIONS.has(String(query.section))) {
    errors.push(createValidationError("section", "section must be overview, products or operations.", "query", "INVALID_REPORT_SECTION"));
  }
  if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
    errors.push(createValidationError("dateTo", "dateTo must be on or after dateFrom.", "query", "INVALID_REPORT_DATE_RANGE"));
  }
  if (query.dateFrom && query.dateTo && (Date.parse(`${query.dateTo}T00:00:00Z`) - Date.parse(`${query.dateFrom}T00:00:00Z`)) / 86400000 > 730) {
    errors.push(createValidationError("dateTo", "Report date range cannot exceed 731 days.", "query", "REPORT_DATE_RANGE_TOO_LARGE"));
  }
  return createValidationResult(errors);
}
