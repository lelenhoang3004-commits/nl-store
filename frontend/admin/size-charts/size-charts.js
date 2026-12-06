import { apiClient } from "../services/api/index.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const FIELDS = Object.freeze([
  ["height", "Chiều cao", "cm", true], ["weight", "Cân nặng", "kg", true], ["chest", "Ngực", "cm", true],
  ["waist", "Eo", "cm", true], ["hip", "Hông", "cm", true], ["shoulder", "Vai", "cm", true],
  ["sleeve", "Dài tay", "cm", true], ["inseam", "Dài chân", "cm", true], ["footLength", "Bàn chân", "cm", true]
]);
const GARMENT_FIELDS = ["chest", "waist", "hip", "shoulder", "sleeve", "inseam", "footLength"];
const FIELD_LABELS = Object.fromEntries(FIELDS.map(([key, label]) => [key, label]));
let rootNode;
let charts = [];
let editingId = null;
let searchTimer = 0;

export function createSizeChartsPage() {
  return `<section class="admin-size-charts-page" data-size-charts-page>
    <header class="admin-size-hero"><div><span>PRODUCT FIT STUDIO</span><h1>Bảng kích thước</h1><p>Quản lý size theo sản phẩm, danh mục hoặc thương hiệu. Hệ thống chỉ tư vấn từ số liệu do cửa hàng nhập.</p></div><button type="button" data-size-new><i class="fa-solid fa-plus"></i> Tạo bảng size</button></header>
    <div class="admin-size-stats" data-size-stats><article><span>Bảng size</span><strong>—</strong><small>Tổng bảng đã lưu</small></article><article><span>Đang áp dụng</span><strong>—</strong><small>Sẵn sàng cho khách hàng</small></article><article><span>Sản phẩm chưa có bảng</span><strong>—</strong><small>Không có bảng kế thừa</small></article></div>
    <section class="admin-size-editor" data-size-editor hidden><div class="admin-size-editor-heading"><div><span>SIZE CHART DESIGNER</span><h2 data-editor-heading>Tạo bảng kích thước</h2><p>Nhập khoảng số đo bằng dạng “80-86”. Cân nặng dùng kg, số đo còn lại dùng cm.</p></div><button type="button" data-size-cancel aria-label="Đóng">×</button></div>
      <form data-size-form>
        <div class="admin-size-form-meta"><label><span>Áp dụng theo</span><select name="scopeType"><option value="product">Sản phẩm</option><option value="category">Danh mục</option><option value="brand">Thương hiệu</option></select></label><label><span>ID / tên thương hiệu</span><input name="scopeValue" list="admin-size-scope-options" required maxlength="191" placeholder="ID sản phẩm, ID danh mục hoặc thương hiệu"><datalist id="admin-size-scope-options"></datalist></label><label><span>Tên bảng size</span><input name="title" maxlength="160" required placeholder="Ví dụ: Áo nữ · Form regular"></label><label><span>Mẫu áp dụng</span><select name="gender"><option value="unisex">Chung</option><option value="female">Nữ</option><option value="male">Nam</option></select></label><label><span>Loại số đo</span><select name="measurementType"><option value="body">Số đo cơ thể</option><option value="garment">Số đo trang phục</option></select></label><label class="admin-size-unit-field"><span>Đơn vị</span><input name="unit" value="cm" readonly aria-label="Đơn vị bảng size"></label></div>
        <div class="admin-size-chart-hint" data-size-hint></div>
        <div class="admin-size-table-toolbar"><div><strong>Chi tiết theo kích thước</strong><small data-size-row-count>0 size</small></div><div><label class="admin-size-import">Nhập Excel / CSV<input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" data-size-import hidden></label><button type="button" data-size-export class="admin-size-secondary">Tải mẫu CSV</button><button type="button" data-size-add-row class="admin-size-secondary"><i class="fa-solid fa-plus"></i> Thêm size</button></div></div>
        <div class="admin-size-rows-wrap"><table class="admin-size-rows-table"><thead data-size-table-head></thead><tbody data-size-table-body></tbody></table></div>
        <div class="admin-size-form-footer"><span data-size-form-status role="status"></span><button type="submit" class="admin-size-save"><i class="fa-regular fa-floppy-disk"></i> Lưu bảng size</button></div>
      </form>
    </section>
    <section class="admin-size-directory"><div class="admin-size-directory-heading"><div><span>SIZE LIBRARY</span><h2>Thư viện bảng size</h2><p>Phạm vi sản phẩm ưu tiên hơn danh mục, danh mục ưu tiên hơn thương hiệu.</p></div></div><div class="admin-size-filters"><label><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="Tìm tên bảng, ID hoặc phạm vi..." data-size-search></label><select data-size-status aria-label="Lọc trạng thái"><option value="">Tất cả trạng thái</option><option value="active">Đang áp dụng</option><option value="inactive">Đang tắt</option></select><button type="button" data-size-filter>Lọc</button></div><div class="admin-size-list" data-size-list><div class="admin-size-loading">Đang tải thư viện bảng size…</div></div><p class="admin-size-count" data-size-count></p></section>
  </section>`;
}

