import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { baseUrl, engineUrl, noOverflow, setupWorkspace } from "./helpers/workspaceBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

async function openReader(t, viewport) {
  const fixture = await setupWorkspace(browser, { viewport, touch: Boolean(viewport) });
  t.after(async () => {
    try { await fixture.assertLocalOnly(); } finally { await fixture.close(); }
  });
  return fixture.page;
}

test("bundled translations stay readable across links and reload without changing the workspace language", async t => {
  const page = await openReader(t, { width: 360, height: 640 });
  const article = page.getByRole("article");
  const reads = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/course/")) reads.push(path);
  });
  await page.goto(baseUrl + "/learn/README");
  await article.getByRole("link", { name: "English", exact: true }).tap();
  await article.getByRole("heading", { name: "Cyanrex project documentation" }).waitFor({ timeout: 4000 });
  assert.equal(await article.getAttribute("lang"), "en");
  assert.equal(await page.locator(".course-reader .meta:not(.document-path)").count(), 0);
  await article.getByRole("link", { name: "Local files", exact: true }).first().tap();
  await article.getByRole("heading", { name: "Local files and snapshots" }).waitFor({ timeout: 4000 });
  assert.equal(new URL(page.url()).pathname, "/learn/en/local-files");
  await page.reload();
  await article.getByRole("heading", { name: "Local files and snapshots" }).waitFor({ timeout: 4000 });
  assert.equal(await page.evaluate(() => document.documentElement.lang), "zh-CN");
  assert.equal(await page.evaluate(() => localStorage.getItem("cyanrex_locale")), "zh-CN");
  await article.getByRole("link", { name: "简体中文", exact: true }).tap();
  await article.getByRole("heading", { name: "本机资料库与文件快照" }).waitFor({ timeout: 4000 });
  assert.equal(await article.getAttribute("lang"), "zh-CN");
  assert.deepEqual(reads, ["/course/zh-CN/README.md", "/course/en/README.md",
    "/course/en/local-files.md", "/course/en/local-files.md", "/course/zh-CN/local-files.md"]);
  await noOverflow(page);
});

test("source references in bundled articles reveal copyable paths without leaving the reader", async t => {
  const page = await openReader(t, { width: 320, height: 600 });
  await page.goto(baseUrl + "/learn/README");
  const article = page.getByRole("article");
  await article.waitFor();
  assert.equal(await article.getByRole("link", { name: "贡献指南" }).count(), 0);
  const guide = article.getByRole("button", { name: "贡献指南", exact: true });
  await guide.focus();
  await page.keyboard.press("Enter");
  const path = article.getByText("CONTRIBUTING.zh-CN.md", { exact: true });
  await path.waitFor();
  assert.equal(await guide.getAttribute("aria-expanded"), "true");
  assert.equal(new URL(page.url()).pathname, "/learn/README");
  await noOverflow(page);
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await noOverflow(page);
  await page.keyboard.press("Space");
  await path.waitFor({ state: "hidden" });
  assert.equal(await guide.getAttribute("aria-expanded"), "false");
});

for (const input of ["touch", "keyboard"]) {
  test("opening a source at the bottom shows the whole wrapped path · " + input, async t => {
    const page = await openReader(t, { width: 320, height: 620 });
    await page.goto(baseUrl + "/learn/README");
    const guide = page.getByRole("button", { name: "贡献指南", exact: true });
    await guide.waitFor();
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    if (input === "keyboard") await guide.focus();
    await guide.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 12));
    if (input === "touch") await guide.tap();
    else await page.keyboard.press("Enter");
    const path = page.getByText("CONTRIBUTING.zh-CN.md", { exact: true });
    await path.waitFor();
    assert.ok(await path.evaluate(el => {
      const name = el.previousElementSibling.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return name.top >= document.querySelector(".sidebar").getBoundingClientRect().bottom
        && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth;
    }), "the control and the revealed path must be readable together");
    if (input === "keyboard") assert.ok(await guide.evaluate(el => el === document.activeElement));
    await noOverflow(page);
  });
}

