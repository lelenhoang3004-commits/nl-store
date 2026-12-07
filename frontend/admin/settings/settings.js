import { notifyError, notifySuccess } from "../../assets/js/notify.js";
import { applyTheme, getStoredThemeMode } from "../components/theme/theme-manager.js";
import { userService } from "../services/user.service.js";
import { chatbotService } from "../services/chatbot.service.js";
import { loadTemplate } from "../router/template-cache.js";

const NOTIFICATION_STORAGE_KEY = "fashion-admin-notification-preferences";

const DEFAULT_NOTIFICATIONS = Object.freeze({
  newOrders: true,
  payments: true,
  lowStock: true,
  system: true
});

let activeSectionKey = "general";
let notificationDraft = {};
let notificationInitial = {};
let chatbotLoadVersion = 0;
const boundSettingsRoots = new WeakSet();

export async function createSettingsPage() {
  return loadTemplate(new URL("./index.html", import.meta.url));
}

export function initSettingsPage(root = document) {
  notificationDraft = loadNotificationPreferences();
  notificationInitial = { ...notificationDraft };
  renderSettingsTabs(root);
  renderActiveSection(root);
  bindSettingsEvents(root);
}

function bindSettingsEvents(root) {
  if (boundSettingsRoots.has(root)) return;
  boundSettingsRoots.add(root);

  root.querySelector("[data-settings-tabs]")?.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-settings-tab]");
    if (!tab) return;
    activeSectionKey = tab.dataset.settingsTab;
    renderSettingsTabs(root);
    renderActiveSection(root);
  });

  root.addEventListener("change", (event) => {
    const themeInput = event.target instanceof HTMLInputElement
      && event.target.matches('input[type="radio"][data-theme-mode]')
      ? event.target
      : null;
    if (themeInput) {
      applyTheme(themeInput.value);
      renderActiveSection(root);
      notifySuccess("Đã cập nhật giao diện.");
      return;
    }

    const assistantToggle = event.target instanceof HTMLInputElement
      && event.target.matches('input[type="checkbox"][data-ai-enabled]')
      ? event.target
      : null;
    if (assistantToggle) {
      void saveAssistantConfig(root, root.querySelector("[data-ai-save]"), {
        changedByToggle: true,
        previousEnabled: !assistantToggle.checked
      });
      return;
    }

    const notificationInput = event.target.closest("[data-notification-pref]");
    if (notificationInput) {
      notificationDraft[notificationInput.name] = notificationInput.checked;
      updateNotificationActions(root);
    }
  });

  root.addEventListener("click", (event) => {
    const passwordToggle = event.target.closest("[data-password-toggle]");
    if (passwordToggle) {
      event.preventDefault();
      event.stopPropagation();
      togglePasswordVisibility(passwordToggle);
      return;
    }

    if (event.target.closest("[data-settings-save-notifications]")) {
      saveNotificationPreferences(root);
    }

    if (event.target.closest("[data-settings-reset-notifications]")) {
      resetNotificationPreferences(root);
    }

    if (event.target.closest("[data-ai-check]")) void checkAssistantConnection(root, event.target.closest("[data-ai-check]"));
    if (event.target.closest("[data-ai-save]")) void saveAssistantConfig(root, event.target.closest("[data-ai-save]"));
  });

  root.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-settings-password-form]");
    if (!form) return;
    event.preventDefault();
    await submitPasswordChange(root, form);
  });
}