export function initSizeChartsPage(root) {
  const isPageRoot = root.matches?.("[data-size-charts-page]");
  rootNode = isPageRoot ? root : root.querySelector("[data-size-charts-page]") ? root : root.querySelector("#admin-main") || root;
  if (!isPageRoot && !rootNode.querySelector("[data-size-charts-page]")) rootNode.innerHTML = createSizeChartsPage();
  const page = isPageRoot ? root : rootNode.querySelector("[data-size-charts-page]");
  page.querySelector("[data-size-new]").addEventListener("click", () => openEditor());
  page.querySelector("[data-size-cancel]").addEventListener("click", closeEditor);
  page.querySelector("[data-size-add-row]").addEventListener("click", () => addRow());
  page.querySelector("[data-size-form]").addEventListener("submit", saveChart);
  page.querySelector("[name=measurementType]").addEventListener("change", () => { updateEditorMode(); renderRows(readRowsFromDom()); });
  page.querySelector("[name=scopeType]").addEventListener("change", updateScopePlaceholder);
  page.querySelector("[data-size-list]").addEventListener("click", onListClick);
  page.querySelector("[data-size-filter]").addEventListener("click", () => void loadCharts());
  page.querySelector("[data-size-status]").addEventListener("change", () => void loadCharts());
  page.querySelector("[data-size-search]").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => void loadCharts(), 260); });
  page.querySelector("[data-size-export]").addEventListener("click", exportCsv);
  page.querySelector("[data-size-import]").addEventListener("change", importSizeChartFile);
  page.querySelector("[data-size-table-body]").addEventListener("click", (event) => {
    const remove = event.target.closest("[data-size-remove-row]");
    if (remove) { remove.closest("tr")?.remove(); updateRowCount(); }
  });
  updateEditorMode();
  void loadScopeOptions();
  void loadCharts();
  return () => { clearTimeout(searchTimer); };
}

async function loadCharts() {
  const list = rootNode?.querySelector("[data-size-list]");
  if (!list) return;
  try {
    const query = new URLSearchParams({ limit: "200", search: rootNode.querySelector("[data-size-search]").value.trim(), status: rootNode.querySelector("[data-size-status]").value });
    const response = await apiClient.get(`/admin/products/size-charts?${query}`);
    const data = response.data || {};
    charts = data.items || [];
    renderStats(data.stats || {});
    renderList();
  } catch (error) {
    list.innerHTML = `<div class="admin-size-error">${escapeHtml(error.message || "Không thể tải thư viện bảng size.")} <button type="button" data-size-retry>Thử lại</button></div>`;
    list.querySelector("[data-size-retry]")?.addEventListener("click", () => void loadCharts());
  }
}

function renderStats(stats) {
  const cards = rootNode.querySelectorAll("[data-size-stats] article");
  [stats.totalCharts || 0, stats.activeCharts || 0, stats.productsWithoutChart || 0].forEach((value, index) => { if (cards[index]) cards[index].querySelector("strong").textContent = Number(value).toLocaleString("vi-VN"); });
}