test("a pinned article keeps its chapter and an open reference on a workspace language change", async t => {
  const page = await openReader(t);
  const reads = [];
  await page.route("**/course/**", route => {
    reads.push(new URL(route.request().url()).pathname);
    return route.fulfill({ body: "# Agenda\n\n" + "Meeting notes.\n\n".repeat(30)
      + "## Reading list\n\n[Cover](../../../art/book-cover.pdf)" });
  });
  await page.goto(baseUrl + "/learn/docs/en/club/agenda#reading-list");
  const chapter = page.getByRole("heading", { name: "Reading list" });
  await chapter.waitFor();
  assert.ok(await chapter.evaluate(el => document.activeElement === el));
  await page.getByRole("button", { name: "Cover" }).click();
  await page.locator(".sidebar-footer select").selectOption("ja");
  await page.waitForFunction(() => document.documentElement.lang === "ja");
  assert.equal(await page.locator("article").getAttribute("lang"), "en");
  assert.equal(await page.locator("article code").innerText(), "art/book-cover.pdf");
  assert.equal(new URL(page.url()).hash, "#reading-list");
  assert.deepEqual(reads, ["/course/en/club/agenda.md"]);
});

test("a bundled inventory opens the local JSON file instead of a nonexistent lesson", async t => {
  const page = await openReader(t);
  await page.goto(baseUrl + "/learn/functional-network");
  const inventory = page.getByRole("article").getByRole("link", { name: "机器可读清单", exact: true });
  assert.equal(await inventory.getAttribute("href"), "/course/functional-network.json");
  const [popup, response] = await Promise.all([
    page.waitForEvent("popup"), page.context().waitForEvent("response",
      resp => resp.url() === baseUrl + "/course/functional-network.json"), inventory.click(),
  ]);
  await popup.waitForLoadState();
  assert.equal(popup.url(), baseUrl + "/course/functional-network.json");
  assert.equal(response.status(), 200);
  assert.ok(await response.json());
  await popup.close();
});

test("a blank translation falls through to a readable source with its own language", async t => {
  const page = await openReader(t);
  await page.route("**/course/*/club-minutes.md", route => route.fulfill({
    body: route.request().url().endsWith("/en/club-minutes.md") ? "# Club minutes" : "  \n\t",
  }));
  await page.goto(baseUrl + "/learn/club-minutes");
  await page.waitForFunction(() => document.documentElement.lang === "zh-CN");
  const article = page.getByRole("article");
  await article.waitFor({ timeout: 4000 });
  assert.equal(await article.getAttribute("lang"), "en");
  assert.equal(await article.getByRole("heading").innerText(), "Club minutes");
  assert.match(await page.locator(".course-reader .meta:not(.document-path)").innerText(), /English/);
});

test("a placeholder with only an alias falls back to the linked chapter after a list", async t => {
  const page = await openReader(t);
  const alias = '<a id="next-week"></a>';
  await page.route("**/course/*/agenda.md", route => route.fulfill({
    body: route.request().url().endsWith("/en/agenda.md")
      ? "# Agenda\n\n- Next meeting\n  on Saturday\n" + alias + "\n## Reading list\n\nBring a book." : alias,
  }));
  await page.goto(baseUrl + "/learn/agenda#next-week");
  const heading = page.getByRole("heading", { name: "Reading list" });
  await heading.waitFor({ timeout: 4000 });
  assert.ok(await heading.evaluate(el => el === document.activeElement && el.firstElementChild?.id === "next-week"));
  assert.equal(await page.locator("article li").innerText(), "Next meeting on Saturday");
  assert.equal(await page.locator("article").getAttribute("lang"), "en");
});

