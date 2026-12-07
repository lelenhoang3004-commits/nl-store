import { customerAuth } from "../../assets/js/customer-auth.js?v=20261207-customer-session-v1";
import { customerCart } from "../../assets/js/customer-cart.js?v=20261206-mix-match-v1";
import { notifyError, notifySuccess, notifyWarning } from "../../../assets/js/notify.js";
import { getCsrfToken } from "../../../assets/js/csrf-token.js?v=20261202-csrf-v1";

const STORAGE_KEY = "nl-store-chatbot-history";
const CONVERSATION_KEY = "nl-store-chatbot-conversation-id";
const POSITION_KEY = "nl-store-chatbot-position";
const AVATAR_URL = "./assets/images/chatbotai.webp";
const MAX_MESSAGES = 30;
const EDGE_PADDING = 12;
const DRAG_THRESHOLD = 8;
const DEFAULT_SUGGESTIONS = [
  "Tìm sản phẩm",
  "Sản phẩm mới",
  "Sản phẩm bán chạy",
  "Voucher hiện có",
  "Kiểm tra đơn hàng",
  "Phí vận chuyển",
  "Thanh toán",
  "Đổi trả",
  "Chính sách bảo hành",
  "Tư vấn size",
  "Thời gian giao hàng",
  "Liên hệ hỗ trợ"
];
const COLLAPSED_SUGGESTION_COUNT = 2;
const WELCOME_MESSAGE = "Xin chào! Mình là Mimi, trợ lý AI của N&L Store. Mình có thể giúp bạn tìm sản phẩm, tư vấn kích thước, kiểm tra đơn hàng và giải đáp chính sách của cửa hàng. Bạn cần hỗ trợ gì ạ?";

let chatbotState = {
  root: null,
  messages: [],
  isSending: false,
  activeRequest: null,
  conversationId: "",
  drag: null,
  suggestionDrag: null,
  suppressSuggestionClick: false,
  suggestionsExpanded: false,
  currentSuggestions: DEFAULT_SUGGESTIONS
};
let collisionCheckScheduled = false;
let collisionCheckTimer = 0;
let conversationGeneration = 0;

window.addEventListener("fashion-customer-auth-changed", (event) => {
  if (!["login", "logout", "guest", "storage-sync"].includes(String(event?.detail?.reason || ""))) return;
  conversationGeneration += 1;
  chatbotState.activeRequest?.abort();
  chatbotState.activeRequest = null;
  chatbotState.conversationId = getConversationId();
  chatbotState.messages = loadMessages();
  if (!chatbotState.messages.length) chatbotState.messages = [createMessage("bot", WELCOME_MESSAGE)];
  chatbotState.isSending = false;
  // Remove legacy unscoped threads so an older build cannot leak them across accounts.
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(CONVERSATION_KEY);
  persistMessages();
  if (chatbotState.root) {
    setSending(false);
    renderMessages();
  }
});

export function initCustomerChatbot() {
  if (document.querySelector("[data-nl-chatbot]")) return;

  chatbotState.conversationId = getConversationId();
  chatbotState.messages = loadMessages();
  if (!chatbotState.messages.length) {
    chatbotState.messages = [createMessage("bot", WELCOME_MESSAGE)];
    persistMessages();
  }

  document.body.insertAdjacentHTML("beforeend", createChatbotHtml());
  chatbotState.root = document.querySelector("[data-nl-chatbot]");
  applySavedPosition();
  bindChatbotEvents();
  renderMessages();
  renderSuggestions(DEFAULT_SUGGESTIONS);
  syncChatbotViewport();
  syncFloatingActionCollision();
}