function renderSettingsTabs(root) {
  const sections = [
    { key: "general", label: "Chung", description: "Cấu hình cơ bản", icon: "fa-sliders" },
    { key: "appearance", label: "Giao diện", description: "Hiển thị quản trị", icon: "fa-palette" },
    { key: "notifications", label: "Thông báo", description: "Cảnh báo hệ thống", icon: "fa-bell" },
    { key: "security", label: "Bảo mật", description: "Tài khoản & bảo mật", icon: "fa-shield-halved" },
    { key: "assistant", label: "N&L AI Assistant", description: "Gemini & giới hạn an toàn", icon: "fa-wand-magic-sparkles" }
  ];
  const container = root.querySelector("[data-settings-tabs]");
  if (!container) return;

  container.innerHTML = sections.map((section) => `
    <button type="button" class="settings-nav-item ${section.key === activeSectionKey ? "is-active" : ""}" data-settings-tab="${section.key}">
      <span class="settings-nav-icon"><i class="fa-solid ${section.icon}" aria-hidden="true"></i></span>
      <span class="settings-nav-copy"><strong>${section.label}</strong><small>${section.description}</small></span>
    </button>
  `).join("");
}

function renderActiveSection(root) {
  const content = root.querySelector("[data-settings-panel]");
  if (!content) return;

  const renderers = {
    general: renderGeneralSection,
    appearance: renderAppearanceSection,
    notifications: renderNotificationsSection,
    security: renderSecuritySection,
    assistant: renderAssistantSection
  };

  content.innerHTML = (renderers[activeSectionKey] || renderGeneralSection)();
  updateNotificationActions(root);
  if (activeSectionKey === "assistant") void loadAssistantConfig(root);
}

function renderAssistantSection() {
  return `
    ${renderPageSectionIntro("N&L AI Assistant", "Theo dõi kết nối Gemini, cấu hình an toàn và mức sử dụng của chatbot.")}
    <div class="ai-settings-loading" data-ai-settings-status>Đang tải trạng thái kết nối…</div>
  `;
}

async function loadAssistantConfig(root) {
  const version = ++chatbotLoadVersion;
  const status = root.querySelector("[data-ai-settings-status]");
  if (!status) return;
  try {
    const response = await chatbotService.getStatus();
    if (version !== chatbotLoadVersion || activeSectionKey !== "assistant") return;
    status.outerHTML = renderAssistantConfig(response.data || {});
  } catch (error) {
    if (version !== chatbotLoadVersion || activeSectionKey !== "assistant") return;
    status.outerHTML = `<div class="ai-settings-error" data-ai-settings-status>${escapeSettingText(error?.message || "Bạn cần quyền quản lý cài đặt để xem cấu hình AI.")}</div>`;
  }
}

