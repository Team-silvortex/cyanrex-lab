import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { baseUrl } from "./helpers/taskPayloadEditorBrowser.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { emulateOffline, forbidHttp } from "./helpers/fileRecovery.mjs";
import { disposeEffect, holdAddEffect, holdFirstCompilation } from "./helpers/leseWasmBrowser.mjs";
import { buildPortableFiles } from "../scripts/build-local-draft-preview.mjs";

let browser, directory, portable;
before(async () => {
  browser = await launchClientBrowser();
  directory = await mkdtemp(join(tmpdir(), "cyanrex-lese-files-"));
  portable = pathToFileURL(await buildPortableFiles(directory)).href;
});
after(async () => {
  await browser?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

const item = (name, text) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(text) });
const note = "五月读书会\r\n- [ ] 预约 2 楼教室\r待确认：下午的时间\n" + "已处理\n".repeat(80) + "TODO 带纸质书。";
const files = [item("clip.WAV", "audio"), item("名单.csv", "a,b,c"), item("笔记.md", note), item("花.jpg", "photo")];
const names = files.map(f => f.name);
const grouped = [names[2], names[1], names[3], names[0]];
const by = (page, id) => page.getByTestId("files-" + id);
const doc = (page, id) => page.getByTestId("lese-review-" + id);
const order = (page, id) => by(page, "order-" + id);
const ordered = page => by(page, "row").locator(".row-info > bdi").allTextContents();
const status = (page, prefix, name) => page.locator('[data-testid="' + prefix + '-status"][data-state="' + name + '"]').waitFor();
const result = (page, name) => status(page, "files-order", name);
const review = page => status(page, "lese-review", "verified");
const confirm = page => order(page, "confirm").press("Enter");
const fits = async (page, element) => assert.ok(await element.evaluate(el =>
  el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth));
const receipt = async (field, task) => assert.deepEqual(JSON.parse(await field.textContent()), { task, status: "verified", effects: 6 });

async function shelf(t, { offlineFile = false, mobile = false, locale = "zh-CN" } = {}) {
  const context = await browser.newContext(mobile ? { viewport: { width: 320, height: 675 }, hasTouch: true, isMobile: true } : {});
  t.after(() => context.close());
  context.setDefaultTimeout(6000);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", err => errors.push(err.name));
  t.after(() => assert.deepEqual(errors, []));
  if (offlineFile) {
    await emulateOffline(context);
    await forbidHttp(t, context);
    await page.goto(portable + "#" + locale);
  } else {
    await page.goto(baseUrl + "/personal/files.html#" + locale);
    await page.locator('[data-testid="files-availability"][data-state="ready"]').waitFor();
    await emulateOffline(context);
    assert.ok((await page.reload()).fromServiceWorker());
    await forbidHttp(t, context);
  }
  await by(page, "add").waitFor();
  return page;
}

async function start(t, options) {
  const page = await shelf(t, options);
  await by(page, "original-input").setInputFiles(files);
  assert.equal(await by(page, "organize").count(), 1);
  await by(page, "organize").press("Enter");
  await order(page, "preview").waitFor();
  return page;
}

