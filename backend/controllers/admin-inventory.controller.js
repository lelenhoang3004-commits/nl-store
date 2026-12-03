import { BaseController } from "./base.controller.js";
import { InventoryService } from "../services/inventory.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class AdminInventoryController extends BaseController {
  constructor(service = new InventoryService()) { super(); this.service = service; }

  dashboard = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.getDashboard(req.query), "Inventory dashboard loaded."));
  items = asyncHandler(async (req, res) => {
    const result = await this.service.listItems(req.query);
    return this.sendSuccess(res, result, "Inventory items loaded.", 200, { pagination: result.pagination });
  });
  movements = asyncHandler(async (req, res) => {
    const result = await this.service.listMovements(req.query);
    return this.sendSuccess(res, result, "Inventory movements loaded.", 200, { pagination: result.pagination });
  });
  adjust = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.adjust(req.body, req.user), "Inventory updated."));
  exportItems = asyncHandler(async (req, res) => this.sendCsv(res, await this.service.exportItems(req.query), "inventory-items.csv"));
  exportMovements = asyncHandler(async (req, res) => this.sendCsv(res, await this.service.exportMovements(req.query), "inventory-movements.csv"));

  sendCsv(response, report, filename) {
    const csv = [report.headers, ...report.rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
    response.setHeader("Content-Type", "text/csv; charset=utf-8");
    response.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    response.setHeader("Cache-Control", "no-store");
    return response.status(200).send(`\uFEFF${csv}`);
  }
}

function escapeCsv(value) {
  let text = String(value ?? "");
  if (/^[\s]*[=+@]/.test(text) || /^[\s]*-[^\d]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
