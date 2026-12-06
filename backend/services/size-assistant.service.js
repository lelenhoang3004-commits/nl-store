import { SizeAssistantRepository } from "../repositories/size-assistant.repository.js";
import { AppError } from "../utils/app-error.util.js";
import { normalizeChartFields, normalizeChartRows, normalizeMeasurements, recommendSize } from "../utils/size-assistant.util.js";

const FIT_PREFERENCES = new Set(["slim", "regular", "relaxed"]);
const GENDERS = new Set(["unisex", "male", "female"]);
const MEASUREMENT_TYPES = new Set(["body", "garment"]);
const CHART_STATUSES = new Set(["active", "inactive"]);
const CHART_SCOPES = new Set(["product", "category", "brand"]);
const CHART_UNITS = new Set(["cm", "mm", "m", "in", "inch", "kg", "g"]);

export class SizeAssistantService {
  constructor(repository = new SizeAssistantRepository()) { this.repository = repository; }

  async listMyProfiles(userId) { return this.repository.listProfiles(requireUserId(userId)); }

  async createMyProfile(userId, payload) {
    const data = normalizeProfile(payload);
    return this.repository.createProfile(requireUserId(userId), data);
  }

  async updateMyProfile(userId, profileId, payload) {
    const data = normalizeProfile(payload);
    const profile = await this.repository.updateProfile(requireUserId(userId), requireId(profileId), data);
    if (!profile) throw new AppError("Không tìm thấy hồ sơ kích thước.", 404, "SIZE_PROFILE_NOT_FOUND");
    return profile;
  }

  async deleteMyProfile(userId, profileId) {
    const deleted = await this.repository.deleteProfile(requireUserId(userId), requireId(profileId));
    if (!deleted) throw new AppError("Không tìm thấy hồ sơ kích thước.", 404, "SIZE_PROFILE_NOT_FOUND");
    return { id: Number(profileId), deleted: true };
  }

  async getProductSizeChart(productId, gender = "unisex") {
    const id = requireId(productId);
    const product = await this.repository.findPublishedProductContext(id);
    if (!product) throw new AppError("Không tìm thấy sản phẩm.", 404, "PRODUCT_NOT_FOUND");
    const normalizedGender = GENDERS.has(String(gender).toLowerCase()) ? String(gender).toLowerCase() : "unisex";
    const chart = await this.repository.findChartForProduct(id, normalizedGender)
      || (normalizedGender === "unisex" ? await this.repository.findChartForProduct(id, "male") || await this.repository.findChartForProduct(id, "female") : null);
    return { chart, hasChart: Boolean(chart), message: chart ? "Đã tải bảng size áp dụng cho sản phẩm." : "Sản phẩm chưa có bảng size được cấu hình." };
  }

  async recommendForProduct(userId, productId, profileId, color = "") {
    const productIdValue = requireId(productId);
    const profileIdValue = requireId(profileId);
    const product = await this.repository.findPublishedProductContext(productIdValue);
    if (!product) throw new AppError("Không tìm thấy sản phẩm.", 404, "PRODUCT_NOT_FOUND");
    const profile = await this.repository.findProfile(requireUserId(userId), profileIdValue);
    if (!profile) throw new AppError("Không tìm thấy hồ sơ kích thước.", 404, "SIZE_PROFILE_NOT_FOUND");
    const [chart, variants] = await Promise.all([
      this.repository.findChartForProduct(productIdValue, profile.gender || "unisex"),
      this.repository.listProductVariants(productIdValue)
    ]);
    if (!chart) return { status: "unavailable", recommendation: null, alternatives: [], reason: "Sản phẩm chưa có bảng size được cửa hàng xác minh." };
    const result = recommendSize({ profile, chart, variants, color: String(color).slice(0, 50) });
    return { ...result, chart: publicChart(chart) };
  }

  async listCharts(query = {}) {
    const limit = Math.max(1, Math.min(200, Number(query.limit) || 100));
    const [result, stats] = await Promise.all([
      this.repository.listCharts({ search: String(query.search || "").trim(), status: String(query.status || ""), limit }),
      this.repository.getCoverageStats()
    ]);
    return { ...result, stats };
  }

  async createChart(payload, actorId) {
    const data = normalizeChart(payload);
    if (!await this.repository.scopeExists(data.scopeType, data.scopeValue)) {
      throw new AppError("Không tìm thấy sản phẩm, danh mục hoặc thương hiệu trong catalog.", 404, "SIZE_CHART_SCOPE_NOT_FOUND");
    }
    await this.validateVariantMappings(data);
    if (data.status === "active" && await this.repository.findActiveChartForScope(data.scopeType, data.scopeValue, data.gender)) {
      throw new AppError("Đã có bảng size đang hoạt động cho phạm vi và mẫu người này.", 409, "SIZE_CHART_SCOPE_EXISTS");
    }
    return this.repository.createChart(data, requireUserId(actorId));
  }

  async updateChart(chartId, payload, actorId) {
    const id = requireId(chartId);
    const existing = await this.repository.findChart(id);
    if (!existing) throw new AppError("Không tìm thấy bảng size.", 404, "SIZE_CHART_NOT_FOUND");
    const data = normalizeChart(payload);
    if (!await this.repository.scopeExists(data.scopeType, data.scopeValue)) {
      throw new AppError("Không tìm thấy sản phẩm, danh mục hoặc thương hiệu trong catalog.", 404, "SIZE_CHART_SCOPE_NOT_FOUND");
    }
    await this.validateVariantMappings(data);
    if (data.status === "active" && await this.repository.findActiveChartForScope(data.scopeType, data.scopeValue, data.gender, id)) {
      throw new AppError("Đã có bảng size đang hoạt động cho phạm vi và mẫu người này.", 409, "SIZE_CHART_SCOPE_EXISTS");
    }
    return this.repository.updateChart(id, data, requireUserId(actorId));
  }

