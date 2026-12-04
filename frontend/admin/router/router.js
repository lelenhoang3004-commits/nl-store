import { DEFAULT_ADMIN_ROUTE, adminRoutes } from "./routes.js?v=20261204-delivery-attempt-label-v1";
import { runRouteGuards } from "./guards.js";

export function createAdminRouter(options) {
  return new AdminRouter({
    routes: adminRoutes,
    defaultPath: DEFAULT_ADMIN_ROUTE,
    ...options
  });
}

class AdminRouter {
  constructor({ routes, defaultPath, outlet, onRouteChange, onAfterRouteChange }) {
    this.routes = routes;
    this.defaultPath = defaultPath;
    this.outlet = outlet;
    this.onRouteChange = onRouteChange;
    this.onAfterRouteChange = onAfterRouteChange;
    this.currentPath = "";
    this.currentCleanup = null;
    this.started = false;
    this.navigationId = 0;
    this.readController = null;
    this.boundLinkClick = (event) => this.handleLinkClick(event);
    this.boundLinkPrefetch = (event) => this.prefetchLink(event);
    this.boundHistoryChange = () => this.loadCurrentRoute({ historyEvent: true });
  }

  start() {
    if (this.started) {
      return this.loadCurrentRoute({ replace: true });
    }

    this.started = true;
    document.addEventListener("click", this.boundLinkClick);
    document.addEventListener("pointerover", this.boundLinkPrefetch, { passive: true });
    document.addEventListener("focusin", this.boundLinkPrefetch);
    window.addEventListener("popstate", this.boundHistoryChange);
    window.addEventListener("hashchange", this.boundHistoryChange);

    return this.loadCurrentRoute({ replace: true });
  }

  navigate(path, options = {}) {
    const normalizedPath = normalizePath(path) || this.defaultPath;
    const targetHash = `#${normalizedPath}`;

    if (window.location.hash === targetHash) {
      return this.loadCurrentRoute(options);
    }

    if (options.replace) {
      window.history.replaceState(null, "", targetHash);
    } else {
      window.history.pushState(null, "", targetHash);
    }

    return this.loadCurrentRoute(options);
  }

  async loadCurrentRoute(options = {}) {
    const requestedPath = normalizePath(window.location.hash) || this.defaultPath;

    if (options.historyEvent && requestedPath === this.currentPath) {
      return true;
    }

    const navigationId = this.navigationId + 1;
    this.navigationId = navigationId;
    this.readController?.abort();
    this.readController = new AbortController();
    window.__ADMIN_ROUTE_READ_SIGNAL__ = this.readController.signal;

    const route = this.matchRoute(requestedPath);
    const context = {
      requestedPath,
      route
    };

    const guardResult = await runRouteGuards(route, context);

    if (guardResult !== true) {
      if (!this.isCurrentNavigation(navigationId)) {
        return false;
      }

      if (guardResult?.redirect) {
        return this.navigate(guardResult.redirect, { replace: true, requestedPath });
      }

      return false;
    }

    if (!this.isCurrentNavigation(navigationId)) {
      return false;
    }

    this.currentPath = requestedPath;
    this.onRouteChange?.(route, context);
    await this.renderRoute(route, context, navigationId);

    if (!this.isCurrentNavigation(navigationId)) {
      return false;
    }

    this.onAfterRouteChange?.(route, context);
    return true;
  }

  async renderRoute(route, context, navigationId) {
    this.cleanupCurrentRoute();
    this.outlet.innerHTML = `<div class="router-page" data-router-page aria-busy="true"><section class="admin-route-pending" role="status" aria-live="polite"><h1>${escapeHtml(route.title || "Trang quản trị")}</h1><p>Đang mở trang…</p></section></div>`;

    const html = await route.render({ ...context, route });

    if (!this.isCurrentNavigation(navigationId)) {
      return;
    }

    this.outlet.innerHTML = `<div class="router-page" data-router-page>${html}</div>`;

    const pageRoot = this.outlet.querySelector("[data-router-page]");

    const cleanup = route.init?.(pageRoot, route, context);
    this.currentCleanup = typeof cleanup === "function" ? cleanup : pageRoot?.__cleanup ?? null;

    this.outlet.focus({ preventScroll: true });
  }

  isCurrentNavigation(navigationId) {
    return navigationId === this.navigationId;
  }

  cleanupCurrentRoute() {
    cleanupNestedComponents(this.outlet);

    if (typeof this.currentCleanup !== "function") {
      this.currentCleanup = null;
      return;
    }

    try {
      this.currentCleanup();
    } finally {
      this.currentCleanup = null;
    }
  }

  matchRoute(path) {
    const route = this.routes.find((item) => item.path === path || item.aliases?.includes(path));

    if (route) {
      return route;
    }

    for (const item of this.routes) {
      const params = matchDynamicPath(item.path, path);
      if (params) return { ...item, params };
    }

    return {
      ...this.routes.find((item) => item.path === "404"),
      requestedPath: path
    };
  }

  handleLinkClick(event) {
    const link = event.target.closest("[data-page]");

    if (!link) {
      return;
    }

    event.preventDefault();
    this.navigate(link.dataset.page);
  }

  prefetchLink(event) {
    const link = event.target.closest("[data-page]");
    if (!link) return;
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || "")) return;
    const route = this.matchRoute(normalizePath(link.dataset.page));
    const preload = route.preload || route.render?.preload;
    preload?.();
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function matchDynamicPath(pattern, path) {
  if (!pattern.includes(":")) return null;
  const patternParts = pattern.split("/");
  const pathParts = path.split("/");
  if (patternParts.length !== pathParts.length) return null;
  const params = {};
  for (let index = 0; index < patternParts.length; index += 1) {
    const expected = patternParts[index];
    const actual = pathParts[index];
    if (expected.startsWith(":")) params[expected.slice(1)] = decodeURIComponent(actual);
    else if (expected !== actual) return null;
  }
  return params;
}

function normalizePath(value) {
  return String(value ?? "")
    .replace(/^#/, "")
    .replace(/^\//, "")
    .split("?")[0]
    .trim();
}

function cleanupNestedComponents(root) {
  root.querySelectorAll("*").forEach((element) => {
    [
      "__uploadManagerCleanup",
      "__fileManagerCleanup",
      "__imageManagerCleanup"
    ].forEach((cleanupKey) => {
      if (typeof element[cleanupKey] === "function") {
        element[cleanupKey]();
        element[cleanupKey] = null;
      }
    });
  });
}