test("empty documents and invalid routes end in a visible error with a way back", async t => {
  const page = await openReader(t);
  const requests = [];
  await page.route("**/course/**", route => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({ body: "" });
  });
  for (const slug of ["club-blank", "not_a_slug"]) {
    requests.length = 0;
    await page.goto(baseUrl + "/learn/" + slug);
    await page.waitForFunction(() => document.documentElement.lang === "zh-CN");
    await page.getByText("教程文档加载失败，请返回课程目录重试。", { exact: true }).waitFor({ timeout: 4000 });
    assert.equal(await page.getByRole("article").count(), 0);
    assert.equal(await page.getByText("正在加载教程…").count(), 0);
    assert.ok(await page.locator('.document-nav a[href="/learn"]').isVisible());
    if (slug === "not_a_slug") assert.deepEqual(requests, []);
    else assert.ok(requests.includes("/course/zh-CN/club-blank.md"));
  }
});

test("a chapter keeps its reader, a different article waits for the new workspace", async t => {
  const page = await openReader(t);
  await page.route("**/course/*/first.md", route => route.fulfill({
    body: "# 读书会\n\n## Agenda\n\n[下篇](second.md)",
  }));
  await page.route("**/course/*/second.md", route => route.fulfill({ body: "# 图书馆" }));
  await page.goto(baseUrl + "/learn/first");
  const chapter = page.getByRole("heading", { name: "Agenda" });
  await chapter.waitFor();
  await page.evaluate(async () => {
    const original = window.fetch;
    window.reads = [];
    window.fetch = async (url, options) => {
      if (String(url).endsWith("/auth/me")) {
        window.reads.push("workspace");
        await new Promise(done => { window.releaseWorkspace = done; });
      }
      if (String(url).startsWith("/course/")) window.reads.push("article");
      return original(url, options);
    };
    await window.next.router.push("#agenda");
  });
  assert.deepEqual(await page.evaluate(() => window.reads), []);
  await page.getByRole("link", { name: "下篇" }).click();
  await page.waitForFunction(() => typeof window.releaseWorkspace === "function");
  await chapter.waitFor({ state: "detached" });
  assert.deepEqual(await page.evaluate(() => window.reads), ["workspace"]);
  await page.evaluate(() => window.releaseWorkspace());
  await page.getByRole("heading", { name: "图书馆" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.reads), ["workspace", "article"]);
});

