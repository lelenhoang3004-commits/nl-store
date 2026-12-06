export const SIZE_MEASUREMENT_FIELDS = Object.freeze([
  "height", "weight", "chest", "waist", "hip", "shoulder", "sleeve", "inseam", "footLength"
]);

const LIMITS = Object.freeze({ height: 250, weight: 350, chest: 250, waist: 250, hip: 250, shoulder: 100, sleeve: 150, inseam: 160, footLength: 45 });

export function normalizeMeasurements(value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const measurements = {};
  for (const field of SIZE_MEASUREMENT_FIELDS) {
    const raw = value[field];
    if (raw === "" || raw == null) continue;
    const number = Number(raw);
    if (!Number.isFinite(number) || number <= 0 || number > LIMITS[field]) {
      const error = new Error(`Số đo ${field} không hợp lệ.`);
      error.code = "SIZE_MEASUREMENT_INVALID";
      error.statusCode = 400;
      throw error;
    }
    measurements[field] = Math.round(number * 10) / 10;
  }
  return measurements;
}

export function normalizeChartRows(rows, measurementType) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50) {
    throw inputError("Bảng size cần có từ 1 đến 50 dòng kích thước.");
  }
  const seen = new Set();
  return rows.map((row) => {
    const size = String(row?.size || "").trim().slice(0, 32);
    if (!size) throw inputError("Mỗi dòng bảng size cần có tên kích thước.");
    const key = size.toLocaleLowerCase("vi");
    if (seen.has(key)) throw inputError(`Kích thước ${size} bị lặp trong bảng.`);
    seen.add(key);
    const normalized = { size };
    if (measurementType === "body") {
      normalized.body = normalizeRanges(row.body || row.measurements || {});
      if (!Object.keys(normalized.body).length) throw inputError(`Dòng ${size} cần ít nhất một khoảng số đo cơ thể.`);
    } else {
      normalized.garment = normalizeGarmentValues(row.garment || row.measurements || {});
      normalized.bodyFit = normalizeRanges(row.bodyFit || {});
      if (!Object.keys(normalized.garment).length) throw inputError(`Dòng ${size} cần ít nhất một số đo trang phục.`);
    }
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
  const measured = { ...normalizeMeasurements(profile.measurements), fitPreference: profile.fitPreference || "regular" };
  const rows = parseRows(chart.rows);
  const basis = chart.measurementType === "garment" ? "bodyFit" : "body";
  const candidates = rows.map((row, index) => ({ ...scoreSize(row, measured, basis), order: index })).filter((candidate) => candidate.size);
  if (!candidates.length) {
    return {
      status: "insufficient_data", recommendation: null, alternatives: [],
      reason: chart.measurementType === "garment"
        ? "Bảng này ghi số đo trang phục. Cần Admin bổ sung khoảng số đo cơ thể phù hợp cho từng size để hệ thống tư vấn chính xác."
        : "Số đo đã lưu chưa có trường tương ứng trong bảng size này. Vui lòng bổ sung số đo hoặc xem bảng size để tự chọn."
    };
  }
  const matching = candidates.filter((candidate) => candidate.fitWarnings.length === 0);
  if (!matching.length) {
    const nearest = candidates.slice().sort((a, b) => a.score - b.score || a.order - b.order)[0];
    return {
      status: "no_fit", recommendation: null, alternatives: [],
      reason: `Chưa có size nào bao phủ các số đo đã nhập. Size ${nearest.size} là khoảng gần nhất trong bảng nhưng vẫn có thể chật hoặc rộng.`,
      fitWarnings: nearest.fitWarnings
    };
  }
  const available = (Array.isArray(variants) ? variants : []).filter((variant) =>
    String(variant.status || "active").toLowerCase() === "active"
    && Number(variant.stock || 0) > 0
    && (!String(color).trim() || normalizeLabel(variant.color) === normalizeLabel(color))
  );
  const withStock = matching.map((candidate) => ({
    ...candidate,
    variants: available.filter((variant) => normalizeLabel(variant.size) === normalizeLabel(candidate.size))
  }));
  const preference = profile.fitPreference || "regular";
  const inStock = withStock.filter((candidate) => candidate.variants.length)
    .sort((a, b) => preference === "slim"
      ? a.order - b.order || a.score - b.score
      : preference === "relaxed"
        ? b.order - a.order || a.score - b.score
        : a.score - b.score || a.size.localeCompare(b.size, "vi", { numeric: true }));
  if (!inStock.length) {
    const sizes = matching.map((candidate) => candidate.size);
    return { status: "out_of_stock", recommendation: null, alternatives: [], matchedSizes: sizes, reason: `Size phù hợp (${sizes.join(", ")}) hiện không còn hàng${color ? ` ở màu ${color}` : ""}. Hệ thống không tự đề xuất size khác.` };
  }
  const selected = inStock[0];
  const matchedLabels = selected.fields.map((field) => FIELD_LABELS[field] || field);
  return {
    status: "recommended",
    recommendation: { size: selected.size, variants: selected.variants, stock: selected.variants.reduce((total, variant) => total + Number(variant.stock || 0), 0) },
    alternatives: inStock.slice(1, 3).map((candidate) => ({ size: candidate.size, variants: candidate.variants, stock: candidate.variants.reduce((total, variant) => total + Number(variant.stock || 0), 0) })),
    reason: `Size ${selected.size} khớp ${matchedLabels.join(", ")} đã nhập${profile.fitPreference && profile.fitPreference !== "regular" ? `; phong cách mặc ${fitPreferenceLabel(profile.fitPreference)} được giữ làm tham khảo` : ""}.`,
    matchedMeasurements: selected.fields
  };
}

export function parseRows(rows) {
  if (Array.isArray(rows)) return rows;
  if (typeof rows !== "string") return [];
  try { const parsed = JSON.parse(rows); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}

const FIELD_LABELS = Object.freeze({ height: "chiều cao", weight: "cân nặng", chest: "vòng ngực", waist: "vòng eo", hip: "vòng hông", shoulder: "rộng vai", sleeve: "dài tay", inseam: "dài chân", footLength: "dài bàn chân" });

function normalizeRanges(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw inputError("Khoảng số đo phải là đối tượng hợp lệ.");
  const result = {};
  for (const field of SIZE_MEASUREMENT_FIELDS) {
    const raw = source[field];
    if (raw == null || raw === "") continue;
    const min = Number(typeof raw === "object" ? raw.min : raw);
    const max = Number(typeof raw === "object" ? raw.max : raw);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min || max > LIMITS[field]) throw inputError(`Khoảng số đo ${field} không hợp lệ.`);
    result[field] = { min: Math.round(min * 10) / 10, max: Math.round(max * 10) / 10 };
  }
  return result;
}

function normalizeGarmentValues(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw inputError("Số đo trang phục phải là đối tượng hợp lệ.");
  const result = {};
  for (const field of SIZE_MEASUREMENT_FIELDS) {
    const raw = source[field];
    if (raw == null || raw === "") continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0 || value > LIMITS[field]) throw inputError(`Số đo trang phục ${field} không hợp lệ.`);
    result[field] = Math.round(value * 10) / 10;
  }
  return result;
}