function createChatbotHtml() {
  return `
    <section class="nl-chatbot" data-nl-chatbot>
      <div class="nl-chatbot-panel" role="dialog" aria-modal="false" aria-label="Mimi - Trợ lý AI của N&L Store">
        <header class="nl-chatbot-header">
          <div class="nl-chatbot-avatar"><span class="nl-chatbot-online-dot" aria-hidden="true"></span>${avatarImage()}</div>
          <div class="nl-chatbot-title"><strong>Mimi - Trợ lý AI</strong><span><i class="nl-chatbot-status-dot" aria-hidden="true"></i>Đang hoạt động</span></div>
          <button class="nl-chatbot-new" type="button" data-chatbot-clear aria-label="Tạo cuộc trò chuyện mới" title="Cuộc trò chuyện mới"><i class="fa-regular fa-pen-to-square" aria-hidden="true"></i></button>
          <button class="nl-chatbot-reset" type="button" data-chatbot-reset aria-label="Đưa chatbot về vị trí mặc định"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i></button>
          <button class="nl-chatbot-close" type="button" data-chatbot-close aria-label="Đóng chatbot"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </header>
        <div class="nl-chatbot-messages" data-chatbot-messages aria-live="polite"></div>
        <div class="nl-chatbot-footer">
          <div class="nl-chatbot-suggestions" data-chatbot-suggestions></div>
          <form class="nl-chatbot-form" data-chatbot-form>
            <textarea class="nl-chatbot-input" data-chatbot-input maxlength="1000" rows="1" placeholder="Nhập câu hỏi của bạn..." aria-label="Nội dung tin nhắn"></textarea>
            <span class="nl-chatbot-actions"><button class="nl-chatbot-send" type="submit" data-chatbot-send aria-label="Gửi tin nhắn"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i></button><button class="nl-chatbot-stop" type="button" data-chatbot-stop aria-label="Dừng câu trả lời"><i class="fa-solid fa-stop" aria-hidden="true"></i></button></span>
          </form>
        </div>
      </div>
      <span class="nl-chatbot-zalo-label" aria-hidden="true"><i class="fa-solid fa-bolt"></i> LIÊN HỆ NHANH</span>
      <a class="nl-chatbot-zalo-contact" href="https://zalo.me/0793244405" target="_blank" rel="noopener noreferrer" aria-label="Liên hệ N&amp;L Store qua Zalo, số 0793 244 405" title="Nhắn tin khẩn cấp qua Zalo"><span class="nl-chatbot-zalo-mark" aria-hidden="true">Z</span><span class="nl-chatbot-zalo-copy"><strong>Zalo</strong><small>Hỗ trợ nhanh</small></span><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a>
      <button class="nl-chatbot-label" type="button" data-chatbot-label aria-label="Mở hỗ trợ">HỖ TRỢ</button>
      <button class="nl-chatbot-toggle" type="button" data-chatbot-toggle aria-label="Mở trò chuyện với Mimi">${avatarImage()}</button>
    </section>
  `;
}

function bindChatbotEvents() {
  const root = chatbotState.root;
  if (!root || root.dataset.eventsBound === "true") return;
  root.dataset.eventsBound = "true";

  const form = root.querySelector("[data-chatbot-form]");
  const input = root.querySelector("[data-chatbot-input]");
  const toggle = root.querySelector("[data-chatbot-toggle]");
  const label = root.querySelector("[data-chatbot-label]");

  toggle?.addEventListener("pointerdown", handleDragStart);
  toggle?.addEventListener("click", (event) => {
    if (chatbotState.drag?.suppressClick) {
      event.preventDefault();
      chatbotState.drag.suppressClick = false;
      return;
    }
    toggleChatbot();
  });
  label?.addEventListener("click", toggleChatbot);

  root.querySelector("[data-chatbot-close]")?.addEventListener("click", () => root.classList.remove("is-open"));
  root.querySelector("[data-chatbot-clear]")?.addEventListener("click", clearConversation);
  root.querySelector("[data-chatbot-stop]")?.addEventListener("click", stopAnswer);
  root.querySelector("[data-chatbot-messages]")?.addEventListener("click", handleMessageAction);
  root.querySelector("[data-chatbot-reset]")?.addEventListener("click", resetPosition);
  const suggestions = root.querySelector("[data-chatbot-suggestions]");
  suggestions?.addEventListener("click", handleSuggestionClick);
  suggestions?.addEventListener("pointerdown", handleSuggestionPointerDown);
  root.querySelector("[data-chatbot-messages]")?.addEventListener("change", handleProductVariantChange);

  input?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    form?.requestSubmit();
  });

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage(input?.value || "");
  });

  window.addEventListener("resize", clampPositionToViewport);
  input?.addEventListener("focus", syncChatbotViewport);
  input?.addEventListener("blur", syncChatbotViewport);
  window.visualViewport?.addEventListener("resize", syncChatbotViewport);
  window.visualViewport?.addEventListener("scroll", syncChatbotViewport);
  window.addEventListener("scroll", deferFloatingActionCollision, { passive: true });
  window.addEventListener("resize", syncFloatingActionCollision);
  window.addEventListener("hashchange", syncFloatingActionCollision);
  new MutationObserver(syncFloatingActionCollision).observe(document.body, { childList: true, subtree: true });
}

function handleSuggestionClick(event) {
  if (chatbotState.suppressSuggestionClick) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }

  const moreButton = event.target.closest("[data-chatbot-more]");
  if (moreButton) {
    chatbotState.suggestionsExpanded = !chatbotState.suggestionsExpanded;
    renderSuggestions();
    return;
  }

  const button = event.target.closest("[data-chatbot-suggestion]");
  if (button) sendMessage(button.dataset.chatbotSuggestion || button.textContent || "");
}