function renderList() {
  const target = rootNode.querySelector("[data-size-list]");
  if (!charts.length) { target.innerHTML = `<div class="admin-size-empty"><i class="fa-solid fa-ruler-combined"></i><strong>Chưa có bảng size phù hợp</strong><p>Tạo bảng cho một sản phẩm, danh mục hoặc thương hiệu để bắt đầu.</p><button type="button" data-empty-create>Tạo bảng size</button></div>`; target.querySelector("[data-empty-create]")?.addEventListener("click", () => openEditor()); }
  else target.innerHTML = `<div class="admin-size-chart-grid">${charts.map((chart) => `<article class="admin-size-chart-card"><div class="admin-size-card-top"><span class="admin-size-scope-badge">${scopeLabel(chart.scopeType)}</span><span class="admin-size-status ${chart.status === "active" ? "is-active" : ""}">${chart.status === "active" ? "Đang áp dụng" : "Đang tắt"}</span></div><h3>${escapeHtml(chart.title)}</h3><p>${escapeHtml(scopeName(chart))}</p><div class="admin-size-card-meta"><span>${genderLabel(chart.gender)}</span><span>${chart.measurementType === "body" ? "Số đo cơ thể" : "Số đo trang phục"}</span><span>${Array.isArray(chart.rows) ? chart.rows.length : 0} size</span></div><div class="admin-size-chip-row">${(Array.isArray(chart.rows) ? chart.rows : []).slice(0, 8).map((row) => `<span>${escapeHtml(row.size)}</span>`).join("")}</div><div class="admin-size-card-actions"><button type="button" data-size-preview="${Number(chart.id)}"><i class="fa-regular fa-eye"></i> Xem trước</button><button type="button" data-size-edit="${Number(chart.id)}"><i class="fa-regular fa-pen-to-square"></i> Sửa</button><button type="button" data-size-clone="${Number(chart.id)}"><i class="fa-regular fa-copy"></i> Sao chép</button><button type="button" class="${chart.status === "active" ? "is-danger" : "is-enable"}" data-size-toggle="${Number(chart.id)}" data-status="${chart.status === "active" ? "inactive" : "active"}">${chart.status === "active" ? "Tắt" : "Bật"}</button></div></article>`).join("")}</div>`;
  rootNode.querySelector("[data-size-count]").textContent = `Hiển thị ${charts.length.toLocaleString("vi-VN")} bảng size · tối đa 200 kết quả mỗi lần`;
}