for (const offlineFile of [false, true]) {
  test("Lese groups by display suffix, keeps the user's file and reverses only after review · " +
    (offlineFile ? "single file" : "offline bookmark"), { timeout: 30000 }, async t => {
    const page = await shelf(t, { offlineFile, mobile: offlineFile });
    await page.evaluate(() => {
      window.reads = 0;
      for (const op of ["slice", "arrayBuffer", "stream", "text"]) {
        const original = File.prototype[op];
        File.prototype[op] = function (...args) { window.reads++; return original.apply(this, args); };
      }
    });
    await by(page, "original-input").setInputFiles(files);
    await by(page, "row").nth(3).press("Enter");
    assert.equal(await by(page, "organize").count(), 1);
    await by(page, "organize").press("Enter");
    assert.ok(await by(page, "cancel").evaluate(el => el === document.activeElement));
    const preview = order(page, "preview");
    assert.deepEqual(await preview.locator("li bdi").allTextContents(), grouped);
    assert.deepEqual(await ordered(page), names);
    await fits(page, preview);
    await order(page, "confirm").evaluate(el => el.click());
    assert.deepEqual(await ordered(page), names);
    await page.keyboard.press("Escape");
    assert.ok(await by(page, "organize").evaluate(el => el === document.activeElement));
    assert.deepEqual(await ordered(page), names);
    await by(page, "organize").click();
    await confirm(page);
    await result(page, "verified");
    await receipt(order(page, "report"), "organize_files");
    assert.deepEqual(await ordered(page), grouped);
    assert.equal(await by(page, "row").nth(2).getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("#active-file").textContent(), "花.jpg");
    await order(page, "undo").press("Enter");
    assert.deepEqual(await preview.locator("li bdi").allTextContents(), names);
    assert.deepEqual(await ordered(page), grouped);
    await confirm(page);
    await result(page, "restored");
    assert.deepEqual(await ordered(page), names);
    assert.equal(await by(page, "row").nth(3).getAttribute("aria-pressed"), "true");
    assert.equal(await page.evaluate(() => window.reads), 0);
  });
}

test("after organizing a local list the confirmed snapshot subset still names the same originals", { timeout: 30000 }, async t => {
  const page = await shelf(t);
  const original = [item("a10.txt", "first"), item("a2.txt", "small"), item("a2.txt", "extra")];
  await by(page, "original-input").setInputFiles(original);
  await by(page, "export").click();
  await by(page, "include").nth(1).uncheck();
  await by(page, "confirm").click();
  const snapshot = async () => {
    const [download] = await Promise.all([page.waitForEvent("download"), by(page, "download-snapshot").click()]);
    return JSON.parse(await readFile(await download.path(), "utf8"));
  };
  const first = await snapshot();
  assert.equal(first.entries.length, 2);
  assert.equal(await by(page, "organize").count(), 1);
  await by(page, "organize").click();
  await order(page, "mode").selectOption("name");
  await confirm(page);
  await result(page, "verified");
  await by(page, "cancel").click();
  assert.deepEqual(await ordered(page), ["a2.txt", "a2.txt", "a10.txt"]);
  await by(page, "export").click();
  assert.deepEqual(await by(page, "include").evaluateAll(items => items.map(el => el.checked)), [false, true, true]);
  await by(page, "confirm").click();
  assert.deepEqual(await snapshot(), { ...first, entries: first.entries.slice().reverse() });
});

test("saving a grouped shelf is separate and only the saved order survives locking and offline reopen",
  { timeout: 40000 }, async t => {
    const page = await start(t);
    await order(page, "mode").selectOption("size");
    await confirm(page);
    await result(page, "verified");
    await page.keyboard.press("Escape");
    const sizes = [names[2], names[0], names[1], names[3]];
    assert.deepEqual(await ordered(page), sizes);
    assert.equal(await by(page, "saved").count(), 0);
    const phrase = "only for this file fixture";
    await by(page, "persist").click();
    await by(page, "key").fill(phrase);
    await by(page, "repeat").fill(phrase);
    await by(page, "confirm").click();
    await page.locator('[data-testid="files-saved"][data-revision="1"]').waitFor();
    await by(page, "organize").click();
    await confirm(page);
    await result(page, "verified");
    await page.keyboard.press("Escape");
    assert.deepEqual(await ordered(page), grouped);
    await by(page, "lock").click();
    await by(page, "confirm").click();
    await by(page, "unlock").waitFor();
    assert.equal(await page.getByTestId("files-order-report").count(), 0);
    assert.doesNotMatch(await page.locator("body").innerText(), /clip.WAV|笔记\.md/);
    assert.ok((await page.reload()).fromServiceWorker());
    await by(page, "key").fill(phrase);
    await by(page, "unlock").click();
    await by(page, "row").first().waitFor();
    assert.deepEqual(await ordered(page), sizes);
    assert.equal(await by(page, "preview").count(), 0);
    await by(page, "organize").click();
    assert.equal(await order(page, "undo").count(), 0);
    await confirm(page);
    await result(page, "verified");
    assert.deepEqual(await ordered(page), grouped);
  });

