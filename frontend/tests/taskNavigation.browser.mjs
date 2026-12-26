import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { baseUrl, engineUrl, setupTask, taskDraft } from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

test("the workspace opens a manual or guided draft without granting access", { timeout: 60000 }, async () => {
  for (const width of [1360, 320]) {
    const f = await setupTask(browser, { viewport: { width, height: 800 }, touch: width === 320 });
    const { page } = f;
    try {
      await page.goto(baseUrl + "/dashboard");
      const main = page.locator("#main-content");
      const create = main.locator('a[href="/tasks/new"]');
      await create.waitFor();
      const links = await main.locator("a").evaluateAll(elements => elements.map(a => a.getAttribute("href")));
      assert.deepEqual(links.sort(), ["/events", "/learn", "/personal/draft.html#zh-CN",
        "/personal/files.html#zh-CN", "/tasks/new", "/tasks/new#lese"]);
      assert.equal(await page.locator('nav a[href="/settings"], nav a[href="/terminal"]').count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const box = await create.boundingBox();
      assert.ok(box.height >= 44 && box.y >= 0 && box.y + box.height <= 800);
      const guided = width === 320;
      if (guided) await main.locator('a[href="/tasks/new#lese"]').tap();
      else await create.click();
      await page.getByTestId("task-title").waitFor();
      const toggle = page.getByTestId("lese-toggle");
      await toggle.waitFor();
      assert.equal(await toggle.getAttribute("aria-expanded"), String(guided));
      assert.equal(await page.getByTestId("lese-grant").isVisible(), guided);
      assert.equal(await page.getByTestId("lese-status").getAttribute("data-state"), "locked");
      assert.equal(await page.getByTestId("task-payload-import-toggle").getAttribute("aria-expanded"), "false");
      assert.equal(await page.getByTestId("text-job").evaluate(el => el.open), false);
      assert.equal(await page.evaluate(() => performance.getEntriesByType("resource")
        .some(entry => new URL(entry.name).pathname === "/lese/registered.wasm")), false);
      assert.deepEqual(await f.ids(), []);
      await f.assertLocalOnly();
    } finally { await f.close(); }
  }
});

test("the guided shortcut targets the plan without opening an input or traversing the sidebar again",
  { timeout: 30000 }, async () => {
    for (const touch of [false, true]) {
      const f = await setupTask(browser, { viewport: { width: touch ? 320 : 1360, height: 740 }, touch });
      const { page } = f;
      try {
        await page.goto(baseUrl + "/dashboard");
        const link = page.locator('main a[href="/tasks/new#lese"]');
        await link.waitFor();
        if (touch) await link.tap();
        else {
          await page.keyboard.press("Tab");
          assert.ok(await page.locator(".skip-link").evaluate(el => document.activeElement === el));
          await page.keyboard.press("Enter");
          await page.keyboard.press("Tab");
          await page.keyboard.press("Tab");
          assert.ok(await link.evaluate(el => document.activeElement === el));
          await page.keyboard.press("Enter");
        }
        await page.getByTestId("lese-grant").waitFor();
        assert.ok(await page.getByTestId("lese-toggle").evaluate(el => document.activeElement === el));
        await page.keyboard.press("Tab");
        assert.ok(await page.getByTestId("lese-title").evaluate(el => document.activeElement === el));
        await page.keyboard.insertText("Read the plan first");
        assert.equal(await page.getByTestId("task-title").inputValue(), "");
        assert.equal(await page.getByTestId("lese-run").isDisabled(), true);
        assert.equal(await page.evaluate(() => performance.getEntriesByType("resource")
          .some(entry => new URL(entry.name).pathname === "/lese/registered.wasm")), false);
        await f.assertLocalOnly();
      } finally { await f.close(); }
    }
  });

test("a guided entry does not reopen or focus the assistant on a replacement draft", { timeout: 30000 }, async () => {
  const f = await setupTask(browser, { path: "/tasks/new#lese" });
  const { page } = f;
  try {
    await page.getByTestId("lese-grant").waitFor();
    await page.getByTestId("lese-title").fill("A proposal for the original draft");
    const replacement = taskDraft([], "Another draft");
    await f.import(replacement);
    const toggle = page.getByTestId("lese-toggle");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.ok(await toggle.evaluate(el => document.activeElement !== el));
    assert.equal(await page.getByTestId("lese-title").inputValue(), "");
    assert.deepEqual(await f.export(), replacement);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("removing a task-page fragment through the current sidebar link preserves the entire local draft", { timeout: 60000 }, async () => {
  const f = await setupTask(browser, { path: "/tasks/new#main-content" });
  const dialogs = [];
  f.page.on("dialog", async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  try {
    await f.page.getByTestId("task-title").fill("Keep this local task on the same page");
    await f.add();
    await f.page.getByTestId("editor-filename").fill("private-notes.md");
    await f.setSource("Private payload must survive a same-page link.");
    const before = await f.export();
    const editor = await f.page.locator(".monaco-editor").elementHandle();
    const authReads = () => f.engineRequests.filter(request => request.path === "/auth/me").length;
    const initialAuthReads = authReads();
    await f.page.locator('nav a[href="/tasks/new"]').click();
    await f.page.waitForURL(`${baseUrl}/tasks/new`);
    await f.page.getByTestId("task-title").waitFor();
    assert.deepEqual(await f.export(), before, "fragment navigation must not replace the task owner");
    assert.equal(await editor.evaluate(element => element.isConnected), true, "the displayed editor must stay mounted");
    assert.equal(authReads(), initialAuthReads, "an anchor is not a new authorization route");
    assert.deepEqual(dialogs, [], "same-page anchors should not ask to discard the draft");
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("changing the task query still rechecks identity and rejects an expired session", { timeout: 30000 }, async () => {
  const f = await setupTask(browser);
  let authChecks = 0;
  try {
    await f.page.context().route(`${engineUrl}/auth/me`, route => {
      authChecks++;
      return route.fulfill({ headers: {
        "access-control-allow-origin": new URL(baseUrl).origin,
        "access-control-allow-credentials": "true", "cache-control": "no-store",
      }, json: { authenticated: false } });
    });
    await f.page.evaluate(() => window.next.router.push("/tasks/new?view=another"));
    await f.page.waitForURL(url => url.pathname === "/login");
    assert.equal(authChecks, 1, "non-fragment route changes must still recheck the session");
    assert.equal(new URL(f.page.url()).searchParams.get("next"), "/tasks/new?view=another");
    assert.equal(await f.page.getByTestId("task-title").count(), 0);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("same-page fragment navigation does not cancel a pending confirmed logout", { timeout: 30000 }, async () => {
  const f = await setupTask(browser, { path: "/tasks/new#main-content" });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let logouts = 0;
  try {
    await f.page.context().route(`${engineUrl}/auth/logout`, async route => {
      assert.equal(route.request().method(), "POST");
      logouts++;
      await pending;
      await route.fulfill({ headers: {
        "access-control-allow-origin": new URL(baseUrl).origin,
        "access-control-allow-credentials": "true", "cache-control": "no-store",
      }, json: { ok: true } });
    });
    await f.page.getByRole("button", { name: "退出登录", exact: true }).click();
    await f.page.getByRole("button", { name: "正在退出…", exact: true }).waitFor();
    await f.page.locator('nav a[href="/tasks/new"]').click();
    await f.page.waitForURL(`${baseUrl}/tasks/new`);
    release();
    await f.page.waitForURL(`${baseUrl}/login`, { timeout: 5000 });
    assert.equal(logouts, 1);
    assert.deepEqual(f.errors, []);
  } finally { release(); await f.close(); }
});

test("the login document identifies CYANREX before JavaScript runs", { timeout: 30000 }, async () => {
  // The offline installer checks the original HTML, before React can set a title.
  const page = await browser.newPage({ javaScriptEnabled: false });
  try {
    const url = new URL("/login", baseUrl);
    await page.route("**/*", route => new URL(route.request().url()).origin === url.origin
      ? route.continue() : route.abort());
    const response = await page.goto(url.href);
    assert.equal(response.status(), 200);
    assert.equal(response.url(), url.href);
    const heading = (await page.locator("h1").innerText()).trim();
    assert.ok(heading);
    assert.equal(await page.title(), `${heading} · CYANREX`);
    assert.equal(await page.locator('form input[autocomplete="current-password"]').count(), 1);
  } finally { await page.close(); }
});

test("login redirects retain the task-page fragment when the initial session is rejected", { timeout: 30000 }, async () => {
  const f = await setupTask(browser, { path: "/tasks/new#main-content" });
  try {
    await f.page.context().route(`${engineUrl}/auth/me`, route => route.fulfill({ headers: {
      "access-control-allow-origin": new URL(baseUrl).origin,
      "access-control-allow-credentials": "true", "cache-control": "no-store",
    }, json: { authenticated: false } }));
    await f.page.reload();
    await f.page.waitForURL(url => url.pathname === "/login");
    assert.equal(new URL(f.page.url()).searchParams.get("next"), "/tasks/new#main-content");
    assert.equal(await f.page.getByTestId("task-title").count(), 0);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});