function handleSuggestionPointerDown(event) {
  if (event.pointerType !== "mouse" || event.button !== 0) return;
  chatbotState.suggestionDrag = {
    pointerId: event.pointerId,
    container: event.currentTarget,
    startX: event.clientX,
    startY: event.clientY,
    scrollLeft: event.currentTarget.scrollLeft,
    moved: false
  };
  window.addEventListener("pointermove", handleSuggestionPointerMove, { passive: false });
  window.addEventListener("pointerup", handleSuggestionPointerEnd);
  window.addEventListener("pointercancel", handleSuggestionPointerEnd);
}

function handleSuggestionPointerMove(event) {
  const drag = chatbotState.suggestionDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;

  const deltaX = event.clientX - drag.startX;
  const deltaY = event.clientY - drag.startY;
  if (!drag.moved && Math.abs(deltaX) >= 6 && Math.abs(deltaX) > Math.abs(deltaY)) {
    drag.moved = true;
    drag.container.classList.add("is-dragging");
    chatbotState.root?.classList.add("is-suggestion-dragging");
  }
  if (!drag.moved) return;

  event.preventDefault();
  drag.container.scrollLeft = drag.scrollLeft - deltaX;
}

function handleSuggestionPointerEnd(event) {
  const drag = chatbotState.suggestionDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;

  window.removeEventListener("pointermove", handleSuggestionPointerMove);
  window.removeEventListener("pointerup", handleSuggestionPointerEnd);
  window.removeEventListener("pointercancel", handleSuggestionPointerEnd);
  drag.container.classList.remove("is-dragging");
  chatbotState.root?.classList.remove("is-suggestion-dragging");
  chatbotState.suggestionDrag = null;

  if (drag.moved) {
    chatbotState.suppressSuggestionClick = true;
    setTimeout(() => { chatbotState.suppressSuggestionClick = false; }, 0);
  }
}

function toggleChatbot() {
  const root = chatbotState.root;
  if (!root) return;
  root.classList.toggle("is-open");
  if (root.classList.contains("is-open")) {
    scrollToBottom();
  }
  syncChatbotViewport();
  syncFloatingActionCollision();
}

function syncFloatingActionCollision() {
  if (collisionCheckScheduled) return;
  collisionCheckScheduled = true;
  window.requestAnimationFrame(() => {
    collisionCheckScheduled = false;
    const root = chatbotState.root;
    const toggle = root?.querySelector("[data-chatbot-toggle]");
    const label = root?.querySelector("[data-chatbot-label]");
    if (!root || !toggle || root.classList.contains("is-open")) return;

    const zaloContact = root.querySelector(".nl-chatbot-zalo-contact");
    const zaloLabel = root?.querySelector(".nl-chatbot-zalo-label");
    const floatingControls = [toggle, label, zaloContact, zaloLabel]
      .filter((element) => element && window.getComputedStyle(element).display !== "none")
      .map((element) => element.getBoundingClientRect());
    const overlapsAction = [...document.querySelectorAll("[data-page-btn], [data-add-to-cart], [data-buy-now], [data-product-detail-add-to-cart], [data-product-detail-buy-now], [data-checkout-submit]")]
      .some((element) => {
        const style = window.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || element.disabled) return false;
        const action = element.getBoundingClientRect();
        return action.width > 0 && action.height > 0 && floatingControls.some((floating) => (
          floating.left < action.right && floating.right > action.left
          && floating.top < action.bottom && floating.bottom > action.top
        ));
      });
    root.classList.toggle("is-over-action", overlapsAction);
  });
}

function deferFloatingActionCollision() {
  if (collisionCheckTimer) window.clearTimeout(collisionCheckTimer);
  collisionCheckTimer = window.setTimeout(() => {
    collisionCheckTimer = 0;
    syncFloatingActionCollision();
  }, 100);
}

function syncChatbotViewport() {
  const root = chatbotState.root;
  const viewport = window.visualViewport;
  if (!root || !viewport) return;

  const bottomGap = Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height);
  root.style.setProperty("--nl-chatbot-visual-height", `${viewport.height}px`);
  root.style.setProperty("--nl-chatbot-visual-offset", `${viewport.offsetTop}px`);
  root.style.setProperty("--nl-chatbot-keyboard-gap", `${bottomGap}px`);
  root.classList.toggle(
    "is-keyboard-open",
    root.querySelector("[data-chatbot-input]") === document.activeElement && viewport.height < window.innerHeight * 0.82
  );
}

function handleDragStart(event) {
  if (event.button !== undefined && event.button !== 0) return;
  const root = chatbotState.root;
  const rect = root.getBoundingClientRect();
  chatbotState.drag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top,
    moved: false,
    suppressClick: false
  };
  event.currentTarget.setPointerCapture?.(event.pointerId);
  window.addEventListener("pointermove", handleDragMove);
  window.addEventListener("pointerup", handleDragEnd, { once: true });
  window.addEventListener("pointercancel", handleDragEnd, { once: true });
}

