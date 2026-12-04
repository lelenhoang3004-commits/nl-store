import { BaseController } from "./base.controller.js";
import { AuditLogService } from "../services/audit-log.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class AdminAuditLogController extends BaseController {
  constructor(service = new AuditLogService()) { super(); this.service = service; }
  summary = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.getSummary(req.query), "Audit summary loaded."));
  list = asyncHandler(async (req, res) => { const result = await this.service.list(req.query); return this.sendSuccess(res, result, "Audit log loaded.", 200, { pagination: result.pagination }); });
  export = asyncHandler(async (req, res) => {
    const report = await this.service.export(req.query);
    const csv = [report.headers, ...report.rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", 'attachment; filename="system-audit-log.csv"'); res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(`\uFEFF${csv}`);
  });
}
function escapeCsv(value) { let text = String(value ?? ""); if (/^[\s]*[=+@]/.test(text) || /^[\s]*-[^\d]/.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; }
