import { customerApi, customerAuth } from "../assets/js/customer-auth.js?v=20261207-customer-session-v1";

const FIELDS = Object.freeze([
  ["height", "Chiều cao", "cm", 250], ["weight", "Cân nặng", "kg", 350], ["chest", "Vòng ngực", "cm", 250],
  ["waist", "Vòng eo", "cm", 250], ["hip", "Vòng hông", "cm", 250], ["shoulder", "Rộng vai", "cm", 100],
  ["sleeve", "Dài tay", "cm", 150], ["inseam", "Dài chân", "cm", 160], ["footLength", "Dài bàn chân", "cm", 45],
  ["wristCircumference", "Chu vi cổ tay", "cm", 80], ["headCircumference", "Vòng đầu", "cm", 100], ["chainLength", "Chiều dài dây chuyền", "cm", 250]
]);

export async function openSizeAssistant({ product, color = "", onApply = null } = {}) {
  if (!product?.id) return;
  closeSizeAssistant();
  const overlay = document.createElement("div");
  overlay.className = "nl-size-modal-backdrop";
  overlay.innerHTML = `<section class="nl-size-modal" role="dialog" aria-modal="true" aria-labelledby="nl-size-title"><header><div><span>N&amp;L SIZE ASSISTANT</span><h2 id="nl-size-title">Tìm size phù hợp</h2><p>${escapeHtml(product.name || "Sản phẩm")}</p></div><button type="button" data-size-close aria-label="Đóng">×</button></header><div class="nl-size-modal-content"><div class="nl-size-loading">Đang lấy bảng size của sản phẩm…</div></div></section>`;
  document.body.append(overlay);
  overlay.querySelector("[data-size-close]").addEventListener("click", closeSizeAssistant);
  overlay.addEventListener("click", (event) => { if (event.target === overlay) closeSizeAssistant(); });
  overlay.addEventListener("keydown", (event) => { if (event.key === "Escape") closeSizeAssistant(); });

  try {
    const profilesResponse = customerAuth.isAuthenticated()
      ? await customerApi("/size-assistant/profiles", { routeScoped: false, timeout: 15000 }).catch(() => null)
      : null;
    const profiles = profilesResponse?.data?.profiles || [];
    const chartGender = profiles[0]?.gender || "unisex";
    const chartResponse = await customerApi(`/size-assistant/products/${encodeURIComponent(product.id)}/chart?gender=${encodeURIComponent(chartGender)}`, { auth: false, routeScoped: false, timeout: 12000 });
    if (!overlay.isConnected) return;
    const chart = chartResponse?.data?.chart || null;
    renderModal(overlay, { product, chart, profiles, color, onApply });
  } catch (error) {
    const content = overlay.querySelector(".nl-size-modal-content");
    if (content) content.innerHTML = `<div class="nl-size-empty"><strong>Chưa tải được bảng size</strong><p>${escapeHtml(error.message || "Vui lòng thử lại sau.")}</p><button type="button" data-size-close>Đóng</button></div>`;
    content?.querySelector("[data-size-close]")?.addEventListener("click", closeSizeAssistant);
  }
}

export function closeSizeAssistant() {
  document.querySelectorAll(".nl-size-modal-backdrop").forEach((node) => node.remove());
}

