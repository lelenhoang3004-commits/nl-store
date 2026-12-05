import { loadTemplate } from "../router/template-cache.js";
import { apiClient } from "../services/api/index.js";
import { notifyError, notifySuccess } from "../../assets/js/notify.js";

const state = { root: null, dashboard: null, members: [], page: 1, limit: 12, total: 0, search: "", tier: "all", selectedMember: null, timer: null, requestId: 0 };
const tierLabels = { member: "Member", silver: "Silver", gold: "Gold", diamond: "Diamond" };
export async function createRewardsPage() { return loadTemplate(new URL("./index.html?v=20261205-rewards-v2", import.meta.url)); }
export function initRewardsPage(root = document) { state.root = root; bind(root); void loadDashboard(root); void loadMembers(root); return () => { clearTimeout(state.timer); state.requestId++; state.root = null; }; }
function bind(root) {
  root.querySelector("[data-rewards-policy-save]")?.addEventListener("click", () => void savePolicy(root));
  root.querySelector("[data-rewards-filter]")?.addEventListener("click", () => { state.page = 1; state.tier = root.querySelector("[data-rewards-tier-filter]")?.value || "all"; state.search = root.querySelector("[data-rewards-search]")?.value.trim() || ""; void loadMembers(root); });
  root.querySelector("[data-rewards-search]")?.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); root.querySelector("[data-rewards-filter]")?.click(); } });
  root.querySelector("[data-rewards-pagination]")?.addEventListener("click", (event) => { const button = event.target.closest("[data-rewards-page]"); if (!button || button.disabled) return; state.page = Number(button.dataset.rewardsPage); void loadMembers(root); });
  root.querySelector("[data-rewards-members]")?.addEventListener("click", (event) => { const button = event.target.closest("[data-rewards-member]"); if (button) void openMember(root, Number(button.dataset.rewardsMember)); });
  root.querySelectorAll("[data-rewards-close]").forEach((button) => button.addEventListener("click", () => closeMember(root)));
  root.querySelector("[data-rewards-modal]")?.addEventListener("click", (event) => { if (event.target === event.currentTarget) closeMember(root); });
  root.querySelector("[data-rewards-adjust-form]")?.addEventListener("submit", (event) => { event.preventDefault(); void adjustMemberPoints(root); });
  root.querySelector("[data-rewards-vouchers]")?.addEventListener("change", (event) => { const select = event.target.closest("[data-tier-voucher]"); if (select) void saveTierVouchers(root, select); });
}
async function loadDashboard(root) {
  try {
    const response = await apiClient.get("/admin/rewards/dashboard", { showLoading: false });
    if (!root.isConnected) return;
    state.dashboard = response.data || {};
    renderDashboard(root); renderPolicy(root); renderVouchers(root);
  } catch (error) { root.querySelector("[data-rewards-stats]").innerHTML = `<div class="rewards-load-error">${esc(error.message || "Không thể tải dữ liệu Rewards.")} <button data-rewards-retry type="button">Thử lại</button></div>`; root.querySelector("[data-rewards-retry]")?.addEventListener("click", () => void loadDashboard(root)); }
}
async function loadMembers(root) {
  const requestId = ++state.requestId; const body = root.querySelector("[data-rewards-members]");
  if (!state.members.length) body.innerHTML = '<tr><td colspan="6" class="rewards-table-message">Đang tải thành viên…</td></tr>';
  try {
    const response = await apiClient.get("/admin/rewards/members", { params: { page: state.page, limit: state.limit, search: state.search, tier: state.tier }, showLoading: false });
    if (!root.isConnected || requestId !== state.requestId) return;
    state.members = response.data?.items || []; state.total = Number(response.data?.pagination?.total || 0); renderMembers(root); renderPagination(root);
  } catch (error) { if (requestId === state.requestId) body.innerHTML = `<tr><td colspan="6" class="rewards-table-message is-error">${esc(error.message || "Không thể tải danh sách.")}</td></tr>`; }
}
function renderDashboard(root) {
  const d = state.dashboard || {}; const tiers = d.tiers || [];
  root.querySelector("[data-rewards-stats]").innerHTML = [
    stat("fa-users", "Tổng thành viên", d.totalMembers, "Khách hàng đã đăng ký", "blue"),
    stat("fa-wallet", "Điểm khả dụng", d.availablePoints, `${fmt(d.pendingPoints)} điểm đang chờ`, "violet"),
    stat("fa-arrow-up-right-dots", "Điểm đã phát hành", d.pointsIssued, "Gồm điểm chờ xác nhận", "green"),
    stat("fa-ticket", "Điểm đã quy đổi", d.pointsRedeemed, "Theo sổ giao dịch", "orange"),
    stat("fa-tags", "Ưu đãi từ điểm", d.loyaltyDiscountValueVnd, "Giá trị điểm đã áp dụng trên đơn", "orange", true)
  ].join("");
  const tierCards = tiers.map((tier) => `<span class="rewards-tier-count"><i class="rewards-tier-dot is-${esc(tier.tierCode)}"></i>${esc(tier.displayName)} <b>${fmt(tier.memberCount)}</b></span>`).join("");
  root.querySelector(".rewards-tier-counts")?.remove();
  root.querySelector("[data-rewards-stats]").insertAdjacentHTML("afterend", `<div class="rewards-tier-counts">${tierCards}</div>`);
}
function renderPolicy(root) {
  const policy = state.dashboard?.policy || {}; const settings = policy.settings || {}; const form = root.querySelector("[data-rewards-policy-form]");
  for (const key of ["pointValueVnd", "maxRedemptionPercent", "pointExpiryDays"]) if (form.elements[key]) form.elements[key].value = settings[key] ?? "";
  form.elements.birthdayVoucherValidDays.value = settings.birthdayVoucherValidDays ?? 30;
  form.elements.birthdayVoucherTemplateId.innerHTML = `<option value="">Chưa cấu hình voucher sinh nhật</option>${(state.dashboard?.vouchers || []).map((voucher) => `<option value="${Number(voucher.id)}" ${Number(settings.birthdayVoucherTemplateId) === Number(voucher.id) ? "selected" : ""}>${esc(voucher.code)} · ${esc(voucher.name)}</option>`).join("")}`;
  form.elements.isEnabled.checked = settings.isEnabled !== false;
  root.querySelector("[data-rewards-tiers]").innerHTML = (policy.tiers || []).map((tier) => `<article class="rewards-tier-card is-${esc(tier.tierCode)}"><header><span class="rewards-tier-icon"><i class="fa-solid ${tierIcon(tier.tierCode)}"></i></span><div><small>HẠNG THÀNH VIÊN</small><h3>${esc(tier.displayName)}</h3></div><span class="rewards-rate-badge">${fmt(tier.earnRatePercent)}%</span></header><label><span>Ngưỡng chi tiêu (đ)</span><input type="number" data-tier-minimum="${esc(tier.tierCode)}" min="0" step="100000" value="${Number(tier.minimumSpend)}" ${tier.tierCode === "member" ? "readonly" : ""}></label><label><span>Tỷ lệ tích điểm (%)</span><input type="number" data-tier-rate="${esc(tier.tierCode)}" min="0" max="100" step="0.1" value="${Number(tier.earnRatePercent)}"></label><label><span>Giảm phí vận chuyển (%) · mặc định 0%</span><input type="number" data-tier-shipping="${esc(tier.tierCode)}" min="0" max="100" step="1" value="${Number(tier.shippingDiscountPercent || 0)}"></label><label><span>Quyền lợi, mỗi dòng một mục</span><textarea data-tier-perks="${esc(tier.tierCode)}" rows="3">${esc((tier.perks || []).join("\n"))}</textarea></label></article>`).join("");
}
function renderVouchers(root) {
  const d = state.dashboard || {}; const assigned = new Map();
  for (const item of d.tierVouchers || []) { if (!assigned.has(item.tierCode)) assigned.set(item.tierCode, new Set()); assigned.get(item.tierCode).add(Number(item.voucherId)); }
  root.querySelector("[data-rewards-vouchers]").innerHTML = (d.policy?.tiers || []).map((tier) => `<label class="rewards-voucher-tier is-${esc(tier.tierCode)}"><span><b>${esc(tier.displayName)}</b><small>Voucher dành cho thành viên hạng ${esc(tier.displayName)}</small></span><select multiple data-tier-voucher="${esc(tier.tierCode)}" aria-label="Voucher hạng ${esc(tier.displayName)}">${(d.vouchers || []).map((voucher) => `<option value="${voucher.id}" ${(assigned.get(tier.tierCode)?.has(Number(voucher.id)) ? "selected" : "")}>${esc(voucher.code)} · ${esc(voucher.name)}</option>`).join("")}</select><small>Giữ Ctrl hoặc Command để chọn nhiều voucher. Tự lưu khi thay đổi.</small></label>`).join("") || '<p class="rewards-empty">Chưa có voucher đang hoạt động để gắn vào hạng.</p>';
}
function renderMembers(root) {
  const body = root.querySelector("[data-rewards-members]");
  body.innerHTML = state.members.length ? state.members.map((member) => `<tr><td><div class="rewards-member-name"><span>${esc(initials(member.name || member.email))}</span><div><b>${esc(member.name || "Khách hàng")}</b><small>${esc(member.email || "")} · #${member.userId}</small></div></div></td><td><span class="rewards-tier-pill is-${esc(member.tierCode)}">${esc(tierLabels[member.tierCode] || member.tierCode)}</span></td><td>${currency(member.lifetimeSpend)}</td><td><b class="rewards-points">${fmt(member.availablePoints)}</b></td><td>${fmt(member.pendingPoints)}</td><td><button type="button" class="rewards-secondary rewards-view-button" data-rewards-member="${member.userId}"><i class="fa-regular fa-folder-open"></i> Ví &amp; lịch sử</button></td></tr>`).join("") : '<tr><td colspan="6" class="rewards-table-message">Không tìm thấy khách hàng phù hợp.</td></tr>';
}
function renderPagination(root) { const pages = Math.ceil(state.total / state.limit); root.querySelector("[data-rewards-pagination]").innerHTML = pages > 1 ? `<button type="button" data-rewards-page="${state.page - 1}" ${state.page <= 1 ? "disabled" : ""}>Trước</button><span>Trang ${state.page} / ${pages} · ${fmt(state.total)} khách hàng</span><button type="button" data-rewards-page="${state.page + 1}" ${state.page >= pages ? "disabled" : ""}>Tiếp</button>` : `<span>${fmt(state.total)} khách hàng</span>`; }
async function savePolicy(root) {
  const form = root.querySelector("[data-rewards-policy-form]"); const tiers = (state.dashboard?.policy?.tiers || []).map((tier) => ({ tierCode: tier.tierCode, displayName: tier.displayName, minimumSpend: Number(root.querySelector(`[data-tier-minimum="${tier.tierCode}"]`)?.value), earnRatePercent: Number(root.querySelector(`[data-tier-rate="${tier.tierCode}"]`)?.value), shippingDiscountPercent: Number(root.querySelector(`[data-tier-shipping="${tier.tierCode}"]`)?.value || 0), perks: String(root.querySelector(`[data-tier-perks="${tier.tierCode}"]`)?.value || "").split("\n").map((item) => item.trim()).filter(Boolean), isActive: true }));
  const button = root.querySelector("[data-rewards-policy-save]"); button.disabled = true;
  try { await apiClient.put("/admin/rewards/policy", { settings: { pointValueVnd: Number(form.elements.pointValueVnd.value), maxRedemptionPercent: Number(form.elements.maxRedemptionPercent.value), pointExpiryDays: Number(form.elements.pointExpiryDays.value), birthdayVoucherTemplateId: form.elements.birthdayVoucherTemplateId.value || null, birthdayVoucherValidDays: Number(form.elements.birthdayVoucherValidDays.value), isEnabled: form.elements.isEnabled.checked }, tiers }, { showLoading: false }); notifySuccess("Đã lưu chính sách N&L Rewards."); await loadDashboard(root); }
  catch (error) { notifyError(error.message || "Không thể lưu chính sách."); } finally { button.disabled = false; }
}
async function saveTierVouchers(root, select) { const tierCode = select.dataset.tierVoucher; const voucherIds = [...select.selectedOptions].map((option) => Number(option.value)); select.disabled = true; try { const response = await apiClient.put(`/admin/rewards/tiers/${tierCode}/vouchers`, { voucherIds }, { showLoading: false }); state.dashboard.tierVouchers = response.data?.vouchers || []; renderVouchers(root); notifySuccess(`Đã cập nhật voucher hạng ${tierLabels[tierCode]}.`); } catch (error) { notifyError(error.message || "Không thể lưu voucher theo hạng."); } finally { select.disabled = false; } }
async function openMember(root, userId) { state.selectedMember = userId; const modal = root.querySelector("[data-rewards-modal]"); modal.hidden = false; root.querySelector("[data-rewards-member-ledger]").innerHTML = '<div class="rewards-modal-loading">Đang tải ví…</div>'; try { const response = await apiClient.get(`/admin/rewards/members/${userId}`, { showLoading: false }); const data = response.data || {}; const member = data.member || {}; const wallet = data.wallet || {}; root.querySelector("[data-rewards-member-summary]").textContent = `${member.name || member.email} · ${tierLabels[member.tierCode] || member.tierCode} · ${fmt(member.availablePoints)} điểm khả dụng · ${currency(member.lifetimeSpend)} chi tiêu`; root.querySelector("[data-rewards-member-ledger]").innerHTML = (wallet.ledger?.items || []).map((row) => `<article><span class="rewards-ledger-icon is-${row.pointsDelta > 0 ? "positive" : row.pointsDelta < 0 ? "negative" : "neutral"}"><i class="fa-solid ${row.pointsDelta > 0 ? "fa-arrow-down" : row.pointsDelta < 0 ? "fa-arrow-up" : "fa-rotate"}"></i></span><div><b>${eventLabel(row.eventType)}</b><small>${esc(row.reason || "Giao dịch điểm")} · ${date(row.createdAt)}</small></div><strong class="${row.pointsDelta > 0 ? "is-positive" : row.pointsDelta < 0 ? "is-negative" : ""}">${row.pointsDelta > 0 ? "+" : ""}${fmt(row.pointsDelta)}</strong></article>`).join("") || '<div class="rewards-empty">Chưa có giao dịch điểm.</div>'; } catch (error) { root.querySelector("[data-rewards-member-ledger]").innerHTML = `<div class="rewards-empty is-error">${esc(error.message || "Không thể tải ví.")}</div>`; } }
function closeMember(root) { root.querySelector("[data-rewards-modal]").hidden = true; state.selectedMember = null; root.querySelector("[data-rewards-adjust-form]")?.reset(); }
async function adjustMemberPoints(root) { if (!state.selectedMember) return; const form = root.querySelector("[data-rewards-adjust-form]"); const button = form.querySelector("[data-rewards-adjust-submit]"); const points = Number(form.elements.points.value); button.disabled = true; try { await apiClient.post(`/admin/rewards/members/${state.selectedMember}/adjustments`, { points, reason: form.elements.reason.value.trim() }, { showLoading: false }); notifySuccess("Đã ghi nhận điều chỉnh điểm và nhật ký."); form.reset(); await openMember(root, state.selectedMember); await loadMembers(root); await loadDashboard(root); } catch (error) { notifyError(error.message || "Không thể điều chỉnh điểm."); } finally { button.disabled = false; } }
function stat(icon, title, value, note, color, isMoney = false) { return `<article><span class="rewards-stat-icon is-${color}"><i class="fa-solid ${icon}"></i></span><div><small>${title}</small><strong>${isMoney ? currency(value) : fmt(value)}</strong><em>${note}</em></div></article>`; }
function tierIcon(tier) { return ({ member: "fa-user", silver: "fa-medal", gold: "fa-crown", diamond: "fa-gem" })[tier] || "fa-star"; }
function eventLabel(type) { return ({ earn: "Tích điểm", pending_earn: "Điểm chờ", redeem: "Đổi điểm", cancellation_refund: "Hoàn điểm", refund_reversal: "Điều chỉnh hoàn tiền", admin_adjustment: "Admin điều chỉnh", expiry: "Điểm hết hạn" })[type] || type; }
function initials(value = "NL") { return String(value).split(/[\s@]+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join(""); }
function fmt(value) { return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(Number(value || 0)); }
function currency(value) { return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0)); }
function date(value) { const parsed = value ? new Date(value) : null; return parsed && !Number.isNaN(parsed.getTime()) ? parsed.toLocaleString("vi-VN") : "—"; }
function esc(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]); }
