export const BODY_MEASUREMENT_FIELDS = Object.freeze([
  "height", "weight", "chest", "waist", "hip", "shoulder", "sleeve", "inseam", "footLength",
  "wristCircumference", "headCircumference", "chainLength"
]);

export const GARMENT_MEASUREMENT_FIELDS = Object.freeze([
  "bodyLength", "chestWidth", "shoulderWidth", "sleeveLength", "waist", "hip", "inseamLength",
  "footLength", "caseDiameter", "strapLength", "necklaceLength", "hatCircumference",
  // Legacy chart keys remain readable while new entries can use garment-specific names.
  "chest", "shoulder", "sleeve", "inseam"
]);

export const SIZE_MEASUREMENT_FIELDS = BODY_MEASUREMENT_FIELDS;

const LIMITS = Object.freeze({
  height: 250, weight: 350, chest: 250, waist: 250, hip: 250, shoulder: 100, sleeve: 150, inseam: 160,
  footLength: 45, wristCircumference: 80, headCircumference: 100, chainLength: 250,
  bodyLength: 250, chestWidth: 150, shoulderWidth: 100, sleeveLength: 150, inseamLength: 160,
  caseDiameter: 100, strapLength: 500, necklaceLength: 300, hatCircumference: 100
});

const DEFAULT_UNITS = Object.freeze({ weight: "kg", caseDiameter: "mm", strapLength: "mm" });
const UNIT_GROUPS = Object.freeze({
  length: { cm: 1, mm: 0.1, m: 100, in: 2.54, inch: 2.54, inches: 2.54 },
  weight: { kg: 1, g: 0.001 },
  count: { piece: 1, pieces: 1 }
});
const FIELD_LABELS = Object.freeze({
  height: "chiều cao", weight: "cân nặng", chest: "vòng ngực", waist: "vòng eo", hip: "vòng hông",
  shoulder: "rộng vai", sleeve: "dài tay", inseam: "dài chân", footLength: "dài bàn chân",
  wristCircumference: "chu vi cổ tay", headCircumference: "vòng đầu", chainLength: "chiều dài dây chuyền",
  bodyLength: "chiều dài áo", chestWidth: "ngang ngực áo", shoulderWidth: "rộng vai áo", sleeveLength: "dài tay áo",
  inseamLength: "dài ống quần", caseDiameter: "đường kính mặt đồng hồ", strapLength: "chiều dài dây đồng hồ",
  necklaceLength: "chiều dài dây chuyền", hatCircumference: "vòng mũ"
});

export function normalizeMeasurements(value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const measurements = {};
  for (const field of BODY_MEASUREMENT_FIELDS) {
    const raw = value[field];
    if (raw === "" || raw == null) continue;
    const { number, unit } = readMeasurement(raw, DEFAULT_UNITS[field] || "cm");
    const defaultUnit = DEFAULT_UNITS[field] || "cm";
    const unitGroup = Object.values(UNIT_GROUPS).find((group) => Object.hasOwn(group, defaultUnit));
    if (!unitGroup || !Object.hasOwn(unitGroup, unit)) throw measurementError(field);
    const normalizedNumber = number * unitGroup[unit] / unitGroup[defaultUnit];
    if (!Number.isFinite(normalizedNumber) || normalizedNumber <= 0 || normalizedNumber > LIMITS[field]) throw measurementError(field);
    measurements[field] = unit === (DEFAULT_UNITS[field] || "cm") ? round(number) : { value: round(number), unit };
  }
  for (const [field, raw] of Object.entries(value)) {
    if (!field.startsWith("custom_")) continue;
    if (!/^custom_[a-z0-9_]{1,48}$/.test(field)) throw measurementError(field);
    if (raw === "" || raw == null) continue;
    const { number, unit } = readMeasurement(raw, "cm");
    if (!Number.isFinite(number) || number <= 0 || number > 10000) throw measurementError(field);
    measurements[field] = { value: round(number), unit };
  }
  return measurements;
}