function renderModal(overlay, { product, chart, profiles, color, onApply }) {
  const content = overlay.querySelector(".nl-size-modal-content");
  const authenticated = customerAuth.isAuthenticated();
  content.innerHTML = `<div class="nl-size-modal-grid">
    <div class="nl-size-main-column">
      <section class="nl-size-panel nl-size-profile-panel"><div class="nl-size-panel-heading"><div><span class="nl-size-kicker">HỒ SƠ CỦA BẠN</span><h3>Đối chiếu theo số đo</h3></div>${authenticated ? `<button type="button" class="nl-size-text-button" data-profile-new>Tạo hồ sơ</button>` : ""}</div>
        ${authenticated ? `<div class="nl-size-profile-toolbar"><label><span>Chọn hồ sơ</span><select data-profile-select>${profiles.map((profile) => `<option value="${Number(profile.id)}">${escapeHtml(profile.profileName || profile.profile_name)} · ${genderLabel(profile.gender)}</option>`).join("")}</select></label><button type="button" class="nl-size-icon-button" data-profile-edit ${profiles.length ? "" : "disabled"} aria-label="Sửa hồ sơ">Sửa</button><button type="button" class="nl-size-icon-button is-danger" data-profile-delete ${profiles.length ? "" : "disabled"} aria-label="Xóa hồ sơ">Xóa</button></div>
        <form class="nl-size-profile-form" data-profile-form hidden><div class="nl-size-form-heading"><strong data-profile-form-title>Tạo hồ sơ mới</strong><button type="button" data-profile-cancel>Hủy</button></div><div class="nl-size-profile-fields"><label class="wide"><span>Tên hồ sơ</span><input name="profileName" maxlength="80" required placeholder="Ví dụ: Của tôi"></label><label><span>Phù hợp với</span><select name="gender"><option value="unisex">Mẫu chung</option><option value="female">Nữ</option><option value="male">Nam</option></select></label><label><span>Phong cách mặc</span><select name="fitPreference"><option value="slim">Ôm dáng</option><option value="regular" selected>Vừa vặn</option><option value="relaxed">Rộng rãi</option></select></label>${FIELDS.map(([key, label, unit, max]) => `<label><span>${label} <small>${unit}</small></span><input name="${key}" type="number" min="0.1" max="${max}" step="0.1" inputmode="decimal" placeholder="Không bắt buộc"></label>`).join("")}<div data-profile-dynamic-fields></div></div><div class="nl-size-form-actions"><button type="submit" class="nl-size-primary-button">Lưu hồ sơ</button><span data-profile-form-status role="status"></span></div></form>
          ${profiles.length ? "" : `<div class="nl-size-no-profile">Tạo hồ sơ bằng một vài số đo để nhận đề xuất chính xác theo bảng size của sản phẩm.</div>`}` : `<div class="nl-size-signin-note"><i class="fa-regular fa-user"></i><span>Đăng nhập để lưu nhiều hồ sơ kích thước và dùng lại ở các sản phẩm khác.</span></div>`}
        <div class="nl-size-measure-guide"><div class="nl-size-guide-figure" aria-hidden="true"><svg viewBox="0 0 100 170"><circle cx="50" cy="17" r="11"/><path d="M38 33h24l7 36-8 2 6 74H33l6-74-8-2zM38 37 21 69m41-32 17 32M40 143l-9 21m29-21 9 21"/><path d="M34 46h32M37 70h26M39 94h22" class="measure-lines"/></svg></div><div><span class="nl-size-kicker">ĐO NHANH, CHỌN CHUẨN</span><strong>Hướng dẫn lấy số đo</strong><p>Ngực: vòng qua phần đầy nhất · Eo: ngang rốn · Hông: vòng qua phần rộng nhất · Bàn chân: đo từ gót đến ngón dài nhất.</p><small>Số đo tính bằng cm, cân nặng tính bằng kg.</small></div></div>
      </section>
      <section class="nl-size-panel nl-size-recommend-panel"><div class="nl-size-panel-heading"><div><span class="nl-size-kicker">ĐỀ XUẤT DỰA TRÊN DỮ LIỆU</span><h3>Kích thước phù hợp</h3></div><button type="button" class="nl-size-primary-button" data-size-recommend ${authenticated && profiles.length && chart ? "" : "disabled"}>Tìm size</button></div><div class="nl-size-recommendation" data-size-result><p>${authenticated ? (chart ? "Chọn hồ sơ và nhấn Tìm size để đối chiếu với tồn kho thật." : "Sản phẩm chưa có bảng size được cửa hàng xác minh.") : "Đăng nhập và lưu hồ sơ để nhận tư vấn theo số đo."}</p></div><small class="nl-size-disclaimer">Kết quả mang tính tham khảo, không bảo đảm độ vừa vặn tuyệt đối. N&L không gửi số đo cá nhân sang AI.</small></section>
    </div>
      <aside class="nl-size-panel nl-size-chart-panel" data-size-chart-panel>${chartPanelMarkup(chart)}</aside>
    </div></div>`;
  content.querySelector("[data-profile-dynamic-fields]").innerHTML = renderCustomProfileFields(chart);
  bindModal(overlay, { product, profiles, color, onApply, chart });
}

