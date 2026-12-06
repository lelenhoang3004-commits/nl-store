import { apiClient } from "../services/api/index.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const FIELD_DEFS = Object.freeze([
  { key: "height", label: "Chiều cao", unit: "cm", group: "body" }, { key: "weight", label: "Cân nặng", unit: "kg", group: "body" },
  { key: "chest", label: "Vòng ngực", unit: "cm", group: "body" }, { key: "waist", label: "Vòng eo", unit: "cm", group: "body" },
  { key: "hip", label: "Vòng hông", unit: "cm", group: "body" }, { key: "shoulder", label: "Rộng vai", unit: "cm", group: "body" },
  { key: "sleeve", label: "Dài tay", unit: "cm", group: "body" }, { key: "inseam", label: "Dài chân", unit: "cm", group: "body" },
  { key: "footLength", label: "Dài bàn chân", unit: "cm", group: "body" }, { key: "wristCircumference", label: "Chu vi cổ tay", unit: "cm", group: "body" },
  { key: "headCircumference", label: "Vòng đầu", unit: "cm", group: "body" }, { key: "chainLength", label: "Chiều dài dây chuyền", unit: "cm", group: "body" },
  { key: "bodyLength", label: "Chiều dài áo", unit: "cm", group: "garment" }, { key: "chestWidth", label: "Ngang ngực áo", unit: "cm", group: "garment" },
  { key: "shoulderWidth", label: "Rộng vai áo", unit: "cm", group: "garment" }, { key: "sleeveLength", label: "Dài tay áo", unit: "cm", group: "garment" },
  { key: "waist", label: "Vòng eo thành phẩm", unit: "cm", group: "garment" }, { key: "hip", label: "Vòng hông thành phẩm", unit: "cm", group: "garment" },
  { key: "inseamLength", label: "Dài ống quần", unit: "cm", group: "garment" }, { key: "footLength", label: "Dài bàn chân", unit: "cm", group: "garment" },
  { key: "caseDiameter", label: "Đường kính mặt đồng hồ", unit: "mm", group: "garment" }, { key: "strapLength", label: "Dài dây đồng hồ", unit: "mm", group: "garment" },
  { key: "necklaceLength", label: "Dài dây chuyền", unit: "cm", group: "garment" }, { key: "hatCircumference", label: "Vòng mũ", unit: "cm", group: "garment" }
]);
const FIELD_LABELS = Object.fromEntries(FIELD_DEFS.map((field) => [`${field.group}:${field.key}`, field.label]));
let selectedFields = FIELD_DEFS.map((field) => ({ ...field }));
let customFields = [];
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
        <div class="admin-size-form-meta"><label><span>Áp dụng theo</span><select name="scopeType"><option value="product">Sản phẩm</option><option value="category">Danh mục</option><option value="brand">Thương hiệu</option></select></label><label><span>ID / tên thương hiệu</span><input name="scopeValue" list="admin-size-scope-options" required maxlength="191" placeholder="ID sản phẩm, ID danh mục hoặc thương hiệu"><datalist id="admin-size-scope-options"></datalist></label><label><span>Tên bảng size</span><input name="title" maxlength="160" required placeholder="Ví dụ: Áo nữ · Form regular"></label><label><span>Mẫu áp dụng</span><select name="gender"><option value="unisex">Chung</option><option value="female">Nữ</option><option value="male">Nam</option></select></label><label><span>Ưu tiên tư vấn</span><select name="measurementType"><option value="body">Số đo cơ thể</option><option value="garment">Số đo thành phẩm</option></select></label><label class="admin-size-unit-field"><span>Đơn vị mặc định</span><select name="unit"><option value="cm">cm</option><option value="mm">mm</option><option value="in">in</option><option value="m">m</option><option value="kg">kg</option></select></label></div>
        <div class="admin-size-chart-hint" data-size-hint></div>
        <section class="admin-size-field-config"><div><strong>Thông số trong bảng</strong><small>Chọn số đo cơ thể để tư vấn; số đo thành phẩm chỉ để khách đối chiếu.</small></div><div class="admin-size-field-groups"><fieldset><legend>Số đo cơ thể</legend><div data-size-body-fields></div></fieldset><fieldset><legend>Số đo thành phẩm</legend><div data-size-garment-fields></div></fieldset></div><div class="admin-size-custom-field"><label>Tên thông số mới<input data-custom-label maxlength="60" placeholder="Ví dụ: Vòng bắp tay"></label><label>Mã<input data-custom-key maxlength="40" placeholder="armCircumference"></label><label>Nhóm<select data-custom-group><option value="body">Cơ thể</option><option value="garment">Thành phẩm</option></select></label><label>Đơn vị<select data-custom-unit><option value="cm">cm</option><option value="mm">mm</option><option value="in">in</option><option value="m">m</option><option value="kg">kg</option></select></label><button type="button" data-size-add-field class="admin-size-secondary"><i class="fa-solid fa-plus"></i> Thêm thông số</button></div></section>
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
  page.querySelector("[data-size-add-field]").addEventListener("click", addCustomField);
  page.querySelector("[data-size-body-fields]").addEventListener("change", onFieldSelectionChange);
  page.querySelector("[data-size-garment-fields]").addEventListener("change", onFieldSelectionChange);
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
  renderFieldSelectors();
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
  customFields = (chart?.fields || []).filter((field) => !FIELD_DEFS.some((item) => item.group === field.group && item.key === field.key));
  selectedFields = chart?.fields?.length ? chart.fields.map((field) => ({ ...field })) : inferLegacyFields(chart);
  if (!selectedFields.length) selectedFields = FIELD_DEFS.map((field) => ({ ...field }));
  renderFieldSelectors();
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
    measurementType: form.elements.measurementType.value, unit: form.elements.unit.value, fields: selectedFields, status: "active", rows: collectRows()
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
  const fields = chart.fields?.length ? chart.fields : inferLegacyFields(chart);
  const rows = (chart.rows || []).map((row) => `<tr><th>${escapeHtml(row.size)}${row.variantSize ? `<small>→ ${escapeHtml(row.variantSize)}</small>` : ""}</th>${fields.map((field) => `<td>${previewValue(field.group === "body" ? row.body?.[field.key] ?? row.bodyFit?.[field.key] : row.garment?.[field.key], field.group === "body" ? "body" : "garment")}</td>`).join("")}</tr>`).join("");
  preview.innerHTML = `<section class="admin-size-preview" role="dialog" aria-modal="true" aria-labelledby="admin-size-preview-title"><header><div><span>XEM TRƯỚC PHÍA KHÁCH HÀNG</span><h2 id="admin-size-preview-title">${escapeHtml(chart.title)}</h2><p>${genderLabel(chart.gender)} · Có thể xem đồng thời số đo cơ thể và thành phẩm</p></div><button type="button" data-size-preview-close aria-label="Đóng">×</button></header><div class="admin-size-preview-content"><div class="admin-size-preview-note">Số đo thành phẩm để khách đối chiếu; chỉ khoảng cơ thể đã xác minh mới được dùng để đề xuất size.</div>${fields.length ? `<div class="admin-size-preview-table-wrap"><table><thead><tr><th>Size</th>${fields.map((field) => `<th>${escapeHtml(field.label || field.key)} <small>${escapeHtml(field.unit || "cm")}</small></th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>` : `<p>Bảng chưa có số liệu để xem trước.</p>`}</div><footer><small>Kết quả tư vấn mang tính tham khảo.</small><button type="button" data-size-preview-close>Đóng</button></footer></section>`;
  document.body.append(preview);
  const close = () => preview.remove();
  preview.addEventListener("click", (event) => { if (event.target === preview || event.target.closest("[data-size-preview-close]")) close(); });
  preview.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
  preview.querySelector("[data-size-preview-close]")?.focus();
}

function renderFieldSelectors() {
  if (!rootNode) return;
  const unitOptions = (field) => (field.key === "weight" && field.group === "body" ? ["kg", "g"] : ["cm", "mm", "m", "in"]).map((unit) => `<option value="${unit}" ${field.unit === unit ? "selected" : ""}>${unit}</option>`).join("");
  const renderGroup = (group) => [...FIELD_DEFS.filter((field) => field.group === group), ...customFields.filter((field) => field.group === group)]
    .map((field) => `<label class="admin-size-field-choice"><input type="checkbox" data-field-key="${escapeAttr(field.key)}" data-field-group="${group}" ${selectedFields.some((item) => item.key === field.key && item.group === group) ? "checked" : ""}><span>${escapeHtml(field.label)}</span><select data-field-unit data-field-key="${escapeAttr(field.key)}" data-field-group="${group}" aria-label="Đơn vị ${escapeAttr(field.label)}">${unitOptions(field)}</select></label>`).join("");
  rootNode.querySelector("[data-size-body-fields]").innerHTML = renderGroup("body");
  rootNode.querySelector("[data-size-garment-fields]").innerHTML = renderGroup("garment");
}

function onFieldSelectionChange(event) {
  const rows = readRowsFromDom();
  const unitControl = event.target.closest("[data-field-unit]");
  if (unitControl) {
    const field = [...FIELD_DEFS, ...customFields].find((item) => item.key === unitControl.dataset.fieldKey && item.group === unitControl.dataset.fieldGroup);
    if (field) field.unit = unitControl.value;
  }
  const selected = [...rootNode.querySelectorAll("[data-field-key]:checked")].map((input) =>
    [...FIELD_DEFS, ...customFields].find((field) => field.key === input.dataset.fieldKey && field.group === input.dataset.fieldGroup)
  ).filter(Boolean);
  selectedFields = selected;
  updateEditorMode();
  renderRows(rows);
}

function addCustomField() {
  const labelInput = rootNode.querySelector("[data-custom-label]");
  const keyInput = rootNode.querySelector("[data-custom-key]");
  const label = labelInput.value.trim();
  const keyText = keyInput.value.trim() || label;
  const keyPart = keyText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 44);
  const key = keyPart.startsWith("custom_") ? keyPart : `custom_${keyPart}`;
  if (!label || !keyPart || [...FIELD_DEFS, ...customFields].some((field) => field.key === key && field.group === rootNode.querySelector("[data-custom-group]").value)) {
    notifyError("Nhập tên thông số mới, chưa bị trùng.");
    return;
  }
  const field = { key, label, group: rootNode.querySelector("[data-custom-group]").value, unit: rootNode.querySelector("[data-custom-unit]").value };
  customFields.push(field);
  selectedFields.push(field);
  renderFieldSelectors();
  updateEditorMode();
  renderRows(readRowsFromDom());
  labelInput.value = "";
  keyInput.value = "";
}

function inferLegacyFields(chart) {
  if (!chart?.rows?.length) return [];
  const bodyKeys = new Set(chart.rows.flatMap((row) => Object.keys(row.body || row.bodyFit || {})));
  const garmentKeys = new Set(chart.rows.flatMap((row) => Object.keys(row.garment || {})));
  return [
    ...[...bodyKeys].map((key) => FIELD_DEFS.find((field) => field.group === "body" && field.key === key) || { key, label: key, group: "body", unit: "cm" }),
    ...[...garmentKeys].map((key) => FIELD_DEFS.find((field) => field.group === "garment" && field.key === key) || { key, label: key, group: "garment", unit: "cm" })
  ];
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
    ? `<i class="fa-solid fa-circle-info"></i> Nhập khoảng số đo cơ thể đã được kiểm chứng. Có thể nhập thêm số đo thành phẩm để khách đối chiếu; hệ thống chỉ tự tư vấn từ khoảng cơ thể.`
    : `<i class="fa-solid fa-circle-info"></i> Nhập cả khoảng số đo cơ thể có thể mặc vừa và số đo thành phẩm nếu có. Số đo thành phẩm không tự suy ra số đo cơ thể.`;
  const head = rootNode.querySelector("[data-size-table-head]");
  const bodyFields = selectedFields.filter((field) => field.group === "body");
  const garmentFields = selectedFields.filter((field) => field.group === "garment");
  if (head) head.innerHTML = `<tr><th>Size bảng</th><th>Size biến thể (nếu khác)</th>${bodyFields.map((field) => `<th>Cơ thể · ${escapeHtml(field.label)}<small>${escapeHtml(field.unit)} · min–max</small></th>`).join("")}${garmentFields.map((field) => `<th>Thành phẩm · ${escapeHtml(field.label)}<small>${escapeHtml(field.unit)}</small></th>`).join("")}<th></th></tr>`;
}

function renderRows(rows = []) {
  const body = rootNode.querySelector("[data-size-table-body]");
  body.innerHTML = rows.map((row = {}) => `<tr><td><input data-size-row-name value="${escapeAttr(row.size || "")}" placeholder="M, 32, Free Size hoặc 40mm" maxlength="32" required></td><td><input data-size-variant-name value="${escapeAttr(row.variantSize || row.variant_size || "")}" placeholder="Tự khớp nếu trùng" maxlength="32" aria-label="Size biến thể tương ứng"></td>${selectedFields.filter((field) => field.group === "body").map((field) => `<td><input data-size-range="${escapeAttr(field.key)}" value="${escapeAttr(formatRange(row.body?.[field.key] ?? row.bodyFit?.[field.key] ?? row.measurements?.[field.key]))}" placeholder="${field.unit === "kg" ? "50-60" : "Ví dụ 80-88"}" inputmode="decimal" aria-label="${escapeAttr(field.label)} min-max"></td>`).join("")}${selectedFields.filter((field) => field.group === "garment").map((field) => `<td><input data-size-garment="${escapeAttr(field.key)}" value="${escapeAttr(row.garment?.[field.key] ?? "")}" placeholder="Ví dụ 96" inputmode="decimal" aria-label="Số đo thành phẩm ${escapeAttr(field.label)}"></td>`).join("")}<td><button type="button" data-size-remove-row aria-label="Xóa dòng">×</button></td></tr>`).join("");
  updateRowCount();
}

function addRow() { const rows = readRowsFromDom(); rows.push({ size: "" }); renderRows(rows); rootNode.querySelector("[data-size-table-body] tr:last-child [data-size-row-name]")?.focus(); }
function updateRowCount() { const count = rootNode.querySelectorAll("[data-size-table-body] tr").length; rootNode.querySelector("[data-size-row-count]").textContent = `${count} size`; }

function readRowsFromDom() {
  return [...rootNode.querySelectorAll("[data-size-table-body] tr")].map((row) => {
    const size = row.querySelector("[data-size-row-name]").value;
    const variantSize = row.querySelector("[data-size-variant-name]")?.value.trim() || "";
    const bodyFit = Object.fromEntries([...row.querySelectorAll("[data-size-range]")].map((input) => [input.dataset.sizeRange, parseRange(input.value)]).filter(([, value]) => value));
    const garment = Object.fromEntries([...row.querySelectorAll("[data-size-garment]")].map((input) => [input.dataset.sizeGarment, input.value.trim()]).filter(([, value]) => value));
    return { size, variantSize, body: bodyFit, bodyFit, garment };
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
    const result = parseCsv(text);
    if (!result.rows.length && !result.errors.length) throw new Error("Tệp không có dữ liệu size.");
    if (result.rows.length > 50) throw new Error("Mỗi bảng tối đa 50 size.");
    const form = rootNode.querySelector("[data-size-form]");
    if (form.elements.scopeType.value === "product" && result.rows.some((row) => row.variantSize)) {
      try {
        const productId = encodeURIComponent(form.elements.scopeValue.value.trim());
        const response = await apiClient.get(`/admin/products/${productId}/variants`);
        const variants = response.data?.variants || [];
        const actualSizes = new Set(variants.map((variant) => String(variant.size || "").trim().toLocaleLowerCase("vi")));
        const unmapped = [...new Set(result.rows.filter((row) => row.variantSize && !actualSizes.has(row.variantSize.toLocaleLowerCase("vi"))).map((row) => row.variantSize))];
        if (unmapped.length) result.errors.push(`Size biến thể chưa có trong sản phẩm hiện chọn: ${unmapped.join(", ")}.`);
      } catch { result.warnings.push("Chưa xác minh được size biến thể với catalog. Hệ thống sẽ kiểm tra lại khi lưu."); }
    }
    showImportPreview(result, file.name);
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
  const matrix = parseCsvMatrix(String(text).replace(/^\uFEFF/, ""));
  const [headerRow, ...dataRows] = matrix;
  if (!headerRow?.length || !dataRows.length) return { rows: [], fields: [], errors: [], warnings: ["Tệp chỉ có tiêu đề hoặc đang trống."] };
  const headers = headerRow.map((value) => value.trim());
  const headerSet = new Set(headers.map((header) => header.toLowerCase()));
  const errors = [];
  const warnings = [];
  const definitions = [];
  const rows = [];
  const seen = new Set();
  const unknown = headers.filter((header) => !isSupportedHeader(header));
  if (unknown.length) warnings.push(`Bỏ qua cột không nhận diện: ${unknown.join(", ")}.`);

  dataRows.forEach((values, index) => {
    const lineNumber = index + 2;
    const record = Object.fromEntries(headers.map((key, column) => [key.toLowerCase(), String(values[column] || "").trim()]));
    if (!Object.values(record).some(Boolean)) return;
    const size = record.size || "";
    if (!size) { errors.push(`Dòng ${lineNumber}: thiếu nhãn size.`); return; }
    const normalizedSize = size.toLocaleLowerCase("vi");
    if (seen.has(normalizedSize)) { errors.push(`Dòng ${lineNumber}: size “${size}” bị trùng.`); return; }
    seen.add(normalizedSize);
    const row = { size, variantSize: record.variant_size || "" };
    for (const header of headers) {
      const normalized = header.toLowerCase();
      if (normalized === "size" || normalized === "variant_size" || !record[normalized]) continue;
      const match = normalized.match(/^(body|fit|garment|custom_body|custom_garment)_([a-z][a-z0-9_]*?)(?:_(min|max))?$/);
      if (!match) continue;
      const [, prefix, rawKey, edge] = match;
      const group = prefix.includes("garment") || prefix === "garment" ? "garment" : "body";
      const key = resolveImportedFieldKey(rawKey, group, prefix.startsWith("custom_") || rawKey.startsWith("custom_"));
      const definition = { ...(FIELD_DEFS.find((item) => item.key === key && item.group === group)
        || definitions.find((item) => item.key === key && item.group === group)
        || { key, label: prettifyKey(key.replace(/^custom_/, "")), group, unit: "cm" }) };
      if (!definitions.some((item) => item.key === key && item.group === group)) definitions.push(definition);
      if (group === "body") {
        const body = row.body || (row.body = {});
        if (edge) {
          const range = body[key] || (body[key] = {});
          range[edge] = parseImportNumber(record[normalized]);
        } else {
          const range = parseRange(record[normalized]);
          if (!range) errors.push(`Dòng ${lineNumber}: “${header}” cần dạng min-max, ví dụ 82-88.`);
          else body[key] = range;
        }
      } else {
        const value = parseImportNumber(record[normalized]);
        if (!Number.isFinite(value) || value <= 0) errors.push(`Dòng ${lineNumber}: “${header}” phải là số dương.`);
        else (row.garment || (row.garment = {}))[key] = value;
      }
    }
    for (const field of definitions.filter((item) => item.group === "body")) {
      const range = row.body?.[field.key];
      if (range && (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.max < range.min)) errors.push(`Dòng ${lineNumber}: khoảng ${field.label} thiếu min/max hoặc bị đảo.`);
    }
    if (!Object.keys(row.body || {}).length && !Object.keys(row.garment || {}).length) errors.push(`Dòng ${lineNumber}: không có số đo nào được nhận diện.`);
    rows.push(row);
  });
  for (const [columnIndex, header] of headers.entries()) {
    const match = header.toLowerCase().match(/^unit_(body|garment)_(.+)$/);
    if (!match) continue;
    const [, group, sourceKey] = match;
    const key = resolveImportedFieldKey(sourceKey, group, sourceKey.startsWith("custom_"));
    const units = dataRows.map((row) => String(row[columnIndex] || "").trim().toLowerCase()).filter(Boolean);
    const unit = units[0] || "";
    if (new Set(units).size > 1) errors.push(`Cột ${header}: đơn vị phải giống nhau trên mọi dòng.`);
    if (unit && !["cm", "mm", "m", "in", "kg", "g"].includes(unit)) errors.push(`Cột ${header}: đơn vị “${unit}” chưa hỗ trợ.`);
    if (key === "weight" && unit && !["kg", "g"].includes(unit)) errors.push(`Cột ${header}: cân nặng chỉ dùng kg hoặc g.`);
    if (key !== "weight" && !key.startsWith("custom_") && ["kg", "g"].includes(unit)) errors.push(`Cột ${header}: thông số chiều dài không dùng kg hoặc g.`);
    const definition = definitions.find((field) => field.group === group && field.key === key);
    if (definition && unit) definition.unit = unit;
  }
  if (!headerSet.has("size")) errors.unshift("Thiếu cột bắt buộc “size”.");
  if (!definitions.some((field) => field.group === "body")) warnings.push("Không có khoảng số đo cơ thể; hệ thống sẽ chỉ hiển thị bảng và không tự đề xuất size.");
  return { rows, fields: definitions, errors, warnings };
}

function parseCsvMatrix(text) {
  const matrix = []; let row = []; let value = ""; let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && text[index + 1] === '"' && quoted) { value += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(value); value = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value); if (row.some((cell) => String(cell).trim())) matrix.push(row);
      row = []; value = "";
    } else value += char;
  }
  row.push(value); if (row.some((cell) => String(cell).trim())) matrix.push(row);
  return matrix;
}

function parseImportNumber(value) { return Number(String(value || "").replace(/\s/g, "").replace(",", ".")); }
function isSupportedHeader(header) { return /^(size|variant_size|unit_(?:body|garment)_[a-z][a-z0-9_]*|(?:body|fit|garment|custom_body|custom_garment)_[a-z][a-z0-9_]*(?:_(?:min|max))?)$/i.test(header); }
function prettifyKey(value) { return String(value).replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (char) => char.toUpperCase()); }
function resolveImportedFieldKey(rawKey, group, forceCustom = false) {
  const raw = String(rawKey || "").replace(/^custom_/i, "");
  const standard = FIELD_DEFS.find((field) => field.group === group && field.key.toLowerCase() === raw.toLowerCase());
  if (standard && !forceCustom) return standard.key;
  const normalized = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 44);
  return `custom_${normalized}`;
}

function showImportPreview(result, fileName) {
  document.querySelector("[data-size-import-preview]")?.remove();
  const modal = document.createElement("div");
  modal.className = "admin-size-preview-backdrop";
  modal.dataset.sizeImportPreview = "";
  const errorList = result.errors.length ? `<div class="admin-size-import-errors"><strong>Cần sửa trước khi áp dụng (${result.errors.length})</strong><ul>${result.errors.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>` : `<div class="admin-size-import-ok">Đã kiểm tra cấu trúc dữ liệu. Bạn vẫn có thể rà soát từng dòng trước khi áp dụng.</div>`;
  const warningList = result.warnings.length ? `<div class="admin-size-import-warnings"><strong>Lưu ý</strong><ul>${result.warnings.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>` : "";
  const fields = result.fields || [];
  const sample = result.rows.slice(0, 8);
  modal.innerHTML = `<section class="admin-size-preview" role="dialog" aria-modal="true" aria-labelledby="admin-size-import-title"><header><div><span>KIỂM TRA TỆP NHẬP</span><h2 id="admin-size-import-title">${escapeHtml(fileName)}</h2><p>${result.rows.length} dòng · ${fields.length} thông số</p></div><button type="button" data-import-cancel aria-label="Đóng">×</button></header><div class="admin-size-preview-content">${errorList}${warningList}<div class="admin-size-preview-table-wrap"><table><thead><tr><th>Size</th><th>Size biến thể</th>${fields.map((field) => `<th>${escapeHtml(field.label)} · ${escapeHtml(field.unit)}</th>`).join("")}</tr></thead><tbody>${sample.map((row) => `<tr><th>${escapeHtml(row.size)}</th><td>${escapeHtml(row.variantSize || "Tự khớp")}</td>${fields.map((field) => `<td>${escapeHtml(field.group === "body" ? formatRange(row.body?.[field.key]) : row.garment?.[field.key] ?? "—") || "—"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${result.rows.length > sample.length ? `<small class="admin-size-count">Đang xem trước 8/${result.rows.length} dòng.</small>` : ""}</div><footer><small>Chưa lưu dữ liệu cho đến khi bạn xác nhận.</small><div><button type="button" data-import-cancel class="admin-size-secondary">Hủy</button><button type="button" data-import-apply class="admin-size-save" ${result.errors.length || !result.rows.length ? "disabled" : ""}>Áp dụng dữ liệu</button></div></footer></section>`;
  document.body.append(modal);
  const close = () => modal.remove();
  modal.querySelectorAll("[data-import-cancel]").forEach((button) => button.addEventListener("click", close));
  modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
  modal.querySelector("[data-import-apply]")?.addEventListener("click", () => {
    if (result.errors.length || !result.rows.length) return;
    selectedFields = result.fields.length ? result.fields : [];
    customFields = selectedFields.filter((field) => !FIELD_DEFS.some((item) => item.group === field.group && item.key === field.key));
    renderFieldSelectors();
    updateEditorMode();
    renderRows(result.rows);
    rootNode.querySelector("[data-size-form-status]").textContent = `Đã áp dụng ${result.rows.length} dòng từ ${fileName}; chưa lưu lên hệ thống.`;
    close();
  });
}

function exportCsv() {
  const columns = ["size", "variant_size", ...selectedFields.map((field) => `${field.group}_${field.key}`), ...selectedFields.map((field) => `unit_${field.group}_${field.key}`)];
  const rows = readRowsFromDom().map((row) => columns.map((column) => {
    if (column === "size") return row.size;
    if (column === "variant_size") return row.variantSize;
    const unitMatch = column.match(/^unit_(body|garment)_(.+)$/);
    if (unitMatch) return selectedFields.find((field) => field.group === unitMatch[1] && field.key === unitMatch[2])?.unit || "";
    const valueMatch = column.match(/^(body|garment)_(.+)$/);
    if (!valueMatch) return "";
    return valueMatch[1] === "body" ? formatRange(row.body?.[valueMatch[2]]) || "" : row.garment[valueMatch[2]] || "";
  }));
  if (!rows.length) rows.push(columns.map((column) => column === "size" ? "S" : ""));
  const csv = [columns, ...rows].map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" })); link.download = "nl-size-chart-template.csv"; link.click(); URL.revokeObjectURL(link.href);
}

function scopeLabel(type) { return ({ product: "Sản phẩm", category: "Danh mục", brand: "Thương hiệu" })[type] || "Phạm vi"; }
function scopeName(chart) { return chart.scopeType === "product" ? `Sản phẩm #${chart.scopeValue}${chart.productName ? ` · ${chart.productName}` : ""}` : chart.scopeType === "category" ? `Danh mục #${chart.scopeValue}${chart.categoryName ? ` · ${chart.categoryName}` : ""}` : `Thương hiệu · ${chart.scopeValue}`; }
function genderLabel(value) { return ({ male: "Nam", female: "Nữ", unisex: "Chung" })[value] || "Chung"; }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
function escapeAttr(value) { return escapeHtml(value); }