for (const phase of ["request", "reply"]) {
  test("taking over a pending reorder keeps precisely the committed shelf · " + phase, { timeout: 30000 }, async t => {
    const page = await start(t);
    const gate = await holdAddEffect(page, phase);
    try {
      await confirm(page);
      assert.equal((await gate.evaluate(g => g.held)).target, "apply_order");
      const committed = phase === "reply";
      await result(page, committed ? "verifying" : "running");
      await by(page, "cancel").press("Enter");
      await result(page, committed ? "retained" : "stopped");
      assert.equal(await order(page, "report").count(), 0);
      assert.deepEqual(await ordered(page), committed ? grouped : names);
      await page.keyboard.press("Escape");
      await by(page, committed ? "up" : "down").click();
      const edited = await ordered(page);
      assert.notDeepEqual(edited, committed ? grouped : names);
      const bytes = await gate.evaluate(async g => {
        g.release();
        const length = await g.returned;
        await new Promise(requestAnimationFrame);
        return length;
      });
      if (phase === "request") assert.equal(bytes, 0, "retired before dispatch");
      else assert.ok(bytes > 0, "the held reply was already produced before takeover");
      assert.deepEqual(await ordered(page), edited);
    } finally { await disposeEffect(gate); }
  });
}

test("a stale preview, a changed list and an unavailable runtime never grant a shelf write", { timeout: 40000 }, async t => {
  for (const reason of ["preview", "list", "runtime"]) {
    const page = await start(t);
    if (reason === "runtime") await page.evaluate(() => { WebAssembly.Suspending = undefined; });
    else await (reason === "preview" ? order(page, "preview").locator("li bdi") : by(page, "row").locator(".row-info > bdi"))
      .first().evaluate(el => { el.textContent = "different file"; });
    await confirm(page);
    await result(page, "failed");
    assert.equal(await order(page, "report").count(), 0);
    if (reason !== "list") assert.deepEqual(await ordered(page), names);
    await page.keyboard.press("Escape");
    await by(page, "row").first().click();
    assert.equal(await page.locator("#active-file").textContent(), names[0]);
    await page.close();
  }
});

test("pagehide retires an approved sort during compilation even if the user returns to the same list",
  { timeout: 25000 }, async t => {
    const page = await start(t);
    const gate = await holdFirstCompilation(page);
    try {
      await confirm(page);
      await gate.evaluate(g => g.held);
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await page.getByRole("dialog").waitFor({ state: "detached" });
      await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
      await by(page, "row").nth(1).click();
      await by(page, "row").nth(0).click();
      await gate.evaluate(g => g.resume());
      await by(page, "organize").click();
      assert.deepEqual(await ordered(page), names);
      assert.equal(await order(page, "report").count(), 0);
      await confirm(page);
      await result(page, "verified");
      assert.deepEqual(await ordered(page), grouped);
    } finally { await gate.evaluate(g => g.resume()); await gate.dispose(); }
  });

test("a file review reads only the requested preview, marks the matching lines and hands back to the result",
  { timeout: 30000 }, async t => {
    const page = await shelf(t, { offlineFile: true, mobile: true });
    await by(page, "original-input").setInputFiles(files);
    await by(page, "row").nth(2).click();
    await by(page, "preview").click();
    await by(page, "excerpt").waitFor();
    assert.equal(await by(page, "lese-review").count(), 1);
    await page.evaluate(() => {
      window.originalSlice = File.prototype.slice;
      window.reads = 0;
      File.prototype.slice = () => { window.reads++; throw Error("no further reads"); };
    });
    await by(page, "lese-review").press("Enter");
    await doc(page, "run").press("Enter");
    await review(page);
    await receipt(doc(page, "report"), "review_document");
    const results = doc(page, "finding");
    assert.deepEqual(await results.evaluateAll(nodes => nodes.map(b => b.dataset.line)), ["2", "3", "84"]);
    await fits(page, page.getByRole("dialog"));
    await results.last().press("Enter");
    const match = by(page, "excerpt").locator("mark");
    assert.equal(await match.textContent(), "TODO");
    await match.waitFor();
    assert.equal(await by(page, "excerpt").textContent(), note);
    assert.ok(await match.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }));
    // Scrolling back by hand can leave the original hit marked.
    await results.last().press("Enter");
    assert.ok(await match.evaluate(el => el === document.activeElement), "return to the same line a second time");
    await by(page, "lese-back").press("Enter");
    assert.ok(await results.last().evaluate(el => el === document.activeElement));
    await doc(page, "query").fill("2 楼");
    assert.equal(await results.count(), 0);
    assert.equal(await match.count(), 0);
    await doc(page, "run").click();
    await review(page);
    assert.equal(await results.count(), 1);
    assert.equal(await page.evaluate(() => window.reads), 0);
    await page.keyboard.press("Escape");
    await page.evaluate(() => { File.prototype.slice = window.originalSlice; });
    await by(page, "preview").click();
    assert.equal(await doc(page, "finding").count(), 0);
    assert.equal(await by(page, "excerpt").textContent(), note);
  });