function bindModal(overlay, { product, profiles, color, onApply, chart }) {
  let currentProfiles = profiles.slice();
  let currentChart = chart;
  let editingId = null;
  const select = overlay.querySelector("[data-profile-select]");
  const form = overlay.querySelector("[data-profile-form]");
  const status = overlay.querySelector("[data-profile-form-status]");
  const selectedProfile = () => currentProfiles.find((profile) => String(profile.id) === String(select?.value));
  select?.addEventListener("change", () => {
    void refreshChart(overlay, product.id, selectedProfile()?.gender || "unisex").then((updated) => {
      currentChart = updated;
      const dynamic = form?.querySelector("[data-profile-dynamic-fields]");
      if (dynamic && form.hidden) dynamic.innerHTML = renderCustomProfileFields(currentChart);
    });
  });
  const showForm = async (profile = null) => {
    if (!form) return;
    const gender = profile?.gender || selectedProfile()?.gender;
    if (gender) currentChart = await refreshChart(overlay, product.id, gender);
    const dynamicFields = form.querySelector("[data-profile-dynamic-fields]");
    if (dynamicFields) dynamicFields.innerHTML = renderCustomProfileFields(currentChart);
    editingId = profile?.id || null;
    form.hidden = false;
    form.querySelector("[data-profile-form-title]").textContent = editingId ? "Chỉnh sửa hồ sơ" : "Tạo hồ sơ mới";
    for (const field of form.elements) {
      if (!field.name) continue;
      if (field.name === "profileName") field.value = profile?.profileName || profile?.profile_name || "";
      else if (field.name === "gender") field.value = profile?.gender || "unisex";
      else if (field.name === "fitPreference") field.value = profile?.fitPreference || profile?.fit_preference || "regular";
      else {
        const measurement = profile?.measurements?.[field.name];
        field.value = measurement && typeof measurement === "object" ? measurement.value ?? "" : measurement ?? "";
      }
    }
    status.textContent = "";
    form.querySelector("[name=profileName]")?.focus();
  };
  overlay.querySelector("[data-profile-new]")?.addEventListener("click", () => showForm());
  overlay.querySelector("[data-profile-edit]")?.addEventListener("click", () => { if (selectedProfile()) showForm(selectedProfile()); });
  overlay.querySelector("[data-profile-cancel]")?.addEventListener("click", () => { form.hidden = true; });
  overlay.querySelector("[data-profile-delete]")?.addEventListener("click", async () => {
    const profile = selectedProfile();
    if (!profile || !confirm(`Xóa hồ sơ “${profile.profileName || profile.profile_name}”?`)) return;
    try {
      await customerApi(`/size-assistant/profiles/${encodeURIComponent(profile.id)}`, { method: "DELETE", routeScoped: false });
      currentProfiles = currentProfiles.filter((item) => String(item.id) !== String(profile.id));
      select.innerHTML = currentProfiles.map(profileOption).join("");
      overlay.querySelector("[data-profile-edit]").disabled = !currentProfiles.length;
      overlay.querySelector("[data-profile-delete]").disabled = !currentProfiles.length;
      overlay.querySelector("[data-size-recommend]").disabled = !currentProfiles.length;
      form.hidden = true;
      overlay.querySelector("[data-size-result]").innerHTML = `<p>Đã xóa hồ sơ. Tạo hồ sơ khác để tiếp tục đối chiếu.</p>`;
    } catch (error) { status.textContent = error.message || "Không thể xóa hồ sơ."; }
  });
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    const formData = new FormData(form);
    const profile = editingId ? selectedProfile() : null;
    const currentKeys = new Set(getProfileFields(currentChart).map(([key]) => key));
    const measurements = Object.fromEntries(Object.entries(profile?.measurements || {}).filter(([key]) => key.startsWith("custom_") && !currentKeys.has(key)));
    for (const [key, , unit] of getProfileFields(currentChart)) {
      const raw = String(formData.get(key) || "").trim();
      if (raw) measurements[key] = key.startsWith("custom_") ? { value: raw, unit } : raw;
    }
    const payload = { profileName: formData.get("profileName"), gender: formData.get("gender"), fitPreference: formData.get("fitPreference"), measurements };
    if (!Object.keys(measurements).length) { status.textContent = "Nhập ít nhất một số đo trước khi lưu."; return; }
    button.disabled = true;
    status.textContent = "Đang lưu…";
    try {
      const response = await customerApi(editingId ? `/size-assistant/profiles/${encodeURIComponent(editingId)}` : "/size-assistant/profiles", {
        method: editingId ? "PUT" : "POST", body: payload, routeScoped: false
      });
      const saved = response?.data?.profile;
      if (saved) {
        currentProfiles = currentProfiles.filter((item) => String(item.id) !== String(saved.id));
        currentProfiles.unshift(saved);
        select.innerHTML = currentProfiles.map(profileOption).join("");
        select.value = String(saved.id);
      }
      form.hidden = true;
      overlay.querySelector("[data-profile-edit]").disabled = false;
      overlay.querySelector("[data-profile-delete]").disabled = false;
      overlay.querySelector("[data-size-recommend]").disabled = false;
      overlay.querySelector("[data-size-result]").innerHTML = `<p>Đã lưu hồ sơ. Nhấn “Tìm size” để đối chiếu.</p>`;
    } catch (error) { status.textContent = error.message || "Không thể lưu hồ sơ."; }
    finally { button.disabled = false; }
  });
  overlay.querySelector("[data-size-recommend]")?.addEventListener("click", async (event) => {
    const profile = selectedProfile();
    if (!profile) return;
    const button = event.currentTarget;
    const result = overlay.querySelector("[data-size-result]");
    button.disabled = true;
    button.textContent = "Đang đối chiếu…";
    try {
      const params = new URLSearchParams({ profileId: String(profile.id) });
      if (color) params.set("color", color);
      const response = await customerApi(`/size-assistant/products/${encodeURIComponent(product.id)}/recommendation?${params}`, { routeScoped: false, timeout: 15000 });
      const recommendation = response?.data || {};
      if (recommendation.chart) renderChartPanel(overlay, recommendation.chart);
      result.innerHTML = recommendationMarkup(recommendation, onApply);
      const applyButton = result.querySelector("[data-apply-size]");
      applyButton?.addEventListener("click", () => {
        const selected = recommendation.recommendation;
        if (!selected || typeof onApply !== "function") return;
        const applied = onApply(selected.variantSize || selected.size, selected.variants || []);
        if (applied !== false) closeSizeAssistant();
      });
    } catch (error) { result.innerHTML = `<p class="nl-size-error">${escapeHtml(error.message || "Không thể đối chiếu số đo.")}</p>`; }
    finally { button.disabled = false; button.textContent = "Tìm size"; }
  });
}