export function normalizeChartFields(fields = []) {
  if (!Array.isArray(fields) || fields.length > 40) throw inputError("Bảng size hỗ trợ tối đa 40 thông số.");
  const seen = new Set();
  return fields.map((field) => {
    const key = String(field?.key || "").trim();
    const group = String(field?.group || "").toLowerCase();
    const unit = normalizeUnit(field?.unit || "cm");
    const label = String(field?.label || FIELD_LABELS[key] || key).trim().slice(0, 60);
    if (!/^(?:[A-Za-z][A-Za-z0-9]{0,39}|custom_[a-z0-9_]{1,48})$/.test(key)) throw inputError(`Mã thông số “${key}” không hợp lệ.`);
    if (!(group === "body" || group === "garment")) throw inputError(`Nhóm thông số ${label} không hợp lệ.`);
    if (key === "weight" && !["kg", "g"].includes(unit)) throw inputError("Cân nặng chỉ dùng kg hoặc g.");
    if (key !== "weight" && !key.startsWith("custom_") && ["kg", "g"].includes(unit)) throw inputError(`${label} cần dùng đơn vị chiều dài.`);
    if (!label) throw inputError("Mỗi thông số cần có tên hiển thị.");
    if (seen.has(`${group}:${key}`)) throw inputError(`Thông số ${label} bị lặp.`);
    seen.add(`${group}:${key}`);
    return { key, label, group, unit, requiredForFit: group === "body" && field?.requiredForFit !== false };
  });
}

export function normalizeChartRows(rows, measurementType, fields = []) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50) throw inputError("Bảng size cần có từ 1 đến 50 dòng kích thước.");
  const definitions = normalizeChartFields(fields);
  const seen = new Set();
  return rows.map((row) => {
    const size = String(row?.size ?? "").trim().slice(0, 32);
    if (!size) throw inputError("Mỗi dòng bảng size cần có tên kích thước.");
    const key = size.toLocaleLowerCase("vi");
    if (seen.has(key)) throw inputError(`Kích thước ${size} bị lặp trong bảng.`);
    seen.add(key);
    const normalized = { size };
    const variantSize = String(row?.variantSize ?? row?.variant_size ?? "").trim().slice(0, 32);
    if (variantSize) normalized.variantSize = variantSize;
    const bodySource = row.body || row.bodyFit || row.measurements || {};
    const garmentSource = row.garment || {};
    const bodyKeys = definitions.length ? definitions.filter((item) => item.group === "body").map((item) => item.key) : BODY_MEASUREMENT_FIELDS;
    const garmentKeys = definitions.length ? definitions.filter((item) => item.group === "garment").map((item) => item.key) : GARMENT_MEASUREMENT_FIELDS;
    const unitByGroup = new Map(definitions.map((field) => [`${field.group}:${field.key}`, field.unit]));
    const body = normalizeRanges(bodySource, bodyKeys, (field) => unitLimit(field, unitByGroup.get(`body:${field}`)));
    const garment = normalizeGarmentValues(garmentSource, garmentKeys, (field) => unitLimit(field, unitByGroup.get(`garment:${field}`)));
    const bodyFit = measurementType === "garment"
      ? normalizeRanges(row.bodyFit || body, bodyKeys, (field) => unitLimit(field, unitByGroup.get(`body:${field}`)))
      : body;
    if (Object.keys(body).length) normalized.body = body;
    if (Object.keys(bodyFit).length && measurementType === "garment") normalized.bodyFit = bodyFit;
    if (Object.keys(garment).length) normalized.garment = garment;
    if (!Object.keys(bodyFit).length && !Object.keys(garment).length) throw inputError(`Dòng ${size} cần ít nhất một số đo cơ thể hoặc thành phẩm đã xác minh.`);
    return normalized;
  });
}