function handleDragMove(event) {
  const drag = chatbotState.drag;
  if (!drag || event.pointerId !== drag.pointerId) return;

  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;

  drag.moved = true;
  drag.suppressClick = true;
  chatbotState.root.classList.add("is-dragging");
  setRootPosition(event.clientX - drag.offsetX, event.clientY - drag.offsetY, { persist: false });
}

function handleDragEnd(event) {
  const drag = chatbotState.drag;
  window.removeEventListener("pointermove", handleDragMove);
  if (!drag) return;

  if (drag.moved) {
    event.preventDefault?.();
    chatbotState.drag.suppressClick = true;
    persistPosition();
    setTimeout(() => {
      if (chatbotState.drag) chatbotState.drag.suppressClick = false;
    }, 0);
  }
  chatbotState.root?.classList.remove("is-dragging");
}

async function sendMessage(value) {
  const input = chatbotState.root.querySelector("[data-chatbot-input]");
  const text = sanitizeText(value);
  if (!text || chatbotState.isSending) return;
  const requestGeneration = conversationGeneration;
  const abortController = new AbortController();
  chatbotState.activeRequest = abortController;

  chatbotState.messages.push(createMessage("user", text));
  const answer = createMessage("bot", "");
  chatbotState.messages.push(answer);
  const history = chatbotState.messages.slice(0, -2).filter((message) => message.sender === "user" || message.sender === "bot").slice(-20).map((message) => ({
    role: message.sender === "bot" ? "assistant" : "user",
    text: message.text,
    ...(message.sender === "bot" && message.products?.length ? {
      productIds: message.products.slice(0, 5).map((product) => Number(product.id)).filter((id) => Number.isSafeInteger(id) && id > 0),
      productPrices: message.products.slice(0, 5).map((product) => Number(product.finalPrice || product.salePrice || product.price || 0)).filter((price) => Number.isFinite(price) && price >= 0)
    } : {})
  }));
  trimMessages();
  if (input) input.value = "";
  setSending(true);
  renderMessages({ typing: true });
  persistMessages();

  try {
    const response = await requestChatbotStream({
      message: text,
      conversationId: chatbotState.conversationId,
      history
    }, abortController.signal);
    await readChatbotEvents(response, (event, data) => {
      if (requestGeneration !== conversationGeneration) return;
      if (event === "delta") answer.text += String(data.text || "");
      if (event === "replace") answer.text = String(data.text || "");
      if (event === "final") {
        answer.products = Array.isArray(data.products) ? data.products : [];
        answer.orders = Array.isArray(data.orders) ? data.orders : [];
        answer.vouchers = Array.isArray(data.vouchers) ? data.vouchers : [];
        answer.sizeAdvice = data.sizeAdvice || null;
        answer.mixMatchUrl = typeof data.mixMatchUrl === "string" ? data.mixMatchUrl : "";
        answer.searchOutcome = data.searchOutcome || null;
        answer.missingProductGroups = Array.isArray(data.missingProductGroups) ? data.missingProductGroups : [];
        answer.handoff = Boolean(data.handoffAvailable);
        answer.aiUsed = Boolean(data.aiUsed);
        chatbotState.suggestionsExpanded = false;
        renderSuggestions(Array.isArray(data.suggestions) && data.suggestions.length ? data.suggestions : DEFAULT_SUGGESTIONS);
      }
      scheduleMessageRender();
    });
  } catch (error) {
    if (requestGeneration === conversationGeneration && error?.name === "AbortError") {
      if (!answer.text) answer.text = "Đã dừng câu trả lời.";
    } else if (requestGeneration === conversationGeneration) {
      answer.text = getChatbotErrorMessage(error);
    }
  } finally {
    if (requestGeneration === conversationGeneration) {
      chatbotState.activeRequest = null;
      trimMessages();
      setSending(false);
      renderMessages();
      persistMessages();
    }
  }
}

function stopAnswer() {
  chatbotState.activeRequest?.abort();
}

function handleMessageAction(event) {
  const addButton = event.target.closest("[data-chatbot-add-cart]");
  if (addButton) {
    void addProductToCart(addButton);
    return;
  }
  const button = event.target.closest("[data-chatbot-copy]");
  if (!button) return;
  const message = chatbotState.messages.find((item) => item.id === button.dataset.chatbotCopy);
  if (!message?.text) return;
  navigator.clipboard?.writeText(message.text).then(() => {
    button.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i><span>Đã chép</span>';
    window.setTimeout(() => { if (button.isConnected) button.innerHTML = '<i class="fa-regular fa-copy" aria-hidden="true"></i><span>Sao chép</span>'; }, 1400);
  }).catch(() => {});
}

function handleProductVariantChange(event) {
  const select = event.target.closest("[data-chatbot-variant]");
  if (!select) return;
  const message = chatbotState.messages.find((item) => item.id === select.dataset.chatbotMessage);
  const product = message?.products?.find((item) => String(item.id) === select.dataset.chatbotVariant);
  if (!product) return;
  product.selectedVariantId = select.value || null;
  persistMessages();
  renderMessages();
}

