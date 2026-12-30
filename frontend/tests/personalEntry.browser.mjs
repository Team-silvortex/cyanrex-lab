import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { baseUrl, engineUrl, setupTask } from "./helpers/taskPayloadEditorBrowser.mjs";
import { bookmarkServer, browserProfile, checkDraftOpening } from "./helpers/personalBrowser.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";

let chromium, root;
const editor = "/personal/draft.html", worker = "/personal/offline.js";
const by = (page, name) => page.getByTestId("personal-" + name);
const phrase = "personal test fixture only";
const options = { headless: true, executablePath: process.env.CYANREX_CHROMIUM_PATH };
before(async () => {
  ({ chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright"));
  root = await mkdtemp(join(tmpdir(), "cyanrex-personal-ui-"));
});
after(async () => { if (root) await rm(root, { recursive: true, force: true }); });

async function profile(t, optionsOverride) {
  return (await browserProfile(t, optionsOverride)).launch;
}

async function openEntry(page, locale) {
  const link = by(page, "entry");
  assert.equal(await link.getAttribute("href"), editor + "#" + locale);
  assert.equal(await link.getAttribute("target"), "_blank");
  assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
  const opening = page.context().waitForEvent("page");
  await link.click();
  const next = await opening;
  await by(next, "app").waitFor();
  assert.equal(next.url(), baseUrl + editor + "#" + locale);
  assert.deepEqual(await next.evaluate(() => [window.opener === null, document.referrer]), [true, ""]);
  assert.equal(await by(next, "locale").inputValue(), locale);
  return next;
}

async function ready(page) {
  await page.locator('[data-testid="personal-availability"][data-state="ready"]').waitFor();
  assert.deepEqual(await page.evaluate(async () => {
    const list = await navigator.serviceWorker.getRegistrations();
    return list.map(item => [new URL(item.scope).pathname, new URL(item.active.scriptURL).pathname]);
  }), [[editor, worker]]);
}
async function save(page, body) {
  await by(page, "body").fill(body);
  await by(page, "save").click();
  await by(page, "key").fill(phrase);
  await by(page, "repeat").fill(phrase);
  await by(page, "confirm").click();
  await by(page, "saved").waitFor();
}
async function enterPassphrase(page) {
  await by(page, "key").waitFor();
  assert.equal(await by(page, "body").count(), 0);
  await by(page, "key").fill(phrase);
  await by(page, "unlock").click();
}
async function unlock(page) {
  await enterPassphrase(page);
  await by(page, "saved").waitFor();
}

test("the personal entry is separate from workspace sign-in in every language", async t => {
  const launch = await profile(t, { viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true });
  const page = await (await launch()).newPage();
  await page.goto(baseUrl + "/login");
  const titles = {
    en: "Workspace sign-in", es: "Acceso al espacio", ja: "ワークスペースにログイン",
    ko: "워크스페이스 로그인", "zh-CN": "登录工作区", "zh-Hant": "登入工作區",
  };
  const link = by(page, "entry");
  for (const locale of interfaceLocales) {
    await page.locator(".auth-header select").selectOption(locale);
    await page.locator("html[lang='" + locale + "']").waitFor({ state: "attached" });
    assert.equal(await page.locator("h1").innerText(), titles[locale]);
    assert.equal(await link.getAttribute("href"), editor + "#" + locale);
    assert.equal(await link.evaluate(el => {
      const r = el.getBoundingClientRect();
      return !el.closest("form") && r.height >= 44 && r.bottom <= document.querySelector("h1").getBoundingClientRect().top
        && document.documentElement.scrollWidth <= innerWidth;
    }), true, locale + " separate touch target");
  }
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
});

test("bookmarking the chosen language survives a cold start without changing account preferences",
  { timeout: 45000 }, async t => {
    const launch = await profile(t, { viewport: { width: 320, height: 680 }, hasTouch: true, isMobile: true });
    const page = await (await launch()).newPage();
    const result = await page.goto(baseUrl + editor);
    assert.equal(result.status(), 200);
    assert.equal(result.fromServiceWorker(), false);
    await ready(page);
    for (const response of [result, await page.request.get(baseUrl + worker)]) {
      assert.equal(response.status(), 200);
      const headers = response.headers();
      assert.equal(headers["cache-control"], "no-store");
      assert.equal(headers["referrer-policy"], "no-referrer");
      assert.equal(headers["x-content-type-options"], "nosniff");
      assert.equal(headers["x-frame-options"], "DENY");
      if (response.url().endsWith(worker)) {
        assert.equal(headers["service-worker-allowed"], editor);
        assert.match(headers["content-security-policy"], /default-src 'none'/);
      }
    }
    assert.equal(await page.locator('script[src],link[rel="stylesheet"]').count(), 0);
    await by(page, "info").click();
    await by(page, "download").waitFor();
    await by(page, "body").fill("hold this text");
    const labels = new Set();
    for (const locale of interfaceLocales) {
      await by(page, "locale").selectOption(locale);
      await page.locator("html[lang='" + locale + "']").waitFor({ state: "attached" });
      assert.equal(page.url(), baseUrl + editor + "#" + locale);
      assert.equal(await by(page, "body").inputValue(), "hold this text");
      const info = by(page, "info");
      labels.add(await info.innerText());
      assert.equal(await info.evaluate(el => {
        const line = document.createRange();
        line.selectNodeContents(el.firstChild);
        return line.getClientRects().length <= 2 && el.offsetHeight >= 44 &&
          document.documentElement.scrollWidth <= window.innerWidth;
      }), true, locale + " touch layout");
    }
    assert.equal(labels.size, interfaceLocales.length);
    assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
    const bookmark = page.url();
    const reopened = await (await launch(true)).newPage();
    assert.equal((await reopened.goto(bookmark)).fromServiceWorker(), true);
    await ready(reopened);
    assert.equal(await by(reopened, "locale").inputValue(), "zh-CN");
    assert.equal(await by(reopened, "body").inputValue(), "");
  });

test("offline status follows the precise bookmark, including empty separators and manual fragment changes",
  { timeout: 30000 }, async t => {
    const launch = await profile(t);
    const page = await (await launch()).newPage();
    const status = async () => {
      await page.locator('[data-testid="personal-availability"]:not([data-state="preparing"])').waitFor();
      return by(page, "availability").getAttribute("data-state");
    };
    for (const suffix of ["?", "?#en", "?q=1", "#", "#unknown"]) {
      await page.goto(baseUrl + editor + suffix);
      assert.equal(await status(), "online", suffix);
      assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
    }
    await by(page, "body").fill("keep this edit");
    await by(page, "locale").selectOption("ja");
    await ready(page);
    assert.equal(page.url(), baseUrl + editor + "#ja");
    await page.evaluate(() => { location.hash = "unsupported"; });
    await page.locator('[data-testid="personal-availability"][data-state="online"]').waitFor();
    await page.evaluate(() => { location.hash = "ko"; });
    await ready(page);
    assert.equal(await by(page, "locale").inputValue(), "ko");
    assert.equal(await by(page, "body").inputValue(), "keep this edit");
    await page.context().setOffline(true);
    const cold = await page.context().newPage();
    const result = await cold.goto(page.url());
    assert.equal(result.fromServiceWorker(), true);
    assert.equal(await by(cold, "locale").inputValue(), "ko");
  });

test("online-only startup leaves room to write without hiding the offline editor or its limits",
  { timeout: 30000 }, t => checkDraftOpening(t, interfaceLocales));

test("offline setup leaves unrelated registrations alone and never labels a refused install as ready",
  { timeout: 30000 }, async t => {
    const ctx = await (await profile(t))();
    for (const scenario of ["site-wide", "other-script", "refused"]) {
      const page = await ctx.newPage();
      await page.addInitScript(scenario => {
        window.installAttempts = 0;
        Object.defineProperty(navigator, "serviceWorker", { value: {
          async getRegistration(scope) {
            if (scenario === "refused") return undefined;
            return {
              scope: scenario === "site-wide" ? location.origin + "/" : scope,
              active: {
                scriptURL: location.origin + (scenario === "other-script" ? "/other.js" : "/personal/offline.js"),
                state: "activated", addEventListener() {}, removeEventListener() {},
              },
            };
          },
          async register() {
            window.installAttempts++;
            throw new Error("private browser policy");
          },
        } });
      }, scenario);
      await page.goto(baseUrl + editor);
      await page.locator('[data-testid="personal-availability"][data-state="online"]').waitFor();
      assert.equal(await page.evaluate(() => window.installAttempts), scenario === "refused" ? 1 : 0);
      assert.equal(await by(page, "download").isVisible(), true);
      assert.equal(await by(page, "body").inputValue(), "");
      assert.doesNotMatch(await page.locator("body").innerText(), /private browser policy/);
      await page.close();
    }
  });

test("an insecure context never opens storage or offers an unencrypted editor", async t => {
  const launch = await profile(t);
  const page = await (await launch()).newPage();
  await page.addInitScript(() => {
    Object.defineProperty(window, "isSecureContext", { value: false });
    window.storageChecks = 0;
    Object.defineProperty(window, "indexedDB", { get() { window.storageChecks++; throw Error("blocked"); } });
  });
  await page.goto(baseUrl + editor);
  await page.locator('[data-testid="personal-availability"][data-state="unsupported"]').waitFor();
  assert.match(await page.getByRole("alert").innerText(), /HTTPS/);
  assert.equal(await page.locator("input, textarea, button, a[download]").count(), 0);
  assert.equal(await page.evaluate(() => window.storageChecks), 0);
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
});

test("the built sign-in page opens a personal draft with no login and reopens it on a cold offline start",
  { timeout: 55000 }, async t => {
    const launch = await profile(t);
    const ctx = await launch();
    const engine = [];
    await ctx.route(engineUrl + "/**", route => { engine.push(route.request().method()); return route.abort(); });
    const login = await ctx.newPage();
    await login.goto(baseUrl + "/login?next=%2Ftasks%2Fnew");
    assert.equal(await by(login, "entry").count(), 1);
    await login.evaluate(() => {
      localStorage.setItem("cyanrex_locale", "zh-Hant");
      sessionStorage.setItem("ebpf_code_v1", "unrelated workspace");
    });
    await login.reload();
    await login.locator('html[lang="zh-Hant"]').waitFor({ state: "attached" });
    assert.equal(await login.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
    await login.locator("input[type=password]").fill("unsubmitted fixture");
    const draft = await openEntry(login, "zh-Hant");
    await ready(draft);
    assert.equal(await by(draft, "body").inputValue(), "");
    assert.equal(await draft.evaluate(() => sessionStorage.length), 0);
    assert.equal(await login.evaluate(() => navigator.serviceWorker.controller), null);
    await save(draft, "個人會議紀要");
    assert.deepEqual(engine, []);
    assert.deepEqual(await draft.evaluate(() => Object.keys(localStorage)), ["cyanrex_locale"]);
    assert.deepEqual(await draft.evaluate(() => caches.keys()), []);
    const independent = await (await profile(t))();
    const other = await independent.newPage();
    await other.goto(baseUrl + editor);
    assert.equal(await by(other, "body").inputValue(), "");
    await ready(other);
    const resumed = await (await launch(true)).newPage();
    const response = await resumed.goto(baseUrl + editor + "#zh-Hant");
    assert.equal(response.fromServiceWorker(), true);
    assert.equal(await resumed.evaluate(() => navigator.onLine), false);
    await ready(resumed);
    await unlock(resumed);
    assert.equal(await by(resumed, "body").inputValue(), "個人會議紀要");
    assert.equal(await by(resumed, "saved").getAttribute("data-revision"), "1");
  });

test("a cold offline restart keeps the committed revision and the interrupted candidate until a decision",
  { timeout: 50000 }, async t => {
    const launch = await profile(t, { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    const first = await (await launch()).newPage();
    const bookmark = baseUrl + editor + "#zh-CN";
    await first.goto(bookmark);
    await ready(first);
    await save(first, "confirmed");
    assert.equal(await by(first, "saved").getAttribute("data-revision"), "1");
    // Complete the real staging transaction and its read-back. Hold the open that would
    // promote it until the browser process exits, without simulating a successful write.
    await first.evaluate(() => {
      const open = IDBFactory.prototype.open;
      let count = 0;
      IDBFactory.prototype.open = function (name, ...args) {
        if (name === "cyanrex.personal-draft" && ++count === 3) {
          window.awaitingPromotion = true;
          return {};
        }
        return open.call(this, name, ...args);
      };
    });
    await by(first, "body").fill("candidate");
    await by(first, "save").click();
    await first.waitForFunction(() => window.awaitingPromotion);
    assert.equal(await by(first, "saved").count(), 0);
    const restart = async () => {
      const page = await (await launch(true)).newPage();
      const response = await page.goto(bookmark);
      assert.equal(response.fromServiceWorker(), true);
      await ready(page);
      await enterPassphrase(page);
      return page;
    };
    const reviewing = await restart();
    await by(reviewing, "recovery").waitFor();
    assert.deepEqual(await reviewing.locator("article pre").allTextContents(), ["confirmed", "candidate"]);
    assert.equal(await by(reviewing, "saved").count(), 0);
    await by(reviewing, "compare").click();
    assert.equal(await by(reviewing, "before-text").textContent(), "confirmed");
    assert.equal(await by(reviewing, "after-text").textContent(), "candidate");
    await by(reviewing, "use-pending").click();
    await by(reviewing, "cancel").click();
    const unchanged = await restart();
    await by(unchanged, "recovery").waitFor();
    assert.deepEqual(await unchanged.locator("article pre").allTextContents(), ["confirmed", "candidate"]);
    await by(unchanged, "keep-saved").click();
    await by(unchanged, "confirm").click();
    await by(unchanged, "saved").waitFor();
    const reopened = await restart();
    await by(reopened, "saved").waitFor();
    assert.equal(await by(reopened, "saved").getAttribute("data-revision"), "1");
    assert.equal(await by(reopened, "body").inputValue(), "confirmed");
    assert.equal(await by(reopened, "recovery").count(), 0);
  });

test("the installed editor starts with the serving process gone and cannot supply another page",
  { timeout: 55000 }, async t => {
    const launch = await profile(t, { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    const { site, requests, stop } = await bookmarkServer(t, editor, worker);
    const first = await (await launch()).newPage();
    await first.goto(site + editor);
    await ready(first);
    await save(first, "Notes for tomorrow");
    await stop();
    assert.deepEqual(requests, [["GET", editor], ["GET", worker]]);
    // Leave the browser online. There really is no HTTP server behind this origin now.
    const restarted = await launch();
    const app = await restarted.newPage();
    const response = await app.goto(site + editor);
    assert.equal(response.fromServiceWorker(), true);
    await ready(app);
    await unlock(app);
    assert.equal(await by(app, "body").inputValue(), "Notes for tomorrow");
    for (const path of ["/", "/login", "/dashboard", "/tasks/new", editor + "?query=1", editor + ".other"]) {
      const outside = await restarted.newPage();
      await assert.rejects(outside.goto(site + path), /ERR_CONNECTION_REFUSED/);
      assert.equal(await by(outside, "app").count(), 0);
      await outside.close();
    }
  });

test("another workspace account cannot unlock a saved draft in the same browser profile",
  { timeout: 45000 }, async t => {
    const launch = await profile(t);
    const ctx = await launch();
    const requests = [], seen = [];
    let account = "first";
    await ctx.route("**/*", route => {
      if (new URL(route.request().url()).origin === new URL(baseUrl).origin) return route.continue();
      requests.push("unexpected origin");
      return route.abort();
    });
    await ctx.route(engineUrl + "/**", route => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = {
        "access-control-allow-origin": new URL(baseUrl).origin, "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET, POST, OPTIONS", "cache-control": "no-store",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (url.search || request.postData() || request.frame().url().includes(editor)) {
        requests.push("unexpected data or caller");
        return route.abort();
      }
      const action = request.method() + " " + url.pathname;
      if (action === "GET /auth/me") {
        seen.push(account);
        return route.fulfill({ headers, json: { authenticated: !!account, username: account,
          role: account === "first" ? "student" : "teacher" } });
      }
      if (action === "GET /events/unread-count") return route.fulfill({ headers, json: { unread: 0 } });
      requests.push(action);
      if (action !== "POST /auth/logout") return route.abort();
      account = "";
      return route.fulfill({ headers, json: { ok: true } });
    });
    const home = await ctx.newPage();
    await home.addInitScript(() => localStorage.setItem("cyanrex_locale", "zh-CN"));
    await home.goto(baseUrl + "/dashboard");
    await by(home, "entry").waitFor();
    const draft = await openEntry(home, "zh-CN");
    await ready(draft);
    await save(draft, "private minutes");
    assert.match(await draft.locator(".local-scope").innerText(), /退出工作区不会锁定/);
    await by(draft, "lock").click();
    await by(draft, "key").waitFor();
    await home.getByRole("button", { name: "退出登录", exact: true }).click();
    await home.waitForURL(baseUrl + "/login");
    assert.equal(account, "");
    account = "second";
    await home.goto(baseUrl + "/dashboard");
    await by(home, "entry").waitFor();
    const other = await openEntry(home, "zh-CN");
    await by(other, "key").waitFor();
    assert.equal(await by(other, "key").inputValue(), "");
    await by(other, "key").fill("other credential");
    await by(other, "unlock").click();
    await other.getByRole("alert").waitFor();
    assert.equal(await by(other, "body").count(), 0);
    assert.equal(await by(other, "remove").count(), 0);
    assert.equal(await other.getByText("private minutes").count(), 0);
    await unlock(draft);
    assert.equal(await by(draft, "body").inputValue(), "private minutes");
    assert.equal(await by(other, "body").count(), 0);
    assert.ok(seen.includes("first") && seen.includes("second"));
    assert.deepEqual(requests, ["POST /auth/logout"]);
  });

test("opening from a workspace with workers disabled still permits local editing and a separate offline file",
  { timeout: 50000 }, async t => {
    const browser = await chromium.launch(options);
    t.after(() => browser.close());
    const f = await setupTask(browser, { viewport: { width: 320, height: 720 }, touch: true });
    t.after(() => f.close());
    await f.page.goto(baseUrl + "/dashboard");
    await by(f.page, "entry").waitFor();
    const web = await openEntry(f.page, "zh-CN");
    await web.locator('[data-testid="personal-availability"][data-state="online"]').waitFor();
    assert.equal(await by(web, "download").isVisible(), true);
    assert.equal(await by(web, "body").inputValue(), "");
    await save(web, "only on this site");
    await web.reload();
    await unlock(web);
    assert.equal(await by(web, "body").inputValue(), "only on this site");
    await f.assertLocalOnly();
    const download = web.waitForEvent("download");
    await by(web, "download").click();
    const file = await download;
    assert.equal(file.suggestedFilename(), "cyanrex-local-draft.html");
    const path = join(root, file.suggestedFilename());
    await file.saveAs(path);
    assert.ok((await readFile(path)).equals(await readFile(new URL("../public" + editor, import.meta.url))));
    const local = await web.context().newPage();
    // The workspace fixture otherwise rejects every URL outside the web origin, including file URLs.
    await local.route(pathToFileURL(path).href, route => route.continue());
    await web.context().setOffline(true);
    await local.goto(pathToFileURL(path).href);
    assert.equal(await by(local, "availability").getAttribute("data-state"), "file");
    assert.equal(await by(local, "body").inputValue(), "");
    assert.equal(await by(local, "key").count(), 0);
    await f.assertLocalOnly();
  });

test("E100 requires a reviewed file transfer and a separate personal save before an offline restart",
  { timeout: 55000 }, async t => {
    const browser = await chromium.launch(options);
    t.after(() => browser.close());
    const f = await setupTask(browser);
    t.after(() => f.close());
    const title = "Minutes / 紀要", body = "1. Review\n2. 보관";
    await f.page.getByTestId("task-title").fill(title);
    await f.add();
    await f.setSource(body);
    const download = f.page.waitForEvent("download");
    await f.page.getByTestId("task-draft-export").click();
    const buffer = await readFile(await (await download).path());
    const original = JSON.parse(buffer.toString("utf8"));
    assert.equal(original.title, title);
    assert.equal(original.payload[0].text, body);
    await f.assertLocalOnly();

    const launch = await profile(t);
    const ctx = await launch();
    const login = await ctx.newPage();
    await login.addInitScript(() => localStorage.setItem("cyanrex_locale", "en"));
    await login.goto(baseUrl + "/login");
    await login.locator('html[lang="en"]').waitFor({ state: "attached" });
    const draft = await openEntry(login, "en");
    await ready(draft);
    await ctx.setOffline(true);
    assert.equal(await by(draft, "body").inputValue(), "");
    await by(draft, "more").click();
    await by(draft, "import").setInputFiles({ name: "minutes.json", mimeType: "application/json", buffer });
    await by(draft, "confirm").waitFor();
    assert.equal(await by(draft, "body").inputValue(), "");
    await by(draft, "compare").click();
    assert.equal(await by(draft, "after-text").textContent(), body);
    assert.equal(await by(draft, "body").inputValue(), "");
    await by(draft, "confirm").click();
    assert.equal(await by(draft, "body").inputValue(), body);
    assert.equal(await by(draft, "saved").count(), 0);
    await by(draft, "save").click();
    await by(draft, "key").fill(phrase);
    await by(draft, "repeat").fill(phrase);
    await by(draft, "confirm").click();
    await by(draft, "saved").waitFor();
    const bookmark = draft.url();
    const resumed = await (await launch(true)).newPage();
    assert.equal((await resumed.goto(bookmark)).fromServiceWorker(), true);
    assert.equal(await resumed.evaluate(() => navigator.onLine), false);
    await unlock(resumed);
    assert.equal(await by(resumed, "saved").getAttribute("data-revision"), "1");
    assert.equal(await by(resumed, "title").inputValue(), title);
    assert.equal(await by(resumed, "body").inputValue(), body);
    await by(resumed, "more").click();
    await by(resumed, "export").click();
    const recovered = resumed.waitForEvent("download");
    await by(resumed, "confirm").click();
    assert.deepEqual(JSON.parse(await readFile(await (await recovered).path(), "utf8")), original);
  });

test("two exact offline bookmarks coexist after a cold restart without importing file links into the encrypted draft",
  { timeout: 45000 }, async t => {
    const launch = await profile(t);
    const live = await launch();
    const draft = await live.newPage();
    const filesURL = baseUrl + "/personal/files.html#zh-Hant";
    const draftURL = baseUrl + editor + "#en";
    const text = "Only in the personal draft";
    await draft.goto(draftURL);
    await ready(draft);
    await save(draft, text);
    const files = await live.newPage();
    const waitForShelf = page => page.locator('[data-testid="files-availability"][data-state="ready"]').waitFor();
    await files.goto(filesURL);
    await waitForShelf(files);
    await files.getByTestId("files-original-input").setInputFiles({
      name: "ephemeral.csv", mimeType: "text/csv", buffer: Buffer.from("Only in the file shelf"),
    });
    await files.getByTestId("files-row").waitFor();
    assert.equal(await by(draft, "body").inputValue(), text);

    const offline = await launch(true);
    const empty = await offline.newPage();
    assert.equal((await empty.goto(filesURL)).fromServiceWorker(), true);
    await waitForShelf(empty);
    await empty.getByTestId("files-add").waitFor();
    assert.equal(await empty.getByTestId("files-language").inputValue(), "zh-Hant");
    assert.equal(await empty.getByTestId("files-row").count(), 0);
    assert.doesNotMatch(await empty.locator("body").innerText(), /ephemeral\.csv|Only in/);
    assert.deepEqual(await empty.evaluate(async () => (await navigator.serviceWorker.getRegistrations())
      .map(reg => [new URL(reg.scope).pathname, new URL(reg.active.scriptURL).pathname]).sort()),
    [[editor, worker], ["/personal/files.html", "/personal/files-offline.js"]]);
    const restored = await offline.newPage();
    assert.equal((await restored.goto(draftURL)).fromServiceWorker(), true);
    await unlock(restored);
    assert.equal(await by(restored, "body").inputValue(), text);
    assert.equal(await by(restored, "saved").getAttribute("data-revision"), "1");
  });

test("a cold offline bookmark hands its actual revision 3 download to an independent workspace picker",
  { timeout: 45000 }, async t => {
    const { site, stop } = await bookmarkServer(t, editor, worker);
    const launch = await profile(t);
    const initial = await (await launch()).newPage();
    await initial.goto(site + editor + "#zh-CN"); await ready(initial);
    await by(initial, "title").fill("Private title");
    await save(initial, "private first edition");
    await stop();

    const page = await (await launch(true)).newPage();
    assert.equal((await page.goto(site + editor + "#zh-CN")).fromServiceWorker(), true);
    await unlock(page);
    const text = "周会纪要\n确认交付这一个版本 🐲\n";
    const revise = async (revision, value) => {
      await by(page, "body").fill(value);
      await by(page, "save").click();
      await page.locator('[data-testid="personal-saved"][data-revision="' + revision + '"]').waitFor();
    };
    await revise(2, "private second edition"); await revise(3, text);
    await by(page, "more").click(); await by(page, "handoff").click();
    const [copy] = await Promise.all([page.waitForEvent("download"), by(page, "confirm").click()]);
    assert.equal(copy.suggestedFilename(), "cyanrex-handoff-r3.json");
    const file = join(root, copy.suggestedFilename());
    await copy.saveAs(file);
    await revise(4, "private fourth edition");

    // Use a separate browser process and the real compiled host UI with synthetic API responses.
    const { setup, standard } = await import("../../scripts/tests/platformTaskFirstBody/browserFixture.mjs");
    const browser = await chromium.launch(options);
    t.after(() => browser.close());
    const host = await setup(browser, { api: standard, singleRequest: true });
    try {
      const p = host.page;
      await p.goto(host.origin + "/platform/"); await host.session(); await host.ready();
      await p.locator("#load-tasks").click(); await host.readState("listed"); await host.ready();
      await p.locator("#task-list button").click(); await host.readState("empty"); await host.ready();
      await p.locator("#task-delivery summary").click();
      const [picker] = await Promise.all([p.waitForEvent("filechooser"), p.locator("#delivery-open").click()]);
      await picker.setFiles(file);
      await p.locator("#delivery-dialog[open]").waitFor();
      assert.equal(await p.locator("#delivery-text").textContent(), text);
      assert.equal(host.writes().length, 0);
      const [check] = await Promise.all([p.waitForEvent("download"), p.locator("#delivery-download").click()]);
      assert.equal(await check.failure(), null);
      await p.locator("#delivery-send").click(); await host.ready();
      await p.locator('#delivery-state[data-state="saved"]').waitFor();
      assert.deepEqual(host.writes().map(r => r.method), ["POST", "PUT"]);
      assert.equal(JSON.parse(host.posts()[0].body).text, text);
      assert.ok(host.writes().every(r => !/private (title|first|second|fourth)|personal test fixture/i.test(r.body)));
      assert.equal(await p.locator("#task-text").textContent(), text);
      assert.equal(await by(page, "body").inputValue(), "private fourth edition");
      await host.safe();
    } finally { await host.close(); }
  });
