export const REPORT_QUICK_RANGES = Object.freeze({
  7: Object.freeze({ days: 7, period: "week" }),
  30: Object.freeze({ days: 30, period: "month" }),
  90: Object.freeze({ days: 90, period: "quarter" }),
  365: Object.freeze({ days: 365, period: "year" })
});

export function getReportQuickRange(value) {
  return REPORT_QUICK_RANGES[Number(value)] || null;
}

export function getReportQuickRangeDates(range, dateTo) {
  if (!range || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateTo || ""))) return null;
  const dateFrom = new Date(`${dateTo}T00:00:00Z`);
  if (Number.isNaN(dateFrom.getTime()) || dateFrom.toISOString().slice(0, 10) !== dateTo) return null;
  dateFrom.setUTCDate(dateFrom.getUTCDate() - range.days + 1);
  return { dateFrom: dateFrom.toISOString().slice(0, 10), dateTo };
}

export function matchReportQuickRange(dateFrom, dateTo) {
  return Object.values(REPORT_QUICK_RANGES).find((range) => {
    const expected = getReportQuickRangeDates(range, dateTo);
    return expected && expected.dateFrom === dateFrom;
  }) || null;
}