async function refreshChart(overlay, productId, gender) {
  const panel = overlay.querySelector("[data-size-chart-panel]");
  if (!panel) return;
  panel.innerHTML = `<div class="nl-size-loading">Đang tải bảng size phù hợp…</div>`;
  try {
    const response = await customerApi(`/size-assistant/products/${encodeURIComponent(productId)}/chart?gender=${encodeURIComponent(gender)}`, { auth: false, routeScoped: false, timeout: 12000 });
    const chart = response?.data?.chart || null;
    if (panel.isConnected) panel.innerHTML = chartPanelMarkup(chart);
    return chart;
  } catch (error) {
    if (panel.isConnected) panel.innerHTML = `<div class="nl-size-empty"><strong>Chưa tải được bảng size</strong><p>${escapeHtml(error.message || "Vui lòng thử lại.")}</p></div>`;
    return null;
  }
}

function renderChartPanel(overlay, chart) {
  const panel = overlay.querySelector("[data-size-chart-panel]");
  if (panel) panel.innerHTML = chartPanelMarkup(chart);
}

function chartPanelMarkup(chart) {
  return `<div class="nl-size-panel-heading"><div><span class="nl-size-kicker">BẢNG SIZE SẢN PHẨM${chart?.gender && chart.gender !== "unisex" ? ` · ${genderLabel(chart.gender).toLocaleUpperCase("vi")}` : ""}</span><h3>${escapeHtml(chart?.title || "Thông tin kích thước")}</h3></div><span class="nl-size-chart-type">${chart ? "Cơ thể & thành phẩm" : "Chưa cấu hình"}</span></div>${chart ? `<p class="nl-size-unit-note">Bảng có thể gồm số đo cơ thể và số đo thành phẩm theo dữ liệu cửa hàng cung cấp. Hệ thống chỉ đề xuất size khi có khoảng số đo cơ thể phù hợp.</p>${renderChartTable(chart)}` : `<div class="nl-size-empty"><i class="fa-solid fa-ruler-combined"></i><strong>Chưa có bảng size xác minh</strong><p>Hệ thống sẽ không đoán size khi sản phẩm chưa được cửa hàng cấu hình.</p></div>`}`;
}

