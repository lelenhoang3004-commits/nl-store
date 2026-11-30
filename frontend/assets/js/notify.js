const TOAST_TYPES = {
  success: {
    icon: "fa-circle-check",
    title: "Thành công"
  },
  error: {
    icon: "fa-circle-xmark",
    title: "Lỗi"
  },
  warning: {
    icon: "fa-triangle-exclamation",
    title: "Cảnh báo"
  },
  info: {
    icon: "fa-circle-info",
    title: "Thông tin"
  }
};

const DEFAULT_DURATION = 3600;

export function notifySuccess(message, options = {}) {
  return showNotification({ ...options, type: "success", message });
}

export function notifyError(message, options = {}) {
  return showNotification({ ...options, type: "error", message });
}

export function notifyWarning(message, options = {}) {
  return showNotification({ ...options, type: "warning", message });
}

export function notifyInfo(message, options = {}) {
  return showNotification({ ...options, type: "info", message });
}

export function showNotification(options = {}) {
  const type = TOAST_TYPES[options.type] ? options.type : "info";
  const duration = options.duration ?? DEFAULT_DURATION;
  const message = String(options.message ?? "");
  const container = getToastContainer();
  const fingerprint = `${type}:${message}`;
  const existingToast = Array.from(container.querySelectorAll?.(".toast") || [])
    .find((item) => item.dataset.toastFingerprint === fingerprint && !item.classList.contains("is-leaving"));
  if (existingToast) {
    return { close() { closeToast(existingToast); } };
  }

  const toastElement = document.createElement("article");

  toastElement.className = `toast toast-${type}`;
  toastElement.dataset.toastFingerprint = fingerprint;
  toastElement.setAttribute("role", type === "error" ? "alert" : "status");
  toastElement.innerHTML = createToastTemplate({
    type,
    title: options.title ?? TOAST_TYPES[type].title,
    message,
    duration
  });

  container.appendChild(toastElement);

  requestAnimationFrame(() => {
    toastElement.classList.add("is-visible");
  });

  const closeTimer = window.setTimeout(() => {
    closeToast(toastElement);
  }, duration);

  toastElement.querySelector("[data-toast-close]")?.addEventListener("click", () => {
    window.clearTimeout(closeTimer);
    closeToast(toastElement);
  });

  return {
    close() {
      window.clearTimeout(closeTimer);
      closeToast(toastElement);
    }
  };
}

function createToastTemplate({ type, title, message, duration }) {
  return `
    <div class="toast-icon" aria-hidden="true">
      <i class="fa-solid ${TOAST_TYPES[type].icon}"></i>
    </div>
    <div class="toast-content">
      <strong>${title}</strong>
      <p>${message}</p>
    </div>
    <button class="toast-close" type="button" aria-label="Đóng thông báo" data-toast-close>
      <i class="fa-solid fa-xmark" aria-hidden="true"></i>
    </button>
    <span class="toast-progress" style="animation-duration: ${duration}ms;"></span>
  `;
}

function getToastContainer() {
  const containers = Array.from(document.querySelectorAll("[data-toast-container]"));
  let container = containers.find((item) => item.parentElement === document.body) || containers[0];

  if (!container) {
    container = document.createElement("div");
    container.className = "toast-container";
    container.dataset.toastContainer = "";
  }

  if (container.parentElement !== document.body) {
    document.body.appendChild(container);
  }

  containers.forEach((item) => {
    if (item !== container && !item.children.length) item.remove();
  });

  return container;
}

function closeToast(toastElement) {
  toastElement.classList.remove("is-visible");
  toastElement.classList.add("is-leaving");

  window.setTimeout(() => {
    toastElement.remove();
  }, 180);
}
