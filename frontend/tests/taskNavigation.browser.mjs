import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { baseUrl, engineUrl, setupTask, taskDraft } from "./helpers/taskPayloadEditorBrowser.mjs";
import { setupWorkspace } from "./helpers/workspaceBrowser.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

test("a short desktop sidebar keeps navigation next to the skip link in Tab order", async () => {
  const f = await setupWorkspace(browser, { viewport: { width: 1024, height: 480 } });
  const { page } = f;
  try {
    await page.goto(baseUrl + "/dashboard");
    const skip = page.locator(".skip-link");
    await skip.focus();
    assert.ok(await page.locator(".sidebar").evaluate(el => el.scrollHeight > el.clientHeight));
    await page.keyboard.press("Tab");
    assert.ok(await page.locator("nav a").first().evaluate(el => el === document.activeElement),
      "Tab should reach a link without a stop on the sidebar");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await skip.evaluate(el => el === document.activeElement));
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("choosing the current page in compact navigation leaves a visible keyboard target", async () => {
  const f = await setupWorkspace(browser, { viewport: { width: 390, height: 740 } });
  const { page } = f;
  try {
    await page.goto(baseUrl + "/dashboard");
    const toggle = page.locator(".menu-toggle");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    const current = page.locator('nav a[aria-current="page"]');
    assert.ok(await current.evaluate(el => el === document.activeElement));
    await page.keyboard.press("Enter");
    await page.locator('.menu-toggle[aria-expanded="false"]').waitFor();
    assert.ok(await toggle.evaluate(el => el === document.activeElement),
      "a collapsed navigation link must not leave keyboard focus on the body");
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("crossing the sidebar breakpoint keeps keyboard focus visible without taking it from the page", async () => {
  const f = await setupWorkspace(browser, { viewport: { width: 981, height: 720 } });
  const { page } = f;
  const active = page.locator('.nav-list a[aria-current="page"]');
  const toggle = page.locator(".menu-toggle");
  const resize = async (width, target) => {
    await page.setViewportSize({ width, height: 720 });
    await page.waitForFunction(size => innerWidth === size, width);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.ok(await target.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el === document.activeElement && r.width > 0 && r.height > 0
        && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), "expected a focused visible target at " + width);
  };
  try {
    await page.goto(baseUrl + "/dashboard");
    await active.focus();
    await resize(980, toggle);
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    await resize(981, active);
    await page.locator(".sidebar-footer select").focus();
    await resize(980, toggle);
    await toggle.press("Enter");
    await page.keyboard.press("Tab");
    await resize(981, active);
    const content = page.locator('main a[href="/tasks/new"]');
    await content.focus();
    await resize(980, content);
    await resize(981, content);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

async function assertSkipTarget(page) {
  assert.ok(await page.locator("main h2").evaluate(heading => {
    const box = heading.getBoundingClientRect();
    return heading.closest("main") === document.activeElement &&
      box.top >= document.querySelector(".sidebar").getBoundingClientRect().bottom && box.bottom <= innerHeight;
  }), "skipping navigation must reveal the page heading below the fixed bar");
}

test("leaving compact navigation by keyboard reveals the real next target in both directions", async () => {
  const f = await setupWorkspace(browser, { viewport: { width: 320, height: 480 }, initialLocale: "es", touch: true });
  const { page } = f;
  const toggle = page.locator(".menu-toggle");
  try {
    await page.goto(baseUrl + "/dashboard");
    const first = page.locator('main a[href="/tasks/new"]');
    await first.waitFor();
    await toggle.focus();
    await page.keyboard.press("Enter");
    const menu = page.locator("#workspace-navigation");
    assert.ok(await menu.evaluate(el => el.scrollHeight > el.clientHeight));
    await page.keyboard.press("Tab");
    assert.ok(await page.locator("nav a").first().evaluate(el => el === document.activeElement),
      "Tab should focus the first link, even when the menu overflows");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await toggle.evaluate(el => el === document.activeElement), "one step back returns to the toggle");
    for (const item of await menu.locator("nav a, select, button").all()) {
      await page.keyboard.press("Tab");
      assert.ok(await item.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return el === document.activeElement &&
          el.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2));
      }), "each menu link, language selector and sign-out button must be in view on Tab");
    }
    await page.keyboard.press("Tab");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false", "the menu must not cover the focused link");
    assert.ok(await first.evaluate(el => {
      const box = el.getBoundingClientRect();
      return document.activeElement === el && box.top >= document.querySelector(".sidebar").getBoundingClientRect().bottom &&
        box.bottom <= innerHeight && el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }));
    await page.keyboard.press("Shift+Tab");
    assert.ok(await toggle.evaluate(el => el === document.activeElement));
    await page.keyboard.press("Space");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await page.locator(".skip-link").evaluate(el => el === document.activeElement));
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    await page.keyboard.press("Enter");
    await assertSkipTarget(page);
    await page.keyboard.press("Tab");
    assert.ok(await first.evaluate(el => el === document.activeElement));
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("the skip link clears a tall compact bar even after scrolling away from the heading", async () => {
  const f = await setupWorkspace(browser, { viewport: { width: 320, height: 480 }, initialLocale: "es", touch: true });
  const { page } = f;
  try {
    await page.goto(baseUrl + "/dashboard");
    await page.locator(".menu-toggle").evaluate(button => {
      button.style.fontSize = "1.125rem";
      window.scrollTo(0, document.body.scrollHeight);
    });
    assert.ok(await page.evaluate(() => scrollY > 0));
    await page.locator(".skip-link").press("Enter");
    await assertSkipTarget(page);
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("opening and dismissing the compact menu does not move the page or replace unsaved work", async () => {
  const f = await setupTask(browser, { viewport: { width: 390, height: 530 }, touch: true });
  const { page } = f;
  const toggle = page.locator(".menu-toggle");
  try {
    const title = page.getByTestId("task-title");
    await title.fill("Library club minutes");
    await page.evaluate(() => window.scrollTo(0, 0));
    const y = async () => (await title.boundingBox()).y;
    const before = await y();
    await toggle.tap();
    assert.equal(await y(), before, "opening navigation must not push the draft down");
    await page.locator(".sidebar-footer select").focus();
    await page.keyboard.press("Escape");
    assert.ok(await toggle.evaluate(el => el === document.activeElement));
    assert.equal(await y(), before);
    await page.setViewportSize({ width: 768, height: 900 });
    await toggle.tap();
    await page.touchscreen.tap(24, 865);
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await title.inputValue(), "Library club minutes");
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("local documents are easy to find together on the first screen across UI languages", { timeout: 45000 }, async () => {
  const f = await setupWorkspace(browser, { viewport: { width: 390, height: 740 }, touch: true });
  const { page } = f;
  try {
    for (const path of ["/dashboard", "/login"]) {
      await page.goto(baseUrl + path);
      const draft = page.getByTestId("personal-entry");
      const files = page.getByTestId("files-entry");
      await draft.waitFor();
      for (const locale of interfaceLocales) {
        if (path === "/dashboard") await page.locator(".menu-toggle").click();
        const language = page.locator(path === "/dashboard" ? ".sidebar-footer select" : ".auth-header select");
        await language.selectOption(locale);
        await page.locator('html[lang="' + locale + '"]').waitFor({ state: "attached" });
        if (path === "/dashboard") await page.keyboard.press("Escape");
        await page.evaluate(() => window.scrollTo(0, 0));
        if (path === "/dashboard") {
          assert.ok(await page.getByRole("heading", { level: 2, name: await page.title(), exact: true }).isVisible());
          assert.equal(await page.locator(".mobile-page-title").isVisible(), false,
            locale + " the compact bar must not repeat or truncate the heading just below it");
        }
        for (const entry of [draft, files]) {
          const box = await entry.boundingBox();
          assert.ok(box.y >= 0 && box.y + box.height <= 740 && box.height >= 44, path + " " + locale);
          assert.ok(await entry.evaluate(link => {
            const group = link.closest("section[aria-labelledby]");
            const heading = document.getElementById(group?.getAttribute("aria-labelledby"));
            const note = document.getElementById(link.getAttribute("aria-describedby"));
            const readable = el => {
              const r = el.getBoundingClientRect();
              return el.innerText.trim().length > 0 && r.width > 0 && r.height > 0 &&
                r.top >= 0 && r.bottom <= innerHeight &&
                el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
            };
            return group?.contains(heading) && readable(heading) && group.contains(note) && readable(note)
              && readable(link) && group.querySelectorAll("a").length === 2;
          }), locale + " local entries share a named section and a visible new-tab notice");
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
    }
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

test("wider Spanish labels keep both local entries visible when the draft actions wrap", async () => {
  const f = await setupWorkspace(browser, { viewport: { width: 390, height: 740 }, initialLocale: "es", touch: true });
  const { page } = f;
  try {
    await page.goto(baseUrl + "/dashboard");
    await page.locator(".workspace-home").evaluate(home => { home.style.letterSpacing = ".05em"; });
    for (const id of ["personal-entry", "files-entry"]) {
      const entry = page.getByTestId(id);
      const bounds = await entry.boundingBox();
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 740 && bounds.height >= 44,
        `${id} ends at ${bounds.y + bounds.height}px`);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await f.assertLocalOnly();
  } finally { await f.close(); }
});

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