async function addProductToCart(button) {
  const message = chatbotState.messages.find((item) => item.id === button.dataset.chatbotMessage);
  const product = message?.products?.find((item) => String(item.id) === button.dataset.chatbotAddCart);
  if (!product) return;
  if (!customerAuth.isAuthenticated?.()) {
    window.location.hash = "#login?redirect=cart";
    return;
  }
  const availableVariants = (product.variants || []).filter((variant) => variant.status === "active" && Number(variant.stock) > 0);
  const variantId = product.selectedVariantId || (availableVariants.length === 1 ? String(availableVariants[0].id) : "");
  if (product.hasVariants && (!variantId || !availableVariants.some((variant) => String(variant.id) === String(variantId)))) {
    notifyWarning("Vui lòng chọn màu và kích thước còn hàng trước.");
    return;
  }
  if (!product.hasVariants && Number(product.stock) <= 0) {
    notifyWarning("Sản phẩm hiện đã hết hàng.");
    return;
  }
  const variant = availableVariants.find((item) => String(item.id) === String(variantId));
  button.disabled = true;
  try {
    await customerCart.addItem({ productId: Number(product.id), variantId: variant ? Number(variant.id) : null, quantity: 1 });
    notifySuccess("Đã thêm sản phẩm vào giỏ hàng.");
  } catch {
    notifyError("Chưa thể thêm vào giỏ. Vui lòng thử lại.");
  } finally {
    button.disabled = false;
  }
}

function scheduleMessageRender() {
  if (chatbotState.renderFrame) return;
  chatbotState.renderFrame = window.requestAnimationFrame(() => {
    chatbotState.renderFrame = 0;
    renderMessages();
  });
}

async function requestChatbotStream(payload, signal) {
  const apiBaseUrl = globalThis.FASHION_API_BASE_URL ?? (
    ["localhost", "127.0.0.1"].includes(globalThis.location?.hostname)
      ? "http://localhost:5000/api/v1"
      : "https://nl-store.onrender.com/api/v1"
  );
  const headers = { Accept: "text/event-stream", "Content-Type": "application/json" };
  const token = isChatbotAuthenticated() ? customerAuth.getAccessToken?.() : "";
  if (token) headers.Authorization = `Bearer ${token}`;
  const csrf = await getCsrfToken(apiBaseUrl);
  if (csrf) headers["X-CSRF-Token"] = csrf;
  const response = await fetch(`${apiBaseUrl}/chatbot/message/stream`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(payload),
    signal
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    const error = new Error(result?.message || "Không thể gửi câu hỏi. Vui lòng thử lại.");
    error.status = response.status;
    throw error;
  }
  if (!response.body) throw new Error("Trình duyệt chưa hỗ trợ trả lời dạng luồng.");
  return response;
}

async function readChatbotEvents(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() || "";
    for (const frame of frames) {
      const event = frame.match(/^event:\s*(\S+)/m)?.[1];
      const data = frame.match(/^data:\s*(.+)$/m)?.[1];
      if (!event || !data) continue;
      try { onEvent(event, JSON.parse(data)); } catch {}
    }
    if (done) break;
  }
}

function renderMessages(options = {}) {
  const target = chatbotState.root?.querySelector("[data-chatbot-messages]");
  if (!target) return;
  chatbotState.root.classList.toggle("has-conversation", chatbotState.messages.some((message) => message.sender === "user"));
  target.innerHTML = chatbotState.messages.map(renderMessage).join("") + (options.typing ? renderTypingMessage() : "");
  renderSuggestions();
  scrollToBottom();
}

function renderMessage(message) {
  const isUser = message.sender === "user";
  if (!isUser && !message.text && !message.products?.length && !message.orders?.length && !message.vouchers?.length) return "";
  return `
    <article class="nl-chatbot-message ${isUser ? "is-user" : "is-bot"}">
      ${isUser ? "" : `<div class="nl-chatbot-message-avatar">${avatarImage()}</div>`}
      <div class="nl-chatbot-bubble">
        <div class="nl-chatbot-text">${escapeHtml(message.text)}</div>
        ${renderProducts(message.products, message.id, message.mixMatchUrl)}
        ${renderSizeAdvice(message.sizeAdvice)}
        ${message.missingProductGroups?.length ? `<div class="nl-chatbot-size-advice">Chưa tìm thấy mặt hàng phù hợp cho: ${escapeHtml(message.missingProductGroups.join(", "))}. Các sản phẩm bên dưới là kết quả thực tế cho những nhóm còn lại.</div>` : ""}
        ${message.mixMatchUrl ? `<a class="nl-chatbot-mix-match" href="${escapeAttribute(message.mixMatchUrl)}">Mặc thử các món này trong Phòng phối đồ <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a>` : ""}
        ${renderVouchers(message.vouchers)}
        ${renderOrders(message.orders)}
        ${message.handoff ? '<a class="nl-chatbot-handoff" href="#support">Chuyển tới nhân viên hỗ trợ <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a>' : ""}
        ${!isUser && message.text ? `<button class="nl-chatbot-copy" type="button" data-chatbot-copy="${escapeAttribute(message.id)}"><i class="fa-regular fa-copy" aria-hidden="true"></i><span>Sao chép</span></button>` : ""}
        <div class="nl-chatbot-time">${escapeHtml(formatTime(message.createdAt))}</div>
      </div>
    </article>
  `;
}