test("a truncated preview highlights its boundary instead of declaring the whole document clear",
  { timeout: 25000 }, async t => {
    const page = await shelf(t);
    await by(page, "original-input").setInputFiles(item("long.md", "A".repeat(512 * 1024) + "\nTODO"));
    await by(page, "preview").click();
    await by(page, "excerpt").waitFor();
    assert.equal(await by(page, "lese-review").count(), 1);
    await by(page, "lese-review").click();
    await doc(page, "run").click();
    await review(page);
    assert.equal(await doc(page, "finding").count(), 0);
    assert.match(await doc(page, "partial").textContent(), /512 KiB/);
    assert.doesNotMatch(await by(page, "excerpt").textContent(), /TODO/);
  });

test("exact sizes distinguish same-named files, and a canceled undo remains available until the shelf changes",
  { timeout: 30000 }, async t => {
    const page = await shelf(t, { mobile: true });
    await by(page, "original-input").setInputFiles([
      item("a.txt", "a".repeat(1024)), item("a.txt", "b".repeat(1025)), item("other.md", "c"),
    ]);
    await by(page, "row").last().click();
    await by(page, "organize").click();
    await order(page, "mode").selectOption("size");
    const sizes = async () => order(page, "preview").locator("li small").allTextContents();
    assert.match((await sizes())[0], /1025 B/);
    assert.match((await sizes())[1], /1024 B/);
    await confirm(page);
    await result(page, "verified");
    await order(page, "undo").press("Enter");
    assert.match((await sizes())[0], /1024 B/);
    await page.keyboard.press("Escape");
    await by(page, "organize").press("Enter");
    assert.equal(await order(page, "undo").count(), 1);
    await order(page, "undo").press("Enter");
    await confirm(page);
    await result(page, "restored");
    await order(page, "next").press("Enter");
    assert.ok(await order(page, "mode").evaluate(el => el === document.activeElement));
    await page.keyboard.press("Escape");
    await by(page, "row").first().click();
    await by(page, "preview").click();
    assert.equal((await by(page, "excerpt").textContent()).at(0), "a");
    await page.keyboard.press("Escape");
    await by(page, "down").click();
    await by(page, "organize").click();
    assert.equal(await order(page, "undo").count(), 0);
  });