test("revisiting a language keeps the new article and chapter menu when an older body arrives", async t => {
  const page = await openReader(t);
  await page.route("**/course/*/minutes.md", route => route.fulfill({ body: "# 会议记录" }));
  await page.goto(baseUrl + "/learn/minutes");
  await page.locator('article[lang="zh-CN"]').waitFor();
  await page.evaluate(() => {
    const read = window.fetch;
    window.englishReads = 0;
    window.fetch = async (url, options) => {
      if (url !== "/course/en/minutes.md") return read(url, options);
      if (++window.englishReads > 1) return new Response("# New minutes\n\n## June\n\n## July\n\n## August");
      // Let this body finish even if the reader has already aborted the request.
      return { ok: true, text: () => new Promise(resolve => {
        window.completeFirstRead = () => resolve("# Old minutes");
      }) };
    };
  });
  const picker = page.locator(".sidebar-footer select");
  await picker.selectOption("en");
  await page.waitForFunction(() => Boolean(window.completeFirstRead));
  await picker.selectOption("zh-CN");
  await page.locator('article[lang="zh-CN"]').waitFor();
  await picker.selectOption("en");
  await page.getByRole("heading", { name: "New minutes" }).waitFor();
  await page.locator(".document-nav button").press("Enter");
  await page.keyboard.press("Tab");
  const chapter = page.getByRole("link", { name: "June", exact: true });
  assert.ok(await chapter.evaluate(el => el === document.activeElement));
  await page.evaluate(async () => {
    window.completeFirstRead();
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  assert.equal(await page.evaluate(() => window.englishReads), 2);
  assert.equal(await page.locator("article h1").innerText(), "New minutes");
  assert.ok(await chapter.evaluate(el => el === document.activeElement));
});

test("a long document name wraps inside the reader and the return link is a visible touch target", async t => {
  const page = await openReader(t, { width: 320, height: 640 });
  const name = "communitylibraryreadinggroupnotes2026";
  await page.route("**/course/*/" + name + ".md", route => route.fulfill({ body: "# 读书会纪要" }));
  await page.goto(baseUrl + "/learn/" + name);
  await page.getByRole("heading", { name: "读书会纪要" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "本页目录" }).count(), 0);
  const back = page.locator('main a[href="/learn"]');
  const label = page.getByText(name, { exact: true });
  for (const size of ["100%", "200%"]) {
    await page.evaluate(size => { document.documentElement.style.fontSize = size; }, size);
    assert.ok(await label.evaluate(el => {
      const card = el.closest(".panel").getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(el);
      return Array.from(text.getClientRects()).every(r => r.left >= card.left && r.right <= card.right);
    }), "even the final characters must stay on the card at " + size);
    assert.ok(await back.evaluate(a => a.getBoundingClientRect().height >= 44 &&
      getComputedStyle(a).textDecorationLine === "underline"));
    await noOverflow(page);
  }
  // Only this test follows the link back to the course index.
  for (const path of ["/learning/labs", "/learning/attempts"]) {
    await page.route(engineUrl + path, route => {
      if (route.request().method() !== "GET") return route.fallback();
      return route.fulfill({ json: [], headers: {
        "access-control-allow-origin": new URL(baseUrl).origin, "access-control-allow-credentials": "true",
      } });
    });
  }
  await back.tap();
  await page.waitForURL(baseUrl + "/learn");
});

test("a long document offers a compact chapter list with a safe keyboard exit and a visible destination", async t => {
  const page = await openReader(t, { width: 320, height: 640 });
  const gap = "\n\n" + "来参加读书会。\n\n".repeat(16);
  const chapters = ["活动安排", "借书与还书", "活动安排", "下次共读"];
  const reading = "# 图书馆\n\n```\n## 这只是一个示例\n```" + gap
    + chapters.map(title => "## **" + title + "**" + gap).join("");
  await page.route("**/course/*/minutes.md", route => route.fulfill({ body: reading }));
  await page.goto(baseUrl + "/learn/minutes");
  await page.getByRole("heading", { name: "图书馆" }).waitFor();
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const toggle = page.getByRole("button", { name: "本页目录" });
  assert.equal(await toggle.count(), 1, "long documents need a way to choose a chapter");
  const toc = page.getByRole("navigation", { name: "本页目录" });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await toc.isVisible(), false);
  await toggle.press("Enter");
  const links = toc.getByRole("link");
  assert.deepEqual(await links.allTextContents(), chapters);
  await noOverflow(page);
  await page.keyboard.press("Tab");
  assert.ok(await links.first().evaluate(a => a === document.activeElement));
  await page.keyboard.press("Escape");
  assert.ok(await toggle.evaluate(button => button === document.activeElement));
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  await toggle.press("Space");
  await links.nth(2).press("Enter");
  assert.equal(await toc.isVisible(), false);
  const selected = page.getByRole("heading", { name: "活动安排" }).nth(1);
  assert.ok(await selected.evaluate(h => {
    const top = document.querySelector(".sidebar").getBoundingClientRect().bottom;
    const r = h.getBoundingClientRect();
    return h === document.activeElement && r.top >= top && r.bottom < innerHeight;
  }), "the intended repeated heading must be readable below the sticky bar");
});