function recommendationMarkup(result) {
  const available = result.status === "recommended" && result.recommendation;
  const mappedSize = result.recommendation?.variantSize && result.recommendation.variantSize !== result.recommendation.size ? ` · Size bán ${escapeHtml(result.recommendation.variantSize)}` : "";
  return `<div class="nl-size-result-card ${available ? "is-ready" : "is-warning"}"><span>${available ? "GỢI Ý THEO BẢNG SIZE" : "CHƯA CÓ SIZE PHÙ HỢP ĐỂ ĐỀ XUẤT"}</span>${available ? `<strong>${escapeHtml(result.recommendation.size)}</strong><small>${mappedSize ? `Ánh xạ tới${mappedSize} · ` : ""}Còn ${Number(result.recommendation.stock || 0)} sản phẩm${result.recommendation.variants?.length ? ` · ${escapeHtml(result.recommendation.variants.map((variant) => variant.color).filter(Boolean).join(", "))}` : ""}</small><p>${escapeHtml(result.reason || "")} ${result.alternatives?.length ? `Có thể cân nhắc thêm ${result.alternatives.map((item) => escapeHtml(item.size)).join(" hoặc ")} theo bảng.` : ""}</p><button type="button" class="nl-size-primary-button" data-apply-size>Áp dụng size ${escapeHtml(result.recommendation.variantSize || result.recommendation.size)}</button>` : `<p>${escapeHtml(result.reason || "Chưa có đủ dữ liệu để tư vấn size.")}</p>${result.fitWarnings?.length ? `<ul class="nl-size-fit-warnings">${result.fitWarnings.map((warning) => `<li>${escapeHtml(warning.message)}</li>`).join("")}</ul>` : ""}${result.matchedSizes?.length ? `<small>Size phù hợp trong bảng nhưng đã hết hàng: ${result.matchedSizes.map(escapeHtml).join(", ")}</small>` : ""}</div>`}`;
}

function renderChartTable(chart) {
  const rows = Array.isArray(chart.rows) ? chart.rows : [];
  const fields = chart.fields?.length ? chart.fields : ["body", "garment"].flatMap((group) => [...new Set(rows.flatMap((row) => Object.keys(group === "body" ? row.body || row.bodyFit || {} : row.garment || {}).map((key) => `${group}:${key}`)))].map((entry) => ({ group: entry.split(":")[0], key: entry.split(":")[1], label: entry.split(":")[1], unit: entry.endsWith(":weight") ? "kg" : chart.unit || "cm" })));
  if (!rows.length || !fields.length) return `<div class="nl-size-empty">Bảng size hiện chưa có số liệu để hiển thị.</div>`;
  return `<div class="nl-size-table-wrap"><table class="nl-size-table"><thead><tr><th>Size</th>${fields.map((field) => `<th>${escapeHtml(field.label || field.key)} <small>${escapeHtml(field.unit || chart.unit || "cm")}</small></th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr><th>${escapeHtml(row.size)}${row.variantSize && row.variantSize !== row.size ? `<small>biến thể ${escapeHtml(row.variantSize)}</small>` : ""}</th>${fields.map((field) => `<td>${formatRange(field.group === "body" ? row.body?.[field.key] ?? row.bodyFit?.[field.key] : row.garment?.[field.key], field.group === "body" ? "body" : "garment")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function formatRange(value, type) {
  if (value == null) return "—";
  if (typeof value === "object" && value.min != null && value.max != null) return `${escapeHtml(value.min)}–${escapeHtml(value.max)}`;
  return type === "garment" ? escapeHtml(value) : "—";
}
function getProfileFields(chart) {
  const custom = (chart?.fields || []).filter((field) => field.group === "body" && field.key.startsWith("custom_") && !FIELDS.some(([key]) => key === field.key))
    .map((field) => [field.key, field.label, field.unit || "cm", 10000]);
  return [...FIELDS, ...custom];
}
function renderCustomProfileFields(chart) {
  return getProfileFields(chart).filter(([key]) => key.startsWith("custom_")).map(([key, label, unit, max]) => `<label><span>${escapeHtml(label)} <small>${escapeHtml(unit)}</small></span><input name="${escapeAttr(key)}" type="number" min="0.1" max="${max}" step="0.1" inputmode="decimal" placeholder="Không bắt buộc"></label>`).join("");
}
function profileOption(profile) { return `<option value="${Number(profile.id)}">${escapeHtml(profile.profileName || profile.profile_name)} · ${genderLabel(profile.gender)}</option>`; }
function genderLabel(value) { return ({ male: "Nam", female: "Nữ", unisex: "Chung" })[value] || "Chung"; }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])); }
function escapeAttr(value) { return escapeHtml(value); }