test("all six phone layouts keep the first result visible and return to the previous reading position",
  { timeout: 60000 }, async t => {
    const labels = new Set();
    for (const locale of interfaceLocales) {
      const page = await start(t, { mobile: true, offlineFile: true, locale });
      labels.add(await by(page, "organize").textContent());
      await fits(page, page.getByRole("dialog"));
      await order(page, "mode").selectOption("type");
      await confirm(page);
      await result(page, "verified");
      await fits(page, page.getByRole("dialog"));
      await by(page, "cancel").click();
      await by(page, "row").first().click();
      await by(page, "preview").click();
      await by(page, "excerpt").waitFor();
      const scroller = page.locator(".popup-content");
      const anchor = await scroller.evaluate(el => { el.scrollTop = 650; return el.scrollTop; });
      assert.ok(anchor > 100);
      const toggle = by(page, "lese-review");
      const label = await toggle.textContent();
      await toggle.click();
      assert.notEqual(await toggle.textContent(), label);
      await doc(page, "query").fill("TODO");
      await doc(page, "query").press("Enter");
      await review(page);
      await fits(page, scroller);
      const line = doc(page, "finding");
      assert.equal(await line.getAttribute("data-line"), "84");
      assert.doesNotMatch(await line.textContent(), /[{}]/);
      assert.ok(await line.evaluate(el => {
        const r = el.getBoundingClientRect(), c = el.closest(".popup-content").getBoundingClientRect();
        return r.top >= c.top - 1 && r.bottom <= c.bottom + 1 && r.height >= 44;
      }), locale);
      await toggle.click();
      assert.equal(await doc(page, "report").count(), 0);
      assert.ok(Math.abs(await scroller.evaluate(el => el.scrollTop) - anchor) <= 1, locale);
      await page.close();
    }
    assert.equal(labels.size, 6);
  });

test("next and previous results reach every match in the same preview without reopening the original",
  { timeout: 25000 }, async t => {
    const page = await shelf(t, { mobile: true });
    const source = "公园导览\n" + "TODO 标记路线\n已查\n".repeat(81);
    await by(page, "original-input").setInputFiles(item("guide.md", source));
    await by(page, "preview").click();
    await by(page, "lese-review").click();
    await page.evaluate(() => {
      window.reads = 0;
      File.prototype.slice = () => { window.reads++; throw Error("no further reads"); };
    });
    const matches = doc(page, "finding");
    await doc(page, "run").click();
    await review(page);
    assert.equal(await matches.count(), 40);
    assert.match(await doc(page, "status").textContent(), /81/);
    assert.equal(await doc(page, "next").count(), 1);
    for (const [move, first, count] of [["next", "82", 40], ["next", "162", 1], ["previous", "82", 40]]) {
      await doc(page, move).press("Enter");
      await review(page);
      assert.equal(await matches.count(), count);
      assert.equal(await matches.first().getAttribute("data-line"), first);
      assert.deepEqual(await matches.evaluateAll(nodes => nodes.map(n => Number(n.dataset.line))),
        Array.from({ length: count }, (_, i) => Number(first) + 2 * i));
      await receipt(doc(page, "report"), "review_document");
      assert.ok(await doc(page, "status").evaluate(el => el === document.activeElement));
    }
    await matches.first().press("Enter");
    assert.equal(await by(page, "excerpt").locator("mark").textContent(), "TODO");
    assert.equal(await by(page, "excerpt").textContent(), source);
    await by(page, "lese-back").press("Enter");
    await doc(page, "query").fill("导览");
    assert.equal(await doc(page, "previous").count(), 0);
    await doc(page, "query").press("Enter");
    await review(page);
    assert.equal(await matches.getAttribute("data-line"), "1");
    assert.equal(await page.evaluate(() => window.reads), 0);
  });

test("on a short screen a reader can see the proposed and confirmed first file beside the status",
  { timeout: 30000 }, async t => {
    const page = await shelf(t, { mobile: true, offlineFile: true, locale: "es" });
    await page.setViewportSize({ width: 320, height: 540 });
    await by(page, "original-input").setInputFiles(files);
    await by(page, "organize").press("Enter");
    const first = order(page, "preview").locator("li bdi").first();
    const visible = loc => loc.evaluate(el => {
      const r = el.getBoundingClientRect(), c = el.closest(".popup-content").getBoundingClientRect();
      return r.top >= c.top - 1 && r.bottom <= c.bottom + 1 && r.height > 0;
    });
    for (const state of ["ready", "verified", "restored"]) {
      await result(page, state);
      assert.ok(await visible(order(page, "status")), "status · " + state);
      assert.equal(await first.textContent(), (state === "restored" ? names : grouped)[0]);
      assert.ok(await visible(first), "first item · " + state);
      if (state === "verified") await order(page, "undo").press("Enter");
      if (state !== "restored") await confirm(page);
    }
    await by(page, "cancel").click();
    assert.deepEqual(await ordered(page), names);
  });