function renderProducts(products = [], messageId = "", mixMatchUrl = "") {
  if (!Array.isArray(products) || !products.length) return "";
  return `<div class="nl-chatbot-products">${products.slice(0, 5).map((product) => {
    const chosenVariant = (product.variants || []).find((variant) => String(variant.id) === String(product.selectedVariantId)) || null;
    const price = Number(chosenVariant?.finalPrice || product.finalPrice || product.salePrice || product.price || 0);
    const stock = Math.max(0, Number(chosenVariant?.stock ?? product.stock ?? 0));
    const attrs = product.productAttributes && typeof product.productAttributes === "object" ? product.productAttributes : {};
    const detail = [product.categoryName, attrs.color || attrs.mau, attrs.size || attrs.kich_thuoc].filter(Boolean).join(" · ");
    const variants = (product.variants || []).filter((variant) => variant.status === "active");
    const availableVariants = variants.filter((variant) => Number(variant.stock) > 0);
    const selectedVariantId = product.selectedVariantId || (availableVariants.length === 1 ? String(availableVariants[0].id) : "");
    return `
      <div class="nl-chatbot-product">
        <img src="${escapeAttribute(resolveImageUrl(product.thumbnailUrl))}" alt="${escapeAttribute(product.name || "Sản phẩm")}">
        <div>
          <strong>${escapeHtml(product.name || "Sản phẩm")}</strong>
          <span class="nl-chatbot-product-price">${escapeHtml(formatCurrency(price))} · ${stock > 0 ? `Còn ${stock} sản phẩm` : "Hết hàng"}</span>
          ${detail ? `<span>${escapeHtml(detail)}</span>` : ""}
          ${product.hasVariants ? `<label class="nl-chatbot-variant-picker"><span>Màu / kích thước</span><select data-chatbot-variant="${escapeAttribute(product.id)}" data-chatbot-message="${escapeAttribute(messageId)}" aria-label="Chọn biến thể cho ${escapeAttribute(product.name)}"><option value="">Chọn biến thể còn hàng</option>${availableVariants.map((variant) => `<option value="${escapeAttribute(variant.id)}" ${String(variant.id) === String(selectedVariantId) ? "selected" : ""}>${escapeHtml([variant.color, variant.size].filter(Boolean).join(" · ") || variant.sku)} · ${escapeHtml(formatCurrency(variant.finalPrice))} · còn ${Number(variant.stock)}</option>`).join("")}</select></label>` : ""}
          <a href="#product-detail/${encodeURIComponent(product.id)}">Xem sản phẩm</a>
          ${product.hasVariants && !availableVariants.length || !product.hasVariants && Number(product.stock) <= 0 ? `<small class="nl-chatbot-product-unavailable">Hiện sản phẩm đã hết hàng.</small>` : `<button class="nl-chatbot-add-cart" type="button" data-chatbot-add-cart="${escapeAttribute(product.id)}" data-chatbot-message="${escapeAttribute(messageId)}">Thêm vào giỏ</button>`}
          <a class="nl-chatbot-try-on" href="#mix-match?products=${encodeURIComponent(product.id)}">Thử phối món này</a>
        </div>
      </div>
    `;
  }).join("")}</div>`;
}

function renderSizeAdvice(advice) {
  if (!advice) return "";
  if (advice.message) return `<div class="nl-chatbot-size-advice">${escapeHtml(advice.message)}</div>`;
  const results = Array.isArray(advice.results) ? advice.results : [];
  if (!results.length) return "";
  return `<div class="nl-chatbot-size-advice"><strong>Đối chiếu size theo bảng của cửa hàng</strong>${results.map((item) => `<p><b>${escapeHtml(item.productName)}</b>: ${escapeHtml(item.recommendation?.size ? `Gợi ý size ${item.recommendation.size}` : item.message || item.reason || "Chưa có kết quả size được xác minh.")}</p>`).join("")}<small>Gợi ý dựa trên bảng size thực tế; nếu chưa có bảng, hệ thống không tự đoán.</small></div>`;
}