function scoreSize(row, measured, basis) {
  const ranges = row?.[basis];
  if (!ranges || typeof ranges !== "object") return null;
  const fields = Object.keys(measured).filter((field) => ranges[field]);
  if (!fields.length) return null;
  let score = 0;
  const fitWarnings = [];
  for (const field of fields) {
    const value = measured[field];
    const range = ranges[field];
    if (value < Number(range.min)) fitWarnings.push({ field, direction: "may_be_loose", message: `${FIELD_LABELS[field] || field} thấp hơn khoảng size ${row.size}; trang phục có thể rộng.` });
    else if (value > Number(range.max)) fitWarnings.push({ field, direction: "may_be_tight", message: `${FIELD_LABELS[field] || field} cao hơn khoảng size ${row.size}; trang phục có thể chật.` });
    const span = Math.max(Number(range.max) - Number(range.min), 1);
    const midpoint = (Number(range.min) + Number(range.max)) / 2;
    const distance = value < Number(range.min) ? Number(range.min) - value : value > Number(range.max) ? value - Number(range.max) : Math.abs(value - midpoint);
    score += distance / span;
  }
  return { size: String(row.size), fields, score, fitWarnings };
}

function normalizeLabel(value) { return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase(); }
function fitPreferenceLabel(value) { return ({ slim: "ôm dáng", relaxed: "rộng rãi", regular: "vừa vặn" })[value] || "vừa vặn"; }
function inputError(message) { const error = new Error(message); error.code = "SIZE_CHART_INVALID"; error.statusCode = 400; return error; }