function openEditor(chart = null, clone = false) {
  const editor = rootNode.querySelector("[data-size-editor]");
  const form = rootNode.querySelector("[data-size-form]");
  editingId = chart && !clone ? Number(chart.id) : null;
  form.reset();
  form.elements.scopeType.value = chart?.scopeType || "product";
  form.elements.scopeValue.value = clone ? "" : chart?.scopeValue || "";
  form.elements.title.value = chart ? `${chart.title}${clone ? " · Bản sao" : ""}` : "";
  form.elements.gender.value = chart?.gender || "unisex";
  form.elements.measurementType.value = chart?.measurementType || "body";
  form.elements.unit.value = chart?.unit || "cm";
  rootNode.querySelector("[data-editor-heading]").textContent = clone ? "Sao chép bảng kích thước" : editingId ? "Chỉnh sửa bảng kích thước" : "Tạo bảng kích thước";
  rootNode.querySelector("[data-size-form-status]").textContent = clone ? "Chọn phạm vi mới trước khi lưu bản sao." : "";
  renderRows(chart?.rows || [{ size: "S" }, { size: "M" }, { size: "L" }]);
  updateScopePlaceholder();
  updateEditorMode();
  editor.hidden = false;
  editor.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeEditor() { rootNode.querySelector("[data-size-editor]").hidden = true; editingId = null; }

async function saveChart(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("[type=submit]");
  const status = rootNode.querySelector("[data-size-form-status]");
  const payload = {
    scopeType: form.elements.scopeType.value, scopeValue: form.elements.scopeValue.value.trim(),
    title: form.elements.title.value.trim(), gender: form.elements.gender.value,
    measurementType: form.elements.measurementType.value, unit: form.elements.unit.value, status: "active", rows: collectRows()
  };
  button.disabled = true; status.textContent = "Đang lưu bảng size…";
  try {
    await (editingId
      ? apiClient.patch(`/admin/products/size-charts/${editingId}`, payload)
      : apiClient.post("/admin/products/size-charts", payload));
    notifySuccess(editingId ? "Đã cập nhật bảng size." : "Đã tạo bảng size.");
    closeEditor();
    await loadCharts();
  } catch (error) { status.textContent = error.message || "Không thể lưu bảng size."; }
  finally { button.disabled = false; }
}

async function onListClick(event) {
  const preview = event.target.closest("[data-size-preview]");
  const edit = event.target.closest("[data-size-edit]");
  const clone = event.target.closest("[data-size-clone]");
  const toggle = event.target.closest("[data-size-toggle]");
  const action = preview || edit || clone || toggle;
  const chart = charts.find((item) => Number(item.id) === Number(action?.dataset.sizePreview || action?.dataset.sizeEdit || action?.dataset.sizeClone || action?.dataset.sizeToggle));
  if (!chart) return;
  if (preview) return openPreview(chart);
  if (edit) return openEditor(chart);
  if (clone) return openEditor(chart, true);
  if (toggle) {
    toggle.disabled = true;
    try { await apiClient.patch(`/admin/products/size-charts/${chart.id}/status`, { status: toggle.dataset.status }); await loadCharts(); }
    catch (error) { notifyError(error.message || "Không cập nhật được trạng thái bảng size."); }
    finally { toggle.disabled = false; }
  }
}

function openPreview(chart) {
  document.querySelector("[data-admin-size-preview]")?.remove();
  const preview = document.createElement("div");
  preview.className = "admin-size-preview-backdrop";
  preview.dataset.adminSizePreview = "";
  const fields = [...new Set((chart.rows || []).flatMap((row) => Object.keys(chart.measurementType === "body" ? row.body || {} : row.garment || {})))];
  const rows = (chart.rows || []).map((row) => `<tr><th>${escapeHtml(row.size)}</th>${fields.map((field) => `<td>${previewValue(chart.measurementType === "body" ? row.body?.[field] : row.garment?.[field], chart.measurementType)}</td>`).join("")}</tr>`).join("");
  preview.innerHTML = `<section class="admin-size-preview" role="dialog" aria-modal="true" aria-labelledby="admin-size-preview-title"><header><div><span>XEM TRƯỚC PHÍA KHÁCH HÀNG</span><h2 id="admin-size-preview-title">${escapeHtml(chart.title)}</h2><p>${genderLabel(chart.gender)} · ${chart.measurementType === "body" ? "Số đo cơ thể" : "Số đo trang phục"} · ${escapeHtml(chart.unit || "cm")}</p></div><button type="button" data-size-preview-close aria-label="Đóng">×</button></header><div class="admin-size-preview-content"><div class="admin-size-preview-note">${chart.measurementType === "body" ? "Khoảng số đo cơ thể cửa hàng đã xác minh cho từng size." : "Bảng số đo thành phẩm. Hệ thống chỉ tư vấn size khi có khoảng số đo cơ thể phù hợp được cấu hình."}</div>${fields.length ? `<div class="admin-size-preview-table-wrap"><table><thead><tr><th>Size</th>${fields.map((field) => `<th>${FIELD_LABELS[field] || escapeHtml(field)} <small>${field === "weight" ? "kg" : escapeHtml(chart.unit || "cm")}</small></th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>` : `<p>Bảng chưa có số liệu để xem trước.</p>`}</div><footer><small>Kết quả tư vấn mang tính tham khảo.</small><button type="button" data-size-preview-close>Đóng</button></footer></section>`;
  document.body.append(preview);
  const close = () => preview.remove();
  preview.addEventListener("click", (event) => { if (event.target === preview || event.target.closest("[data-size-preview-close]")) close(); });
  preview.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
  preview.querySelector("[data-size-preview-close]")?.focus();
}

function previewValue(value, type) {
  if (value == null) return "—";
  if (typeof value === "object" && value.min != null && value.max != null) return `${escapeHtml(value.min)}–${escapeHtml(value.max)}`;
  return type === "garment" ? escapeHtml(value) : "—";
}

function updateEditorMode() {
  const type = rootNode.querySelector("[name=measurementType]")?.value || "body";
  const hint = rootNode.querySelector("[data-size-hint]");
  if (hint) hint.innerHTML = type === "body"
    ? `<i class="fa-solid fa-circle-info"></i> Nhập khoảng số đo cơ thể phù hợp với size, ví dụ 84-90. Chỉ các trường có số liệu mới được dùng để tư vấn.`
    : `<i class="fa-solid fa-circle-info"></i> Nhập số đo trang phục hoàn thiện và khoảng số đo cơ thể có thể mặc vừa (dạng 84-90). Nếu thiếu khoảng cơ thể, khách vẫn xem bảng nhưng hệ thống không đoán size.`;
  const head = rootNode.querySelector("[data-size-table-head]");
  if (head) head.innerHTML = type === "body" ? `<tr><th>Size</th>${FIELDS.map(([, label, unit]) => `<th>${label}<small>${unit} · min–max</small></th>`).join("")}<th></th></tr>`
    : `<tr><th>Size</th>${FIELDS.map(([, label, unit]) => `<th>Cơ thể · ${label}<small>${unit} · min–max</small></th>`).join("")}${GARMENT_FIELDS.map((field) => `<th>Trang phục · ${FIELD_LABELS[field]}<small>cm</small></th>`).join("")}<th></th></tr>`;
}

function renderRows(rows = []) {
  const body = rootNode.querySelector("[data-size-table-body]");
  const type = rootNode.querySelector("[name=measurementType]").value;
  body.innerHTML = rows.map((row = {}) => `<tr><td><input data-size-row-name value="${escapeAttr(row.size || "")}" placeholder="M" maxlength="32" required></td>${FIELDS.map(([key]) => `<td><input data-size-range="${key}" value="${escapeAttr(formatRange(row.body?.[key] ?? row.bodyFit?.[key] ?? row.measurements?.[key]))}" placeholder="${key === "weight" ? "50-60" : "80-88"}" inputmode="decimal" aria-label="${FIELD_LABELS[key]} min-max"></td>`).join("")}${type === "garment" ? GARMENT_FIELDS.map((key) => `<td><input data-size-garment="${key}" value="${escapeAttr(row.garment?.[key] ?? "")}" placeholder="96" inputmode="decimal" aria-label="Số đo trang phục ${FIELD_LABELS[key]}"></td>`).join("") : ""}<td><button type="button" data-size-remove-row aria-label="Xóa dòng">×</button></td></tr>`).join("");
  updateRowCount();
}

function addRow() { const rows = readRowsFromDom(); rows.push({ size: "" }); renderRows(rows); rootNode.querySelector("[data-size-table-body] tr:last-child [data-size-row-name]")?.focus(); }
function updateRowCount() { const count = rootNode.querySelectorAll("[data-size-table-body] tr").length; rootNode.querySelector("[data-size-row-count]").textContent = `${count} size`; }

function readRowsFromDom() {
  const type = rootNode.querySelector("[name=measurementType]").value;
  return [...rootNode.querySelectorAll("[data-size-table-body] tr")].map((row) => {
    const size = row.querySelector("[data-size-row-name]").value;
    const bodyFit = Object.fromEntries([...row.querySelectorAll("[data-size-range]")].map((input) => [input.dataset.sizeRange, parseRange(input.value)]).filter(([, value]) => value));
    const garment = Object.fromEntries([...row.querySelectorAll("[data-size-garment]")].map((input) => [input.dataset.sizeGarment, input.value.trim()]).filter(([, value]) => value));
    return type === "body" ? { size, body: bodyFit } : { size, bodyFit, garment };
  });
}

function collectRows() { return readRowsFromDom(); }

function parseRange(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const match = raw.match(/^\s*(\d+(?:[.,]\d+)?)\s*(?:-|–|—|\.\.\.)\s*(\d+(?:[.,]\d+)?)\s*$/);
  if (match) return { min: Number(match[1].replace(",", ".")), max: Number(match[2].replace(",", ".")) };
  const single = Number(raw.replace(",", "."));
  return Number.isFinite(single) && single > 0 ? { min: single, max: single } : null;
}

function formatRange(range) { if (range == null) return ""; if (typeof range === "object") return `${range.min}-${range.max}`; return String(range); }

async function loadScopeOptions() {
  const options = rootNode.querySelector("#admin-size-scope-options");
  try {
    const [products, categories] = await Promise.all([
      apiClient.get("/admin/products?limit=200"), apiClient.get("/admin/categories?limit=200")
    ]);
    const productItems = products.data?.items || products.data?.products || [];
    const categoryItems = categories.data?.items || categories.data?.categories || [];
    options.innerHTML = [...productItems.map((item) => `<option value="${Number(item.id)}">Sản phẩm · ${escapeHtml(item.name)}</option>`), ...categoryItems.map((item) => `<option value="${Number(item.id)}">Danh mục · ${escapeHtml(item.name)}</option>`)].join("");
  } catch { options.innerHTML = ""; }
}

function updateScopePlaceholder() {
  const type = rootNode.querySelector("[name=scopeType]").value;
  const input = rootNode.querySelector("[name=scopeValue]");
  input.placeholder = type === "product" ? "ID sản phẩm (chọn gợi ý nếu có)" : type === "category" ? "ID danh mục (chọn gợi ý nếu có)" : "Tên thương hiệu khớp với catalog";
  rootNode.querySelector("[data-size-scope-options]");
}

async function importSizeChartFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error("Tệp Excel/CSV không vượt quá 2 MB.");
    const isXlsx = file.name.toLowerCase().endsWith(".xlsx");
    const text = isXlsx ? await xlsxToCsv(file) : await file.text();
    const rows = parseCsv(text);
    if (!rows.length) throw new Error("Tệp không có dòng size hợp lệ.");
    if (rows.length > 50) throw new Error("Mỗi bảng tối đa 50 size.");
    renderRows(rows);
    rootNode.querySelector("[data-size-form-status]").textContent = `Đã đọc ${rows.length} dòng từ ${file.name}. Kiểm tra lại rồi nhấn Lưu bảng size.`;
  } catch (error) { notifyError(error.message || "Không đọc được tệp Excel/CSV."); }
  finally { event.target.value = ""; }
}

async function xlsxToCsv(file) {
  if (typeof DecompressionStream !== "function") throw new Error("Trình duyệt chưa hỗ trợ đọc XLSX trực tiếp. Hãy lưu bảng tính thành CSV UTF-8 rồi nhập lại.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = readZipDirectory(bytes);
  const readEntry = async (path) => {
    const entry = entries.get(path);
    if (!entry) return "";
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const localOffset = entry.localOffset;
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("Tệp XLSX bị lỗi cấu trúc.");
    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const compressed = bytes.subarray(start, start + entry.compressedSize);
    let content;
    if (entry.method === 0) content = compressed;
    else if (entry.method === 8) {
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      content = new Uint8Array(await new Response(stream).arrayBuffer());
    } else throw new Error("Tệp XLSX dùng kiểu nén chưa hỗ trợ.");
    if (content.byteLength > 8 * 1024 * 1024) throw new Error("Dữ liệu trong tệp Excel vượt quá giới hạn an toàn.");
    return new TextDecoder("utf-8").decode(content);
  };

  const workbookXml = await readEntry("xl/workbook.xml");
  const relationshipsXml = await readEntry("xl/_rels/workbook.xml.rels");
  if (!workbookXml || !relationshipsXml) throw new Error("Không tìm thấy cấu trúc bảng tính trong tệp XLSX.");
  const workbook = parseXml(workbookXml);
  const relationships = parseXml(relationshipsXml);
  const firstSheet = workbook.getElementsByTagName("sheet")[0];
  const relationshipId = firstSheet?.getAttribute("r:id") || firstSheet?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  const relationship = [...relationships.getElementsByTagName("Relationship")].find((item) => item.getAttribute("Id") === relationshipId);
  if (!relationship) throw new Error("Không xác định được trang tính đầu tiên trong Excel.");
  const sheetPath = resolveWorkbookTarget(relationship.getAttribute("Target"));
  const sheet = parseXml(await readEntry(sheetPath));
  const sharedStringsXml = await readEntry("xl/sharedStrings.xml");
  const sharedStrings = sharedStringsXml
    ? [...parseXml(sharedStringsXml).getElementsByTagName("si")].map((item) => [...item.getElementsByTagName("t")].map((text) => text.textContent || "").join(""))
    : [];
  const matrix = [...sheet.getElementsByTagName("row")].map((row) => {
    const cells = [];
    for (const cell of row.getElementsByTagName("c")) {
      const reference = cell.getAttribute("r") || "";
      const column = reference.match(/^[A-Z]+/i)?.[0];
      if (!column) continue;
      const index = columnLettersToIndex(column);
      const type = cell.getAttribute("t");
      const value = type === "inlineStr"
        ? [...cell.getElementsByTagName("t")].map((text) => text.textContent || "").join("")
        : cell.getElementsByTagName("v")[0]?.textContent || "";
      cells[index] = type === "s" ? sharedStrings[Number(value)] || "" : value;
    }
    return cells;
  });
  return matrix.map((row) => row.map(csvEscape).join(",")).join("\r\n");
}

function readZipDirectory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let endOffset = -1;
  for (let cursor = bytes.length - 22; cursor >= Math.max(0, bytes.length - 65557); cursor -= 1) {
    if (view.getUint32(cursor, true) === 0x06054b50) { endOffset = cursor; break; }
  }
  if (endOffset < 0) throw new Error("Tệp XLSX không phải tệp ZIP hợp lệ.");
  const count = view.getUint16(endOffset + 10, true);
  let cursor = view.getUint32(endOffset + 16, true);
  const entries = new Map();
  const decoder = new TextDecoder("utf-8");
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("Không đọc được danh mục nội dung XLSX.");
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    const uncompressedSize = view.getUint32(cursor + 24, true);
    if (uncompressedSize > 8 * 1024 * 1024) throw new Error("Tệp XLSX có thành phần vượt quá giới hạn an toàn.");
    entries.set(name, { method, compressedSize, localOffset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function parseXml(source) {
  const document = new DOMParser().parseFromString(source, "application/xml");
  if (document.querySelector("parsererror")) throw new Error("Một trang tính trong tệp XLSX không đọc được.");
  return document;
}

function resolveWorkbookTarget(target) {
  const parts = String(target || "").startsWith("/") ? [] : ["xl"];
  for (const part of String(target || "").replace(/^\//, "").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

function columnLettersToIndex(value) {
  let index = 0;
  for (const character of String(value).toUpperCase()) index = index * 26 + character.charCodeAt(0) - 64;
  return index - 1;
}

function csvEscape(value) { return `"${String(value ?? "").replace(/"/g, '""')}"`; }

function parseCsv(text) {
  const [headerLine, ...lines] = String(text).replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (!headerLine || !lines.length) return [];
  const headers = parseCsvLine(headerLine).map((value) => value.trim());
  return lines.map((line) => {
    const values = parseCsvLine(line);
    const record = Object.fromEntries(headers.map((key, index) => [key, values[index] || ""]));
    const body = Object.fromEntries(FIELDS.map(([key]) => [key, parseRange(record[`body_${key}`])]).filter(([, value]) => value));
    const bodyFit = Object.fromEntries(FIELDS.map(([key]) => [key, parseRange(record[`fit_${key}`])]).filter(([, value]) => value));
    const garment = Object.fromEntries(GARMENT_FIELDS.map((key) => [key, record[`garment_${key}`]]).filter(([, value]) => value));
    return { size: record.size, body: Object.keys(body).length ? body : undefined, bodyFit, garment };
  }).filter((row) => row.size);
}

function parseCsvLine(line) {
  const cells = []; let value = ""; let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && line[index + 1] === '"' && quoted) { value += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { cells.push(value); value = ""; }
    else value += char;
  }
  cells.push(value); return cells;
}

