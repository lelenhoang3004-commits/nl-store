import { BaseController } from "./base.controller.js";
import { SupplierService } from "../services/supplier.service.js";
import { asyncHandler } from "../utils/async-handler.util.js";

export class AdminSupplierController extends BaseController {
  constructor(service = new SupplierService()) { super(); this.service = service; }
  dashboard = asyncHandler(async (_req, res) => this.sendSuccess(res, await this.service.dashboard(), "Supplier dashboard loaded."));
  suppliers = asyncHandler(async (req, res) => { const result = await this.service.listSuppliers(req.query); return this.sendSuccess(res, result, "Suppliers loaded.", 200, { pagination: result.pagination }); });
  createSupplier = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.createSupplier(req.body, req.user), "Nhà cung cấp đã được tạo.", 201));
  updateSupplier = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.updateSupplier(req.params.id, req.body), "Thông tin nhà cung cấp đã được cập nhật."));
  setSupplierStatus = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.setSupplierStatus(req.params.id, req.body.status), "Trạng thái hợp tác đã được cập nhật."));
  productOptions = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.productOptions(req.query), "Sản phẩm đã được tải."));
  catalog = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.catalog(req.params.id), "Danh mục cung ứng đã được tải."));
  saveCatalog = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.saveCatalog(req.params.id, req.body), "SKU đã được liên kết."));
  removeCatalog = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.removeCatalog(req.params.id, req.params.catalogId), "SKU đã được gỡ."));
  receipts = asyncHandler(async (req, res) => { const result = await this.service.listReceipts(req.query); return this.sendSuccess(res, result, "Phiếu nhập đã được tải.", 200, { pagination: result.pagination }); });
  createReceipt = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.createReceipt(req.body, req.user), "Phiếu nhập nháp đã được tạo.", 201));
  receipt = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.getReceipt(req.params.id), "Chi tiết phiếu nhập đã được tải."));
  confirmReceipt = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.confirmReceipt(req.params.id, req.user), "Phiếu nhập đã được xác nhận và cập nhật tồn kho."));
  cancelReceipt = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.cancelReceipt(req.params.id), "Phiếu nhập đã được hủy."));
  recordPayment = asyncHandler(async (req, res) => this.sendSuccess(res, await this.service.recordPayment(req.params.id, req.body, req.user), "Khoản thanh toán đã được ghi nhận.", 201));
  exportSuppliers = asyncHandler(async (req, res) => this.sendCsv(res, await this.service.exportSuppliers(req.query), "suppliers.csv"));
  exportReceipts = asyncHandler(async (req, res) => this.sendCsv(res, await this.service.exportReceipts(req.query), "supplier-receipts.csv"));
  sendCsv(response, report, filename) {
    const csv = [report.headers, ...report.rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
    response.setHeader("Content-Type", "text/csv; charset=utf-8"); response.setHeader("Content-Disposition", `attachment; filename="${filename}"`); response.setHeader("Cache-Control", "no-store");
    return response.status(200).send(`\uFEFF${csv}`);
  }
}
function escapeCsv(value) { let text = String(value ?? ""); if (/^[\s]*[=+@]/.test(text) || /^[\s]*-[^\d]/.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; }