function renderVouchers(vouchers = []) {
  if (!Array.isArray(vouchers) || !vouchers.length) return "";
  return `<div class="nl-chatbot-vouchers">${vouchers.slice(0, 5).map((voucher) => `
    <div class="nl-chatbot-voucher">
      <strong>${escapeHtml(voucher.code || voucher.name || "Voucher")}</strong>
      <span>${escapeHtml(formatVoucherValue(voucher))}</span>
      ${voucher.minOrderAmount ? `<span>Đơn tối thiểu ${escapeHtml(formatCurrency(voucher.minOrderAmount))}</span>` : ""}
    </div>
  `).join("")}</div>`;
}

function renderOrders(orders = []) {
  if (!Array.isArray(orders) || !orders.length) return "";
  return `<div class="nl-chatbot-orders">${orders.slice(0, 5).map((order) => `
    <div class="nl-chatbot-order">
      <div class="nl-chatbot-fallback"><i class="fa-solid fa-receipt" aria-hidden="true"></i></div>
      <div>
        <strong>${escapeHtml(order.orderCode || `Đơn #${order.id}`)}</strong>
        <span>${escapeHtml(getOrderStatusLabel(order.status))} · ${escapeHtml(formatCurrency(order.grandTotal || 0))}</span>
        <a href="#orders">Xem đơn hàng</a>
      </div>
    </div>
  `).join("")}</div>`;
}

function renderTypingMessage() {
  return `<article class="nl-chatbot-message is-bot"><div class="nl-chatbot-message-avatar">${avatarImage()}</div><div class="nl-chatbot-bubble"><span class="nl-chatbot-typing" aria-label="Chatbot đang xử lý"><span></span><span></span><span></span></span></div></article>`;
}

function renderSuggestions(suggestions = null) {
  const target = chatbotState.root?.querySelector("[data-chatbot-suggestions]");
  if (!target) return;
  if (Array.isArray(suggestions)) chatbotState.currentSuggestions = suggestions;
  const items = uniqueSuggestions(chatbotState.currentSuggestions).slice(0, 12);
  const collapsedCount = COLLAPSED_SUGGESTION_COUNT;
  const visibleItems = chatbotState.suggestionsExpanded ? items : items.slice(0, collapsedCount);
  const moreButton = items.length > collapsedCount
    ? `<button class="nl-chatbot-suggestion is-more" type="button" data-chatbot-more aria-expanded="${chatbotState.suggestionsExpanded}" aria-label="${chatbotState.suggestionsExpanded ? "Thu gọn gợi ý" : `Xem thêm ${items.length - collapsedCount} gợi ý`}"><span>${chatbotState.suggestionsExpanded ? "Thu gọn" : "Xem thêm"}</span><i class="fa-solid ${chatbotState.suggestionsExpanded ? "fa-chevron-up" : "fa-chevron-down"}" aria-hidden="true"></i></button>`
    : "";
  target.innerHTML = visibleItems.map(createSuggestionButton).join("") + moreButton;
}

function createSuggestionButton(label) {
  return `<button class="nl-chatbot-suggestion" type="button" data-chatbot-suggestion="${escapeAttribute(label)}">${escapeHtml(label)}</button>`;
}