export function recommendSize({ profile, chart, variants = [], color = "" }) {
  if (!profile || !chart) return { status: "unavailable", recommendation: null, alternatives: [], reason: "Cần có hồ sơ số đo và bảng size của sản phẩm để tư vấn." };
  const expectedGender = String(profile.gender || "unisex").toLowerCase();
  const chartGender = String(chart.gender || "unisex").toLowerCase();
  if (chartGender !== "unisex" && expectedGender !== "unisex" && chartGender !== expectedGender) {
    return { status: "unavailable", recommendation: null, alternatives: [], reason: "Bảng size này dành cho mẫu giới tính khác." };
  }
  const measured = normalizeMeasurements(profile.measurements);
  const rows = parseRows(chart.rows);
  const bodyFields = Array.isArray(chart.fields) && chart.fields.length
    ? chart.fields.filter((field) => field.group === "body")
    : BODY_MEASUREMENT_FIELDS.map((key) => ({ key, unit: DEFAULT_UNITS[key] || "cm" }));
  const candidates = rows.map((row, index) => ({
    ...scoreSize(row, measured, bodyFields, chart.measurementType === "garment" ? "bodyFit" : "body"),
    order: index,
    chartSize: String(row.size),
    variantSize: String(row.variantSize || row.size)
  })).filter((candidate) => candidate.size);
  if (!candidates.length) return {
    status: "insufficient_data", recommendation: null, alternatives: [],
    reason: chart.measurementType === "garment"
      ? "Bảng có số đo thành phẩm nhưng cần bổ sung khoảng số đo cơ thể đã xác minh để đối chiếu. Bạn vẫn có thể xem bảng và chọn size thủ công."
      : "Hồ sơ chưa có số đo trùng với các thông số được cửa hàng cấu hình trong bảng này. Vui lòng bổ sung số đo phù hợp hoặc xem bảng để tự chọn."
  };
  const matching = candidates.filter((candidate) => candidate.fitWarnings.length === 0);
  if (!matching.length) {
    const nearest = candidates.slice().sort((a, b) => a.score - b.score || a.order - b.order)[0];
    return { status: "no_fit", recommendation: null, alternatives: [],
      reason: `Chưa có size nào bao phủ các số đo đã nhập. ${nearest.chartSize} là khoảng gần nhất nhưng vẫn có thể không vừa.`, fitWarnings: nearest.fitWarnings };
  }
  const available = (Array.isArray(variants) ? variants : []).filter((variant) =>
    String(variant.status || "active").toLowerCase() === "active" && Number(variant.stock || 0) > 0
    && (!String(color).trim() || normalizeLabel(variant.color) === normalizeLabel(color))
  );
  const withStock = matching.map((candidate) => ({
    ...candidate,
    variants: available.filter((variant) => normalizeLabel(variant.size) === normalizeLabel(candidate.variantSize))
  }));
  const preference = profile.fitPreference || "regular";
  const inStock = withStock.filter((candidate) => candidate.variants.length).sort((a, b) => preference === "slim"
    ? a.order - b.order || a.score - b.score
    : preference === "relaxed" ? b.order - a.order || a.score - b.score
      : a.score - b.score || a.order - b.order);
  if (!inStock.length) {
    const sizes = matching.map((candidate) => candidate.chartSize);
    return { status: "out_of_stock", recommendation: null, alternatives: [], matchedSizes: sizes,
      reason: `Size phù hợp (${sizes.join(", ")}) hiện không còn hàng${color ? ` ở màu ${color}` : ""}. Hệ thống không tự đề xuất size khác.` };
  }
  const toResult = (candidate) => ({ size: candidate.chartSize, variantSize: candidate.variantSize,
    variants: candidate.variants, stock: candidate.variants.reduce((total, variant) => total + Number(variant.stock || 0), 0) });
  const selected = inStock[0];
  const matchedLabels = selected.fields.map((field) => field.label || FIELD_LABELS[field.key] || field.key);
  return {
    status: "recommended", recommendation: toResult(selected), alternatives: inStock.slice(1, 3).map(toResult),
    reason: `Size ${selected.chartSize} khớp ${matchedLabels.join(", ")} đã nhập${profile.fitPreference && profile.fitPreference !== "regular" ? `; phong cách mặc ${fitPreferenceLabel(profile.fitPreference)} được giữ làm tham khảo` : ""}.`,
    matchedMeasurements: selected.fields.map((field) => field.key)
  };
}

export function parseRows(rows) {
  if (Array.isArray(rows)) return rows;
  if (typeof rows !== "string") return [];
  try {
    const parsed = JSON.parse(rows);
    return Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : [];
  } catch { return []; }
}

export function parseChartPayload(value) {
  const parsed = typeof value === "string" ? safeJson(value) : value;
  if (Array.isArray(parsed)) return { version: 1, fields: [], rows: parsed };
  if (parsed && Array.isArray(parsed.rows)) return { version: Number(parsed.version) || 2, fields: normalizeChartFieldsSafe(parsed.fields), rows: parsed.rows };
  return { version: 1, fields: [], rows: [] };
}