  async setChartStatus(chartId, status, actorId) {
    if (!CHART_STATUSES.has(String(status))) throw new AppError("Trạng thái bảng size không hợp lệ.", 400, "SIZE_CHART_STATUS_INVALID");
    const chart = await this.repository.setChartStatus(requireId(chartId), String(status), requireUserId(actorId));
    if (!chart) throw new AppError("Không tìm thấy bảng size.", 404, "SIZE_CHART_NOT_FOUND");
    return chart;
  }

  async validateVariantMappings(data) {
    if (data.scopeType !== "product") return;
    const mapped = data.rows.filter((row) => row.variantSize);
    if (!mapped.length) return;
    const variants = await this.repository.listProductVariants(Number(data.scopeValue));
    const known = new Set(variants.map((variant) => String(variant.size || "").trim().toLocaleLowerCase("vi")));
    const unknown = mapped.filter((row) => !known.has(row.variantSize.toLocaleLowerCase("vi"))).map((row) => row.variantSize);
    if (unknown.length) throw new AppError(`Size biến thể chưa tồn tại trong sản phẩm: ${[...new Set(unknown)].join(", ")}.`, 400, "SIZE_CHART_VARIANT_MAPPING_INVALID");
  }
}

function normalizeProfile(payload = {}) {
  const profileName = String(payload.profileName || payload.profile_name || "").trim().slice(0, 80);
  if (!profileName) throw new AppError("Vui lòng đặt tên hồ sơ kích thước.", 400, "SIZE_PROFILE_NAME_REQUIRED");
  const fitPreference = String(payload.fitPreference || payload.fit_preference || "regular").toLowerCase();
  if (!FIT_PREFERENCES.has(fitPreference)) throw new AppError("Phong cách mặc không hợp lệ.", 400, "SIZE_PROFILE_FIT_INVALID");
  const gender = String(payload.gender || "unisex").toLowerCase();
  if (!GENDERS.has(gender)) throw new AppError("Mẫu size không hợp lệ.", 400, "SIZE_PROFILE_GENDER_INVALID");
  const measurements = normalizeMeasurements(payload.measurements || {});
  if (!Object.keys(measurements).length) throw new AppError("Hãy nhập ít nhất một số đo để lưu hồ sơ.", 400, "SIZE_PROFILE_MEASUREMENTS_REQUIRED");
  return { profileName, gender, fitPreference, measurements };
}

function normalizeChart(payload = {}) {
  const scopeType = String(payload.scopeType || "").toLowerCase();
  if (!CHART_SCOPES.has(scopeType)) throw new AppError("Phạm vi bảng size không hợp lệ.", 400, "SIZE_CHART_SCOPE_INVALID");
  let scopeValue = String(payload.scopeValue ?? "").trim().slice(0, 191);
  if (scopeType === "brand") {
    if (!scopeValue) throw new AppError("Nhập tên thương hiệu cho bảng size.", 400, "SIZE_CHART_SCOPE_VALUE_REQUIRED");
  } else {
    const numeric = Number(scopeValue);
    if (!Number.isSafeInteger(numeric) || numeric < 1) throw new AppError("Phạm vi sản phẩm/danh mục cần ID hợp lệ.", 400, "SIZE_CHART_SCOPE_VALUE_INVALID");
    scopeValue = String(numeric);
  }
  const gender = String(payload.gender || "unisex").toLowerCase();
  const measurementType = String(payload.measurementType || payload.measurement_type || "body").toLowerCase();
  const status = String(payload.status || "active").toLowerCase();
  if (!GENDERS.has(gender)) throw new AppError("Mẫu người không hợp lệ.", 400, "SIZE_CHART_GENDER_INVALID");
  if (!MEASUREMENT_TYPES.has(measurementType)) throw new AppError("Loại số đo không hợp lệ.", 400, "SIZE_CHART_MEASUREMENT_TYPE_INVALID");
  if (!CHART_STATUSES.has(status)) throw new AppError("Trạng thái bảng size không hợp lệ.", 400, "SIZE_CHART_STATUS_INVALID");
  const fields = normalizeChartFields(payload.fields || []);
  const rows = normalizeChartRows(payload.rows, measurementType, fields);
  const title = String(payload.title || "").trim().slice(0, 160) || `Bảng size ${scopeValue}`;
  const unit = String(payload.unit || "cm").trim().toLowerCase();
  if (!CHART_UNITS.has(unit)) throw new AppError("Đơn vị bảng size chưa được hỗ trợ.", 400, "SIZE_CHART_UNIT_UNSUPPORTED");
  return { scopeType, scopeValue, gender, measurementType, status, rows, fields, title, unit };
}

function publicChart(chart) {
  return { id: chart.id, scopeType: chart.scopeType, gender: chart.gender, title: chart.title,
    measurementType: chart.measurementType, unit: chart.unit, fields: chart.fields || [], rows: chart.rows, updatedAt: chart.updatedAt };
}
function requireUserId(value) { return requireId(value); }
function requireId(value) { const number = Number(value); if (!Number.isSafeInteger(number) || number < 1) throw new AppError("Mã định danh không hợp lệ.", 400, "SIZE_ASSISTANT_ID_INVALID"); return number; }