function uniqueSuggestions(items = []) {
  const seen = new Set();
  return [...items, ...DEFAULT_SUGGESTIONS].map((item) => String(item || "").trim()).filter((item) => {
    const key = item.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isChatbotAuthenticated() {
  try {
    return Boolean(customerAuth.isAuthenticated?.());
  } catch {
    return false;
  }
}
function clearConversation() {
  chatbotState.activeRequest?.abort();
  chatbotState.activeRequest = null;
  conversationGeneration += 1;
  chatbotState.messages = [createMessage("bot", WELCOME_MESSAGE)];
  chatbotState.conversationId = `nl-chat-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  localStorage.setItem(scopedStorageKey(CONVERSATION_KEY), chatbotState.conversationId);
  setSending(false);
  localStorage.removeItem(scopedStorageKey(STORAGE_KEY));
  renderMessages();
  renderSuggestions(DEFAULT_SUGGESTIONS);
  persistMessages();
}

function setRootPosition(left, top, { persist = true } = {}) {
  const root = chatbotState.root;
  if (!root) return;
  const rect = root.getBoundingClientRect();
  const width = rect.width || 64;
  const height = rect.height || 64;
  const nextLeft = clamp(left, EDGE_PADDING, window.innerWidth - width - EDGE_PADDING);
  const nextTop = clamp(top, EDGE_PADDING, window.innerHeight - height - EDGE_PADDING);
  root.style.left = `${nextLeft}px`;
  root.style.top = `${nextTop}px`;
  root.style.right = "auto";
  root.style.bottom = "auto";
  root.dataset.customPosition = "true";
  root.dataset.panelSide = nextLeft < window.innerWidth / 2 ? "right" : "left";
  if (persist) persistPosition();
}

function persistPosition() {
  const root = chatbotState.root;
  if (!root) return;
  const rect = root.getBoundingClientRect();
  localStorage.setItem(POSITION_KEY, JSON.stringify({ left: rect.left, top: rect.top }));
}

function applySavedPosition() {
  try {
    const value = JSON.parse(localStorage.getItem(POSITION_KEY) || "null");
    if (value && Number.isFinite(value.left) && Number.isFinite(value.top)) {
      setRootPosition(value.left, value.top, { persist: false });
    }
  } catch {
    localStorage.removeItem(POSITION_KEY);
  }
}

function clampPositionToViewport() {
  const root = chatbotState.root;
  if (!root || root.dataset.customPosition !== "true") return;
  const rect = root.getBoundingClientRect();
  setRootPosition(rect.left, rect.top);
}

function resetPosition() {
  localStorage.removeItem(POSITION_KEY);
  const root = chatbotState.root;
  root.style.left = "";
  root.style.top = "";
  root.style.right = "";
  root.style.bottom = "";
  root.dataset.customPosition = "false";
  root.dataset.panelSide = "";
}

function createMessage(sender, text, extra = {}) {
  return { id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, sender, text, products: extra.products || [], orders: extra.orders || [], vouchers: extra.vouchers || [], handoff: Boolean(extra.handoff), createdAt: new Date().toISOString() };
}

function loadMessages() {
  try {
    const messages = JSON.parse(localStorage.getItem(scopedStorageKey(STORAGE_KEY)) || "[]");
    return Array.isArray(messages) ? messages.slice(-MAX_MESSAGES) : [];
  } catch {
    return [];
  }
}

function persistMessages() {
  localStorage.setItem(scopedStorageKey(STORAGE_KEY), JSON.stringify(chatbotState.messages.slice(-MAX_MESSAGES)));
}

function trimMessages() {
  chatbotState.messages = chatbotState.messages.slice(-MAX_MESSAGES);
}

function setSending(value) {
  chatbotState.isSending = Boolean(value);
  chatbotState.root?.classList.toggle("is-sending", chatbotState.isSending);
  const button = chatbotState.root?.querySelector("[data-chatbot-send]");
  const input = chatbotState.root?.querySelector("[data-chatbot-input]");
  if (button) button.disabled = chatbotState.isSending;
  if (input) input.disabled = chatbotState.isSending;
}

function getConversationId() {
  const key = scopedStorageKey(CONVERSATION_KEY);
  let id = localStorage.getItem(key);
  if (!id) {
    id = `nl-chat-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

function scopedStorageKey(baseKey) {
  let account = "guest";
  try {
    const user = customerAuth.getUser?.();
    if (customerAuth.isAuthenticated?.() && user?.id != null) account = `customer-${String(user.id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80)}`;
  } catch {}
  return `${baseKey}:${account}`;
}

function avatarImage() {
  return `<img src="${AVATAR_URL}" alt="Mimi, trợ lý AI" onerror="this.replaceWith(window.createChatbotFallbackIcon())">`;
}

function createFallbackIcon() {
  const fallback = document.createElement("span");
  fallback.className = "nl-chatbot-fallback";
  fallback.innerHTML = '<i class="fa-solid fa-comments" aria-hidden="true"></i>';
  return fallback;
}

function scrollToBottom() {
  window.requestAnimationFrame(() => {
    const target = chatbotState.root?.querySelector("[data-chatbot-messages]");
    if (target) target.scrollTop = target.scrollHeight;
  });
}

function sanitizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 1000);
}

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function formatCurrency(value) {
  return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value || 0));
}

function formatTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function resolveImageUrl(url) {
  return globalThis.normalizeImageUrl?.(url) || url || "https://placehold.co/104x128/f1f5f9/334155?text=N%26L";
}

function formatVoucherValue(voucher = {}) {
  const value = Number(voucher.discountValue || 0);
  if (String(voucher.discountType || "").toLowerCase() === "percentage") return `Giảm ${value}%`;
  return `Giảm ${formatCurrency(value)}`;
}

function getOrderStatusLabel(status = "") {
  const labels = { pending: "Đang chờ xác nhận", confirmed: "Đã xác nhận", processing: "Đang chuẩn bị", shipped: "Đang giao hàng", delivered: "Đã giao hàng", cancelled: "Đã hủy", refunded: "Đã hoàn tiền" };
  return labels[String(status).toLowerCase()] || status || "Đang xử lý";
}

function getChatbotErrorMessage(error) {
  if (error?.status === 422) return "Bạn vui lòng nhập nội dung hợp lệ, tối đa 1.000 ký tự.";
  if (error?.status === 429) return "Bạn gửi tin nhắn hơi nhanh. Vui lòng thử lại sau ít phút.";
  return "Xin lỗi, hệ thống đang tạm thời gặp sự cố. Bạn vui lòng thử lại sau ít phút.";
}

window.createChatbotFallbackIcon = createFallbackIcon;