function exportCsv() {
  const type = rootNode.querySelector("[name=measurementType]").value;
  const columns = ["size", ...FIELDS.map(([key]) => `${type === "body" ? "body" : "fit"}_${key}`), ...(type === "garment" ? GARMENT_FIELDS.map((key) => `garment_${key}`) : [])];
  const rows = readRowsFromDom().map((row) => columns.map((column) => column === "size" ? row.size : column.startsWith("garment_") ? row.garment[column.slice(8)] || "" : formatRange(type === "body" ? row.body?.[column.slice(5)] : row.bodyFit?.[column.slice(4)]) || ""));
  if (!rows.length) rows.push(columns.map((column) => column === "size" ? "S" : ""));
  const csv = [columns, ...rows].map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" })); link.download = "nl-size-chart-template.csv"; link.click(); URL.revokeObjectURL(link.href);
}

function scopeLabel(type) { return ({ product: "Sản phẩm", category: "Danh mục", brand: "Thương hiệu" })[type] || "Phạm vi"; }
function scopeName(chart) { return chart.scopeType === "product" ? `Sản phẩm #${chart.scopeValue}${chart.productName ? ` · ${chart.productName}` : ""}` : chart.scopeType === "category" ? `Danh mục #${chart.scopeValue}${chart.categoryName ? ` · ${chart.categoryName}` : ""}` : `Thương hiệu · ${chart.scopeValue}`; }
function genderLabel(value) { return ({ male: "Nam", female: "Nữ", unisex: "Chung" })[value] || "Chung"; }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
function escapeAttr(value) { return escapeHtml(value); }