test("chapter links continue reading at the named heading, including repeated names and another document", async t => {
  const page = await openReader(t, { width: 390, height: 680 });
  const gap = "\n\n" + "周六下午，社区图书馆一楼。\n\n".repeat(25);
  const library = "# 读书会\n\n[回到第二次讨论](#讨论-1)" + gap + "## 讨论" + gap
    + "## 讨论\n\n[查看下周书单](reading.md#next-week)" + gap;
  const reading = "# 书单" + gap + "<a id=\"next-week\"></a>\n\n## 下周共读\n\n[回到纪要](club.md#讨论)" + gap;
  let requests = 0;
  await page.route("**/course/*/club.md", route => { requests++; return route.fulfill({ body: library }); });
  await page.route("**/course/*/reading.md", route => route.fulfill({ body: reading }));
  const atChapter = async (name, index = 0) => {
    const target = page.getByRole("heading", { name, exact: true }).nth(index);
    await target.waitFor({ timeout: 4000 });
    await page.waitForFunction(el => {
      const box = el.getBoundingClientRect();
      const top = document.querySelector(".sidebar").getBoundingClientRect().bottom;
      return el.contains(document.activeElement) && box.top >= top && box.bottom < innerHeight;
    }, await target.elementHandle(), { timeout: 3000 });
  };
  await page.goto(baseUrl + "/learn/club");
  const jump = page.getByRole("link", { name: "回到第二次讨论" });
  assert.ok((await jump.getAttribute("href")).includes("#"), "do not discard the chapter");
  await jump.press("Enter");
  await atChapter("讨论", 1);
  assert.equal(requests, 1, "a same-page jump keeps the current document");
  await page.keyboard.press("Tab");
  assert.ok(await page.getByRole("link", { name: "查看下周书单" }).evaluate(el => el === document.activeElement));
  await page.keyboard.press("Enter");
  await atChapter("下周共读");
  await page.reload();
  await atChapter("下周共读");
  await page.getByRole("link", { name: "回到纪要" }).tap();
  await atChapter("讨论");
  await noOverflow(page);
});

test("reverse tabbing reveals the previous reading link below the sticky navigation", async t => {
  const page = await openReader(t, { width: 390, height: 680 });
  const body = "# 读书会\n\n" + "周六下午在社区图书馆共读。\n\n".repeat(6) +
    "[第一期书单](first.md)\n\n[下期书单](next.md)\n\n" + "有问题可随时提出。\n\n".repeat(20);
  await page.route("**/course/*/reading.md", route => route.fulfill({ body }));
  await page.goto(baseUrl + "/learn/reading");
  const first = page.getByRole("link", { name: "第一期书单" });
  await page.getByRole("link", { name: "下期书单" }).focus();
  await first.evaluate(link => window.scrollBy(0, link.getBoundingClientRect().top - 23));
  await page.keyboard.press("Shift+Tab");
  assert.ok(await first.evaluate(link => {
    const box = link.getBoundingClientRect();
    return link === document.activeElement && box.bottom < innerHeight &&
      box.top >= document.querySelector(".sidebar").getBoundingClientRect().bottom + 5 &&
      link.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }), "the previous link and its outline must be visible");
});

test("delayed chapter navigation respects a reader who has already entered the menu", { timeout: 30000 }, async t => {
  const page = await openReader(t, { width: 390, height: 680 });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  const path = "**/course/*/minutes.md";
  await page.route(path, async route => {
    await pending;
    await route.fulfill({ body: "# 读书会\n\n" + "活动纪要\n\n".repeat(35) + "## 书单\n\n新书推荐" });
  });
  const loading = page.waitForRequest(path);
  await page.goto(baseUrl + "/learn/minutes#书单");
  await loading;
  const menu = page.locator(".menu-toggle");
  await menu.tap();
  await page.keyboard.press("Tab");
  const active = page.locator(".sidebar-body nav a").first();
  assert.ok(await active.evaluate(link => link === document.activeElement));
  release();
  await page.getByRole("heading", { name: "书单" }).waitFor();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.equal(await menu.getAttribute("aria-expanded"), "true");
  assert.ok(await active.evaluate(link => link === document.activeElement && window.scrollY === 0));
});
