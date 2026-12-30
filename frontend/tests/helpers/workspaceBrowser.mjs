import assert from "node:assert/strict";

export const baseUrl = process.env.CYANREX_UI_BASE_URL || "http://localhost:3217";
export const engineUrl = process.env.CYANREX_UI_ENGINE_URL || "http://localhost:8080";

export async function noOverflow(page) {
  await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth, undefined, { timeout: 3000 });
}

// Each case gets a fresh context. Open the actual page under test without
// loading the task editor or silently accepting other Engine requests.
export async function setupWorkspace(browser, {
  viewport = { width: 1440, height: 900 }, initialLocale = "zh-CN", uiBaseUrl = baseUrl, touch = false,
} = {}) {
  const uiOrigin = new URL(uiBaseUrl).origin;
  const context = await browser.newContext({ viewport, acceptDownloads: true, serviceWorkers: "block",
    // Firefox supports touch input and the requested viewport, but not the mobile viewport flag.
    hasTouch: touch, isMobile: touch && browser.browserType().name() !== "firefox" });
  try {
    const errors = [], engineRequests = [];
    if (initialLocale) await context.addInitScript(locale => localStorage.setItem("cyanrex_locale", locale), initialLocale);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("websocket", () => errors.push("Unexpected WebSocket connection"));
    await context.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === uiOrigin && ["GET", "HEAD"].includes(request.method())) return route.continue();
      errors.push(`Unexpected request: ${request.method()} ${url.origin}${url.pathname}`);
      return route.abort();
    });
    await context.route(`${engineUrl}/**`, route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      engineRequests.push({ path: url.pathname, method, bytes: request.postDataBuffer()?.length || 0 });
      const headers = {
        "access-control-allow-origin": uiOrigin,
        "access-control-allow-credentials": "true", "access-control-allow-methods": "GET, OPTIONS",
        "access-control-allow-headers": "content-type", "cache-control": "no-store",
      };
      if (["/auth/me", "/events/unread-count"].includes(url.pathname)) {
        if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
        if (method === "GET" && !url.search && !request.postData()) {
          return route.fulfill({ headers, json: url.pathname === "/auth/me"
            ? { authenticated: true, username: "payload-fixture-student", role: "student" } : { unread: 0 } });
        }
      }
      errors.push(`Unexpected Engine request: ${method} ${url.pathname}`);
      return route.fulfill({ status: 403, headers, json: { message: "Workspace fixtures forbid network writes" } });
    });
    return {
      page, errors, engineRequests,
      async assertLocalOnly() {
        assert.deepEqual(errors, []);
        assert.ok(engineRequests.some(request => request.path === "/auth/me"));
        assert.ok(engineRequests.every(request => ["/auth/me", "/events/unread-count"].includes(request.path)
          && ["GET", "OPTIONS"].includes(request.method) && request.bytes === 0));
      },
      close: () => context.close(),
    };
  } catch (error) { await context.close(); throw error; }
}
