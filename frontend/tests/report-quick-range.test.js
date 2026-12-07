import test from "node:test";
import assert from "node:assert/strict";
import { getReportQuickRange, getReportQuickRangeDates, matchReportQuickRange } from "../admin/reports/quick-range.js";

test("report quick ranges keep their date range and chart grouping paired", () => {
  const expected = [
    { days: 7, period: "week", dateFrom: "2026-12-01" },
    { days: 30, period: "month", dateFrom: "2026-11-08" },
    { days: 90, period: "quarter", dateFrom: "2026-09-09" },
    { days: 365, period: "year", dateFrom: "2025-12-08" }
  ];

  for (const item of expected) {
    const range = getReportQuickRange(item.days);
    assert.deepEqual(range, { days: item.days, period: item.period });
    const dates = getReportQuickRangeDates(range, "2026-12-07");
    assert.deepEqual(dates, { dateFrom: item.dateFrom, dateTo: "2026-12-07" });
    assert.deepEqual(matchReportQuickRange(dates.dateFrom, dates.dateTo), range);
  }
});

test("custom ranges and unknown presets do not match a quick range", () => {
  assert.equal(getReportQuickRange(14), null);
  assert.equal(getReportQuickRangeDates(null, "2026-12-07"), null);
  assert.equal(getReportQuickRangeDates(getReportQuickRange(7), "2026-99-99"), null);
  assert.equal(matchReportQuickRange("2026-11-10", "2026-12-07"), null);
});
