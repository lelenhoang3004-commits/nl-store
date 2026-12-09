import { globalErrorManager } from "../../errors/index.js";
import { API_CONFIG } from "./api.config.js?v=20261202-csrf-v1";
import { fetchWithCsrf } from "../../../assets/js/csrf-token.js?v=20261209-csrf-v2";
import { normalizeApiError } from "./api-error.js";
import { interceptors, runErrorInterceptors, runRequestInterceptors, runResponseInterceptors } from "./interceptors.js";
import { refreshAccessToken } from "./refresh-token.service.js";
import { handleDownloadResponse, handleResponse } from "./response-handler.js";
import { retryOptionsForMethod, retryRequest } from "./retry.service.js";
import { tokenService } from "./token.service.js";
import { stateActions } from "../../state/index.js";
import { notifyError } from "../../../assets/js/notify.js";
import { logoutAdminAccount } from "../../auth/auth-session.js";

// Single gateway for every backend request in the admin frontend.
export class ApiClient {
  constructor(config = {}) {
    this.config = {
      ...API_CONFIG,
      ...config,
      headers: {
        ...API_CONFIG.headers,
        ...(config.headers ?? {})
      }
    };

    this.interceptors = interceptors;
  }

  get(url, options = {}) {
    return this.request(url, { ...options, method: "GET" });
  }

  post(url, data, options = {}) {
    return this.request(url, { ...options, method: "POST", data });
  }

  put(url, data, options = {}) {
    return this.request(url, { ...options, method: "PUT", data });
  }

  patch(url, data, options = {}) {
    return this.request(url, { ...options, method: "PATCH", data });
  }

  delete(url, options = {}) {
    return this.request(url, { ...options, method: "DELETE" });
  }

  upload(url, formData, options = {}) {
    return this.request(url, {
      ...options,
      method: options.method ?? "POST",
      data: formData,
      isUpload: true
    });
  }

  download(url, options = {}) {
    return this.request(url, {
      ...options,
      method: "GET",
      isDownload: true
    });
  }

  async request(url, options = {}) {
    const requestConfig = await runRequestInterceptors(await this.createRequestConfig(url, options));
    stateActions.startRequest(requestConfig.loadingMessage ?? "");

    try {
      const response = await retryRequest(
        () => this.executeAndHandle(requestConfig),
        retryOptionsForMethod(requestConfig.method, requestConfig.retry ?? this.config.retry)
      );

      return runResponseInterceptors(response);
    } catch (error) {
      const normalizedError = normalizeApiError(error);
      if (normalizedError.isCanceled) throw normalizedError;
      await this.handleRequestError(normalizedError, requestConfig);
      return runErrorInterceptors(normalizedError);
    } finally {
      stateActions.finishRequest();

    }
  }

  async executeAndHandle(requestConfig) {
    const response = await this.executeRequest(requestConfig);

    if (response.status === 401 && requestConfig.useRefreshToken !== false && !requestConfig._retriedWithRefreshToken) {
      const newToken = await refreshAccessToken();

      if (newToken) {
        return this.executeAndHandle({
          ...requestConfig,
          _retriedWithRefreshToken: true,
          headers: {
            ...requestConfig.headers,
            Authorization: `Bearer ${newToken}`
          }
        });
      }
    }

    return requestConfig.isDownload
      ? handleDownloadResponse(response)
      : handleResponse(response);
  }

