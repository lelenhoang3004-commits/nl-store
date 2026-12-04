import { AdminReportsRepository } from "../repositories/admin-reports.repository.js";
import { BaseService } from "./base.service.js";

const PERIODS = new Set(["day", "week", "month", "quarter", "year"]);
const SECTIONS = new Set(["overview", "products", "operations"]);

export class AdminReportsService extends BaseService {
  constructor(repository = new AdminReportsRepository()) { super(repository); }

  async getReport(query = {}) {
    const { dateFrom, dateTo } = normalizeDates(query);
    const previousTo = addDays(dateFrom, -1);
    const previousFrom = addDays(previousTo, -(daysBetween(dateFrom, dateTo)));
    const period = PERIODS.has(query.period) ? query.period : inferPeriod(dateFrom, dateTo);
    const section = SECTIONS.has(query.section) ? query.section : "all";
    return this.repository.getReport({ dateFrom, dateTo, previousFrom, previousTo, period, section });
  }
}

function normalizeDates(query) {
  const dateTo = isDate(query.dateTo) ? query.dateTo : today();
  const dateFrom = isDate(query.dateFrom) ? query.dateFrom : addDays(dateTo, -29);
  return dateFrom <= dateTo ? { dateFrom, dateTo } : { dateFrom: dateTo, dateTo: dateFrom };
}
function isDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)); }
function today() { return new Date().toISOString().slice(0, 10); }
function addDays(value, amount) { const date = new Date(`${value}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + amount); return date.toISOString().slice(0, 10); }
function daysBetween(from, to) { return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000); }
function inferPeriod(from, to) { const days = daysBetween(from, to) + 1; return days <= 1 ? "day" : days <= 14 ? "day" : days <= 90 ? "week" : days <= 400 ? "month" : days <= 1000 ? "quarter" : "year"; }