function normalizeRanges(source, allowedKeys, getLimit = (field) => LIMITS[field] || 10000) {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw inputError("Khoảng số đo phải là đối tượng hợp lệ.");
  const result = {};
  for (const field of allowedKeys) {
    const raw = source[field];
    if (raw == null || raw === "") continue;
    const min = Number(typeof raw === "object" ? raw.min : raw);
    const max = Number(typeof raw === "object" ? raw.max : raw);
    const limit = getLimit(field);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min || max > limit) throw inputError(`Khoảng số đo ${field} không hợp lệ.`);
    result[field] = { min: round(min), max: round(max) };
  }
  return result;
}

function normalizeGarmentValues(source, allowedKeys, getLimit = (field) => LIMITS[field] || 10000) {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw inputError("Số đo trang phục phải là đối tượng hợp lệ.");
  const result = {};
  for (const field of allowedKeys) {
    const raw = source[field];
    if (raw == null || raw === "") continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0 || value > getLimit(field)) throw inputError(`Số đo trang phục ${field} không hợp lệ.`);
    result[field] = round(value);
  }
  return result;
}

function scoreSize(row, measured, fieldDefinitions, basis) {
  const ranges = row?.[basis] || (basis === "bodyFit" ? row?.body : null);
  if (!ranges || typeof ranges !== "object") return null;
  const definitions = fieldDefinitions.filter((definition) => ranges[definition.key] && measured[definition.key] != null);
  if (!definitions.length) return null;
  let score = 0;
  const fitWarnings = [];
  for (const definition of definitions) {
    const field = definition.key;
    const value = convertProfileValue(measured[field], definition.unit || DEFAULT_UNITS[field] || "cm");
    const range = ranges[field];
    const min = Number(range.min), max = Number(range.max);
    if (value < min) fitWarnings.push({ field, direction: "may_be_loose", message: `${definition.label || FIELD_LABELS[field] || field} thấp hơn khoảng size ${row.size}; trang phục có thể rộng.` });
    else if (value > max) fitWarnings.push({ field, direction: "may_be_tight", message: `${definition.label || FIELD_LABELS[field] || field} cao hơn khoảng size ${row.size}; trang phục có thể chật.` });
    const span = Math.max(max - min, 1);
    const midpoint = (min + max) / 2;
    const distance = value < min ? min - value : value > max ? value - max : Math.abs(value - midpoint);
    score += distance / span;
  }
  return { size: String(row.size), fields: definitions, score, fitWarnings };
}

function convertProfileValue(raw, targetUnit) {
  const { number, unit } = readMeasurement(raw, targetUnit);
  if (unit === targetUnit) return number;
  const targetGroup = Object.values(UNIT_GROUPS).find((group) => Object.hasOwn(group, targetUnit));
  if (!targetGroup || !Object.hasOwn(targetGroup, unit)) return Number.NaN;
  return number * targetGroup[unit] / targetGroup[targetUnit];
}

function readMeasurement(raw, defaultUnit) {
  if (typeof raw === "object" && raw !== null) return { number: Number(raw.value), unit: normalizeUnit(raw.unit || defaultUnit) };
  return { number: Number(raw), unit: defaultUnit };
}

function normalizeUnit(value) {
  const unit = String(value || "cm").trim().toLowerCase();
  if (Object.values(UNIT_GROUPS).some((group) => Object.hasOwn(group, unit))) return unit;
  throw inputError(`Đơn vị “${unit}” chưa được hỗ trợ.`);
}
function unitLimit(field, unit) {
  if (!unit) return LIMITS[field] || 10000;
  if (unit === "mm") return 10000;
  if (unit === "m") return 10;
  if (unit === "in" || unit === "inch" || unit === "inches") return 400;
  if (unit === "g") return 350000;
  if (unit === "kg") return field === "weight" ? 350 : 10000;
  return LIMITS[field] || 10000;
}
function normalizeChartFieldsSafe(fields) { try { return normalizeChartFields(fields || []); } catch { return []; } }
function safeJson(value) { try { return JSON.parse(value); } catch { return null; } }
function round(value) { return Math.round(value * 10) / 10; }
function measurementError(field) { const error = new Error(`Số đo ${field} không hợp lệ.`); error.code = "SIZE_MEASUREMENT_INVALID"; error.statusCode = 400; return error; }
function normalizeLabel(value) { return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase(); }
function fitPreferenceLabel(value) { return ({ slim: "ôm dáng", relaxed: "rộng rãi", regular: "vừa vặn" })[value] || "vừa vặn"; }
function inputError(message) { const error = new Error(message); error.code = "SIZE_CHART_INVALID"; error.statusCode = 400; return error; }