function renderAssistantConfig(config) {
  const usage = config.usage || {};
  const requestLimit = Number(config.limits?.requestsPerDay || 60);
  const tokenLimit = Number(config.limits?.inputTokensPerMinute || 20000);
  const requestsLeft = Math.max(0, requestLimit - Number(usage.requestsToday || 0));
  const tokensLeft = Math.max(0, tokenLimit - Number(usage.estimatedInputTokensThisMinute || 0));
  const canEnable = Boolean(config.apiKeyConfigured && config.freeTierConfirmed);
  return `
    <section class="settings-section-card ai-settings-card">
      <div class="ai-settings-title-row"><div><span class="ai-settings-kicker">GEMINI · READ-ONLY SHOPPING ASSISTANT</span><h3>Trạng thái dịch vụ</h3></div><span class="ai-status-badge ${config.enabled ? "is-on" : "is-off"}">${config.enabled ? "AI đang bật" : "Đang dùng chatbot dự phòng"}</span></div>
      <div class="ai-status-grid">
        ${assistantMetric("API key", config.apiKeyConfigured ? "Đã cấu hình" : "Chưa có", config.apiKeyConfigured ? "is-positive" : "is-warning")}
        ${assistantMetric("Free Tier", config.freeTierConfirmed ? "Đã xác nhận" : "Chưa xác nhận", config.freeTierConfirmed ? "is-positive" : "is-warning")}
        ${assistantMetric("Model chính", config.primaryModel || "—")}
        ${assistantMetric("Model dự phòng", config.fallbackModel || "—")}
      </div>
      <div class="ai-settings-actions"><button class="settings-secondary-button" type="button" data-ai-check><i class="fa-solid fa-plug-circle-check" aria-hidden="true"></i> Kiểm tra kết nối</button><span data-ai-connection-result role="status">Kiểm tra quyền truy cập model, không tạo câu trả lời.</span></div>
      <div class="ai-quota-heading"><div><strong>Giới hạn nội bộ</strong><small>Thấp hơn hạn mức Gemini đã cung cấp để hạn chế rủi ro vượt quota.</small></div></div>
      <div class="ai-quota-grid">
        ${assistantMetric("Yêu cầu / phút", `${usage.requestsThisMinute || 0} / ${config.limits?.requestsPerMinute || 6}`)}
        ${assistantMetric("Yêu cầu còn lại / 24 giờ", `${requestsLeft} còn · ${usage.requestsToday || 0}/${requestLimit} đã dùng`)}
        ${assistantMetric("Token đầu vào còn lại / phút (ước tính)", `${tokensLeft.toLocaleString("vi-VN")} / ${tokenLimit.toLocaleString("vi-VN")}`)}
        ${assistantMetric("Token đầu ra hôm nay", Number(usage.outputTokensToday || 0).toLocaleString("vi-VN"))}
        ${assistantMetric("AI thành công / lỗi hôm nay", `${usage.successfulRequestsToday || 0} / ${usage.errorsToday || 0}`)}
      </div>
      <p class="ai-settings-footnote">Hạn mức và cấu hình Admin được lưu bền vững trong nhật ký TiDB. Chỉ model, số token ước tính và kết quả được ghi nhận; nội dung hội thoại và khóa API không được lưu vào log.</p>
    </section>
    <section class="settings-section-card ai-settings-card">
      <div class="ai-settings-title-row"><div><span class="ai-settings-kicker">CẤU HÌNH AN TOÀN</span><h3>Điều khiển trợ lý</h3></div></div>
      <label class="ai-enable-row ${canEnable ? "" : "is-disabled"}"><span><strong>Bật trả lời bằng Gemini</strong><small>${canEnable ? "Trạng thái được lưu ngay khi bật hoặc tắt. Khi tắt, khách hàng tiếp tục dùng chatbot hiện tại." : "Cần có API key và xác nhận project đang ở Free Tier trên Render."}</small></span><input type="checkbox" data-ai-enabled ${config.requestedEnabled ? "checked" : ""} ${canEnable ? "" : "disabled"}><i aria-hidden="true"></i></label>
      <label class="ai-instruction-field"><span>Hướng dẫn bổ sung cho AI</span><textarea data-ai-instruction rows="4" maxlength="2500" placeholder="Ví dụ: ưu tiên giới thiệu đồ mặc hằng ngày, tư vấn ngắn gọn…">${escapeSettingText(config.systemInstruction || "")}</textarea><small>Quy tắc bảo mật cốt lõi được giữ cố định; hướng dẫn này chỉ được thêm vào và lưu cùng cấu hình Admin.</small></label>
      <div class="settings-actions ai-settings-actions"><button class="settings-save-button" type="button" data-ai-save><i class="fa-regular fa-floppy-disk" aria-hidden="true"></i><span>Lưu cấu hình</span></button><span data-ai-save-result role="status">Cấu hình được lưu trong TiDB và giữ nguyên sau khi Render khởi động lại. Khóa API vẫn chỉ lấy từ biến môi trường.</span></div>
    </section>
  `;
}

function assistantMetric(label, value, tone = "") {
  return `<div class="ai-metric ${tone}"><span>${escapeSettingText(label)}</span><strong>${escapeSettingText(value)}</strong></div>`;
}