test("the direct review entry opens one bounded local preview and waits before loading Lese",
  { timeout: 30000 }, async t => {
    const page = await shelf(t, { mobile: true, offlineFile: true });
    await page.evaluate(() => {
      window.observed = { compiles: 0, reads: [] };
      const compile = WebAssembly.compile, slice = File.prototype.slice;
      WebAssembly.compile = (...args) => { window.observed.compiles++; return compile(...args); };
      File.prototype.slice = function (start, end) {
        window.observed.reads.push([this.name, start, end]);
        return slice.call(this, start, end);
      };
    });
    await by(page, "original-input").setInputFiles([
      item("notes.MARKDOWN", "# Club\nTODO find a room\n" + "a".repeat(524288) + "\nTODO outside"),
      item("schedule.pdf", "TODO never a text preview"),
      item("cover.jpg", "TODO never in an image"),
    ]);
    const entry = by(page, "review-text");
    assert.equal(await entry.count(), 1);
    await fits(page, page.locator(".file-details"));
    assert.deepEqual(await page.evaluate(() => window.observed), { compiles: 0, reads: [] });
    await entry.press("Enter");
    await doc(page, "partial").waitFor();
    assert.ok(await by(page, "cancel").evaluate(el => el === document.activeElement));
    const reads = [["notes.MARKDOWN", 0, 524288]];
    assert.deepEqual(await page.evaluate(() => window.observed), { compiles: 0, reads });
    assert.equal(await doc(page, "finding").count(), 0);
    await doc(page, "run").click();
    await review(page);
    assert.equal(await doc(page, "finding").getAttribute("data-line"), "2");
    assert.deepEqual(await page.evaluate(() => window.observed), { compiles: 1, reads });
    await page.keyboard.press("Escape");
    assert.ok(await entry.evaluate(el => el === document.activeElement));
    for (const pos of [1, 2]) {
      await by(page, "row").nth(pos).click();
      assert.equal(await entry.count(), 0);
    }
    await by(page, "row").first().click();
    await by(page, "preview").click();
    await by(page, "excerpt").waitFor();
    assert.equal(await doc(page, "query").count(), 0);
    assert.equal(await by(page, "lese-review").getAttribute("aria-expanded"), "false");
    assert.deepEqual(await page.evaluate(() => window.observed), { compiles: 1, reads: [...reads, ...reads] });
  });

test("unsupported browsers explain both unavailable actions before compilation and preserve manual access",
  { timeout: 25000 }, async t => {
    for (const unavailable of ["Wasm", "JSPI"]) {
      const context = await browser.newContext();
      await emulateOffline(context);
      await forbidHttp(t, context);
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        await page.addInitScript(mode => {
          window.compiled = 0;
          if (mode === "Wasm") globalThis.WebAssembly = undefined;
          else {
            const compile = WebAssembly.compile;
            WebAssembly.compile = (...args) => { window.compiled++; return compile(...args); };
            WebAssembly.Suspending = undefined;
          }
        }, unavailable);
        await page.goto(portable + "#zh-CN");
        await by(page, "original-input").setInputFiles(files);
        await by(page, "organize").click();
        await confirm(page);
        await result(page, "failed");
        assert.match(await order(page, "status").textContent(), /浏览器.*手动/);
        assert.equal(await order(page, "report").count(), 0);
        assert.deepEqual(await ordered(page), names);
        await by(page, "cancel").click();
        await by(page, "down").click();
        assert.deepEqual(await ordered(page), [names[1], names[0], names[2], names[3]]);
        await by(page, "row").nth(2).click();
        await by(page, "review-text").click();
        await doc(page, "run").click();
        await status(page, "lese-review", "failed");
        assert.match(await doc(page, "status").textContent(), /浏览器.*手动/);
        assert.equal(await doc(page, "report").count(), 0);
        assert.equal(await doc(page, "finding").count(), 0);
        assert.equal(await by(page, "excerpt").textContent(), note);
        assert.equal(await page.evaluate(() => window.compiled), 0);
      } finally { await context.close(); }
    }
  });