  async executeRequest(requestConfig) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), requestConfig.timeout);
    const routeSignal = requestConfig.signal;
    const abortFromRoute = () => controller.abort(routeSignal?.reason);

    try {
      if (routeSignal?.aborted) {
        abortFromRoute();
      } else {
        routeSignal?.addEventListener("abort", abortFromRoute, { once: true });
      }
      const fetchOptions = {
        method: requestConfig.method,
        headers: requestConfig.headers,
        body: requestConfig.body,
        signal: controller.signal,
        credentials: requestConfig.credentials
      };
      return requestConfig.requiresCsrf
        ? await fetchWithCsrf(this.config.baseURL, requestConfig.url, fetchOptions, { headerName: this.config.csrf.headerName })
        : await fetch(requestConfig.url, fetchOptions);
    } catch (error) {
      if (routeSignal?.aborted) {
        const canceled = new Error("Request cancelled after route change.", { cause: error });
        canceled.name = "AbortError";
        canceled.code = "NAVIGATION_ABORT";
        canceled.isCanceled = true;
        throw canceled;
      }
      throw error;
    } finally {
      routeSignal?.removeEventListener?.("abort", abortFromRoute);
      window.clearTimeout(timeoutId);
    }
  }

  async createRequestConfig(url, options) {
    const isFormData = options.data instanceof FormData;
    const headers = {
      ...this.config.headers,
      ...(options.headers ?? {})
    };
    const token = tokenService.getAccessToken();

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    if (!isFormData && options.data !== undefined && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    if (isFormData) {
      delete headers["Content-Type"];
    }

    const requiresCsrf = shouldAttachCsrfToken(options.method ?? "GET", this.config.csrf);

    const method = options.method ?? "GET";
    const routeSignal = method.toUpperCase() === "GET" ? window.__ADMIN_ROUTE_READ_SIGNAL__ : undefined;
    return {
      ...options,
      url: buildUrl(this.config.baseURL, url, options.params),
      timeout: options.timeout ?? this.config.timeout,
      method,
      requiresCsrf,
      headers,
      body: createBody(options.data, isFormData),
      credentials: options.credentials ?? "include",
      signal: options.signal ?? routeSignal
    };
  }

  async handleRequestError(error, requestConfig) {
    this.dispatchStatusEvent(error);

    if (error.status === 401) {
      logoutAdminAccount("unauthorized");
      if (window.location.hash !== "#login") {
        notifyError("Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.");
        window.location.hash = "login";
      }
      return;
    }

    if (error.status === 403) {
      if (requestConfig.showErrorToast !== false) {
        notifyError("Bạn không có quyền thực hiện thao tác này.");
      }
      return;
    }

    if (requestConfig.showErrorToast !== false) {
      globalErrorManager.handle(error, {
        endpoint: requestConfig.url,
        method: requestConfig.method,
        retry: requestConfig.retryable === false
          ? null
          : () => this.request(requestConfig.url, {
            ...requestConfig,
            url: undefined,
            body: undefined,
            headers: undefined
          })
      });
    }
  }

  dispatchStatusEvent(error) {
    const eventName = getStatusEventName(error.status, this.config.events);

    if (!eventName) {
      return;
    }

    window.dispatchEvent(new CustomEvent(eventName, {
      detail: {
        status: error.status,
        code: error.code,
        message: error.message
      }
    }));
  }
}

function shouldAttachCsrfToken(method, csrfConfig) {
  return csrfConfig.enabled && csrfConfig.protectedMethods.includes(String(method).toUpperCase());
}

export const apiClient = new ApiClient();

function buildUrl(baseURL, url, params) {
  const isAbsoluteUrl = /^https?:\/\//i.test(url);
  const normalizedUrl = isAbsoluteUrl ? url : `${baseURL.replace(/\/$/, "")}/${url.replace(/^\//, "")}`;

  if (!params) {
    return normalizedUrl;
  }

  const searchParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      searchParams.append(key, value);
    }
  });

  const query = searchParams.toString();
  return query ? `${normalizedUrl}?${query}` : normalizedUrl;
}

function createBody(data, isFormData) {
  if (data === undefined || data === null) {
    return undefined;
  }

  return isFormData ? data : JSON.stringify(data);
}

function getStatusEventName(status, events) {
  if (status === 401) {
    return events.unauthorized;
  }

  if (status === 403) {
    return events.forbidden;
  }

  if (status >= 500) {
    return events.serverError;
  }

  return "";
}

