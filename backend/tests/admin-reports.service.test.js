import test from "node:test";
import assert from "node:assert/strict";
import { AdminReportsService } from "../services/admin-reports.service.js";
import { validateAdminReportsRequest } from "../validators/admin-reports.validator.js";

test("reports service selects an equal-length preceding comparison range", async () => {
  let captured;
  const service = new AdminReportsService({ async getReport(query) { captured = query; return query; } });
  const report = await service.getReport({ dateFrom: "2026-11-01", dateTo: "2026-11-30", period: "month" });
  assert.deepEqual(report, {
    dateFrom: "2026-11-01", dateTo: "2026-11-30", previousFrom: "2026-10-02", previousTo: "2026-10-31", period: "month", section: "all"
  });
  assert.equal(captured.period, "month");
});

test("reports service requests only the selected independently loadable section", async () => {
  let captured;
  const service = new AdminReportsService({ async getReport(query) { captured = query; return query; } });
  const report = await service.getReport({ dateFrom: "2026-12-01", dateTo: "2026-12-04", section: "operations" });
  assert.equal(report.section, "operations");
  assert.equal(captured.section, "operations");
});

test("reports service infers daily grouping for a one-day range", async () => {
  const service = new AdminReportsService({ async getReport(query) { return query; } });
  const report = await service.getReport({ dateFrom: "2026-12-04", dateTo: "2026-12-04" });
  assert.equal(report.period, "day");
  assert.equal(report.previousFrom, "2026-12-03");
  assert.equal(report.previousTo, "2026-12-03");
});

test("reports validator accepts supported date ranges and granularities", () => {
  assert.equal(validateAdminReportsRequest({ query: { dateFrom: "2026-01-01", dateTo: "2026-12-31", period: "quarter" } }).isValid, true);
});

test("reports validator rejects reversed, invalid, oversized, or unsupported queries", () => {
  const result = validateAdminReportsRequest({ query: { dateFrom: "2026-02-31", dateTo: "2028-03-01", period: "hour" } });
  assert.equal(result.isValid, false);
  assert.ok(result.errors.some((error) => error.code === "INVALID_REPORT_DATE"));
  assert.ok(result.errors.some((error) => error.code === "INVALID_REPORT_PERIOD"));
  const reversed = validateAdminReportsRequest({ query: { dateFrom: "2026-02-02", dateTo: "2026-02-01" } });
  assert.ok(reversed.errors.some((error) => error.code === "INVALID_REPORT_DATE_RANGE"));
  const oversized = validateAdminReportsRequest({ query: { dateFrom: "2020-01-01", dateTo: "2022-01-02" } });
  assert.ok(oversized.errors.some((error) => error.code === "REPORT_DATE_RANGE_TOO_LARGE"));
  const invalidSection = validateAdminReportsRequest({ query: { section: "credentials" } });
  assert.ok(invalidSection.errors.some((error) => error.code === "INVALID_REPORT_SECTION"));
});