function escapeSettingText(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

async function checkAssistantConnection(root, button) {
  const result = root.querySelector("[data-ai-connection-result]");
  button.disabled = true;
  if (result) result.textContent = "Đang kiểm tra model…";
  try {
    const response = await chatbotService.checkConnection();
    const available = (response.data?.models || []).filter((model) => model.available && model.supportsGenerateContent).map((model) => model.id);
    if (result) result.textContent = available.length ? `Kết nối tốt: ${available.join(", ")}. Chỉ kiểm tra metadata, không gọi sinh nội dung.` : "Chưa có model nào sẵn sàng. Hãy kiểm tra khóa và quyền truy cập API trên Render.";
  } catch (error) {
    if (result) result.textContent = error?.message || "Không thể kiểm tra kết nối.";
  } finally {
    button.disabled = false;
  }
}

async function saveAssistantConfig(root, button, options = {}) {
  const result = root.querySelector("[data-ai-save-result]");
  const enabled = root.querySelector("[data-ai-enabled]");
  const instruction = root.querySelector("[data-ai-instruction]");
  if (!enabled || !button || button.disabled) return;
  const requestedEnabled = Boolean(enabled.checked);
  button.disabled = true;
  enabled.disabled = true;
  if (result) result.textContent = "Đang lưu cấu hình…";
  try {
    const response = await chatbotService.updateConfig({ enabled: requestedEnabled, systemInstruction: String(instruction?.value || "") });
    if (result) result.textContent = response.message || "Đã lưu cấu hình vào TiDB.";
    notifySuccess(options.changedByToggle
      ? requestedEnabled ? "Đã bật trả lời bằng Gemini." : "Đã tắt Gemini; chatbot hiện tại tiếp tục phục vụ khách."
      : "Đã cập nhật cấu hình N&L AI Assistant.");
    await loadAssistantConfig(root);
  } catch (error) {
    if (options.changedByToggle && enabled.isConnected) enabled.checked = Boolean(options.previousEnabled);
    if (result) result.textContent = error?.message || "Không thể lưu cấu hình.";
    notifyError(error?.message || "Không thể cập nhật cấu hình AI.");
  } finally {
    if (button.isConnected) button.disabled = false;
    if (enabled.isConnected) enabled.disabled = false;
  }
}

function renderGeneralSection() {
  const rows = [
    ["Tên hệ thống", "N&L Store Admin", false],
    ["Tên cửa hàng", "N&L Store", false],
    ["Ngôn ngữ", "Tiếng Việt", true],
    ["Múi giờ", "Asia/Ho_Chi_Minh", true],
    ["Định dạng tiền", "VND", true]
  ];

  return `
    ${renderPageSectionIntro("Cài đặt chung", "Quản lý thông tin cơ bản của hệ thống quản trị.")}
    <section class="settings-section-card" aria-labelledby="settings-system-info-title">
      <div class="settings-section-card-header">
        <p>THÔNG TIN HỆ THỐNG</p>
        <h3 id="settings-system-info-title">Thông tin cơ bản của hệ thống quản trị.</h3>
      </div>
      <div class="settings-info-list">
        ${rows.map(([label, value, badge]) => `
          <div class="setting-row">
            <div class="setting-label">${label}</div>
            <div class="setting-value">${badge ? `<span class="settings-neutral-badge">${value}</span>` : value}</div>
          </div>
        `).join("")}
      </div>
    </section>
  `;
}

function renderAppearanceSection() {
  const mode = getStoredThemeMode();
  const options = [
    ["light", "Sáng", "Giao diện sáng cho môi trường văn phòng.", "fa-sun"],
    ["dark", "Tối", "Giảm chói khi làm việc thiếu sáng.", "fa-moon"],
    ["system", "Theo hệ thống", "Tự đồng bộ với thiết bị.", "fa-display"]
  ];

  return `
    ${renderPageSectionIntro("Giao diện", "Chọn chế độ hiển thị của trang quản trị.")}
    <section class="settings-section-card">
      <div class="settings-choice-grid" role="radiogroup" aria-label="Chế độ giao diện">
        ${options.map(([value, label, description, icon]) => `
          <label class="settings-choice ${mode === value ? "is-active" : ""}">
            <input type="radio" name="themeMode" value="${value}" data-theme-mode ${mode === value ? "checked" : ""}>
            <span class="settings-choice-icon"><i class="fa-solid ${icon}" aria-hidden="true"></i></span>
            <span class="settings-choice-copy"><strong>${label}</strong><small>${description}</small></span>
          </label>
        `).join("")}
      </div>
    </section>
  `;
}

function renderNotificationsSection() {
  const options = [
    ["newOrders", "Đơn hàng mới", "Thông báo khi hệ thống nhận đơn hàng mới."],
    ["payments", "Thanh toán", "Thông báo khi trạng thái thanh toán thay đổi."],
    ["lowStock", "Tồn kho thấp", "Cảnh báo khi sản phẩm gần hết hàng."],
    ["system", "Hệ thống", "Nhận cập nhật quan trọng trong trang quản trị."]
  ];

  return `
    ${renderPageSectionIntro("Thông báo", "Tùy chọn cảnh báo hiển thị trong khu vực quản trị.")}
    <section class="settings-section-card">
      <div class="settings-switch-list">
        ${options.map(([name, label, description]) => `
          <label class="settings-toggle setting-row">
            <span class="setting-copy"><strong>${label}</strong><small>${description}</small></span>
            <input type="checkbox" name="${name}" data-notification-pref ${notificationDraft[name] ? "checked" : ""}>
            <i aria-hidden="true"></i>
          </label>
        `).join("")}
      </div>
      <div class="settings-actions">
        <button class="settings-secondary-button" type="button" data-settings-reset-notifications>Khôi phục</button>
        <button class="settings-save-button" type="button" data-settings-save-notifications>
          <i class="fa-regular fa-floppy-disk" aria-hidden="true"></i>
          <span>Lưu thay đổi</span>
        </button>
      </div>
    </section>
  `;
}

function renderSecuritySection() {
  return `
    ${renderPageSectionIntro("Bảo mật", "Cập nhật mật khẩu đăng nhập cho tài khoản quản trị.")}
    <section class="settings-section-card">
      <form class="settings-password-form" data-settings-password-form>
        ${renderPasswordField("Mật khẩu hiện tại", "current_password", "current-password")}
        ${renderPasswordField("Mật khẩu mới", "newPassword", "new-password")}
        ${renderPasswordField("Xác nhận mật khẩu mới", "confirmPassword", "new-password")}
        <div class="settings-form-message" data-settings-password-message></div>
        <div class="settings-actions">
          <button class="settings-save-button" type="submit" data-settings-password-submit>
            <i class="fa-solid fa-key" aria-hidden="true"></i>
            <span>Đổi mật khẩu</span>
          </button>
        </div>
      </form>
    </section>
  `;
}

function renderPageSectionIntro(title, description) {
  return `
    <div class="settings-content-header">
      <div>
        <p>${title}</p>
        <h2>${description}</h2>
      </div>
    </div>
  `;
}

function renderPasswordField(label, name, autocomplete) {
  return `
    <label>
      <span>${label}</span>
      <span class="settings-password-control">
        <input type="password" name="${name}" autocomplete="${autocomplete}" minlength="8" required>
        <button type="button" aria-label="Hiện mật khẩu" data-password-toggle>
          <i class="fa-regular fa-eye" aria-hidden="true"></i>
        </button>
      </span>
    </label>
  `;
}

function saveNotificationPreferences(root) {
  localStorage.setItem(NOTIFICATION_STORAGE_KEY, JSON.stringify(notificationDraft));
  notificationInitial = { ...notificationDraft };
  updateNotificationActions(root);
  notifySuccess("Đã lưu cài đặt.");
}

function resetNotificationPreferences(root) {
  if (!window.confirm("Khôi phục mặc định cho tùy chọn thông báo?")) return;
  notificationDraft = { ...DEFAULT_NOTIFICATIONS };
  notificationInitial = { ...notificationDraft };
  localStorage.setItem(NOTIFICATION_STORAGE_KEY, JSON.stringify(notificationDraft));
  renderActiveSection(root);
  notifySuccess("Đã khôi phục cài đặt thông báo.");
}

async function submitPasswordChange(root, form) {
  const message = root.querySelector("[data-settings-password-message]");
  const button = root.querySelector("[data-settings-password-submit]");
  const payload = {
    current_password: String(form.elements.current_password.value || ""),
    newPassword: String(form.elements.newPassword.value || ""),
    confirmPassword: String(form.elements.confirmPassword.value || "")
  };

  if (!payload.current_password) {
    showPasswordMessage(message, "Vui lòng nhập mật khẩu hiện tại.", true);
    return;
  }

  if (!payload.newPassword) {
    showPasswordMessage(message, "Vui lòng nhập mật khẩu mới.", true);
    return;
  }

  if (!payload.confirmPassword) {
    showPasswordMessage(message, "Vui lòng xác nhận mật khẩu mới.", true);
    return;
  }

  if (payload.newPassword === payload.current_password) {
    showPasswordMessage(message, "Mật khẩu mới phải khác mật khẩu hiện tại.", true);
    return;
  }

  if (payload.newPassword !== payload.confirmPassword) {
    showPasswordMessage(message, "Xác nhận mật khẩu mới không khớp.", true);
    return;
  }

  if (!isStrongSettingsPassword(payload.newPassword)) {
    showPasswordMessage(message, "Mật khẩu mới cần ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.", true);
    return;
  }

  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  showPasswordMessage(message, "", false);

  try {
    await userService.changePassword(payload);
    form.reset();
    showPasswordMessage(message, "Đổi mật khẩu thành công.", false);
    notifySuccess("Đổi mật khẩu thành công.");
  } catch (error) {
    const text = getPasswordChangeErrorMessage(error);
    showPasswordMessage(message, text, true);
    notifyError(text);
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

function isStrongSettingsPassword(password) {
  return /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^\dA-Za-z]).{8,}$/.test(password);
}

function getPasswordChangeErrorMessage(error) {
  if (error?.code === "CURRENT_PASSWORD_INVALID" || error?.status === 401) {
    return "Mật khẩu hiện tại không chính xác.";
  }
  if (error?.code === "PASSWORD_REUSED" || error?.status === 409) {
    return "Mật khẩu mới phải khác mật khẩu hiện tại.";
  }
  if (error?.code === "PASSWORD_CONFIRMATION_MISMATCH") {
    return "Xác nhận mật khẩu mới không khớp.";
  }
  if (error?.code === "PASSWORD_POLICY_INVALID" || error?.code === "PASSWORD_TOO_SHORT") {
    return error.message || "Mật khẩu mới không hợp lệ.";
  }
  return "Không thể đổi mật khẩu. Vui lòng thử lại.";
}
function togglePasswordVisibility(button) {
  const input = button.closest(".settings-password-control")?.querySelector("input");
  const icon = button.querySelector("i");
  if (!input || !icon) return;

  const visible = input.type === "text";
  input.type = visible ? "password" : "text";
  button.setAttribute("aria-label", visible ? "Hiện mật khẩu" : "Ẩn mật khẩu");
  icon.className = `fa-regular ${visible ? "fa-eye" : "fa-eye-slash"}`;
}

function updateNotificationActions(root) {
  const saveButton = root.querySelector("[data-settings-save-notifications]");
  const resetButton = root.querySelector("[data-settings-reset-notifications]");
  const changed = JSON.stringify(notificationDraft) !== JSON.stringify(notificationInitial);
  if (saveButton) saveButton.disabled = !changed;
  if (resetButton) resetButton.disabled = JSON.stringify(notificationDraft) === JSON.stringify(DEFAULT_NOTIFICATIONS);
}

function showPasswordMessage(element, text, isError) {
  if (!element) return;
  element.textContent = text;
  element.classList.toggle("is-error", Boolean(isError));
}

function loadNotificationPreferences() {
  try {
    return {
      ...DEFAULT_NOTIFICATIONS,
      ...JSON.parse(localStorage.getItem(NOTIFICATION_STORAGE_KEY) || "{}")
    };
  } catch {
    return { ...DEFAULT_NOTIFICATIONS };
  }
}
