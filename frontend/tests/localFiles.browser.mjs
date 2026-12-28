import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, readFile, rename, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { baseUrl } from "./helpers/taskPayloadEditorBrowser.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import { checkLatePicker, checkSnapshotWarning } from "./helpers/fileKeyboard.mjs";

const path = "/personal/files.html";
const worker = "/personal/files-offline.js";
const by = (page, name) => page.getByTestId("files-" + name);
const go = (page, name) => by(page, name).click();
async function choose(page, button, files) {
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), go(page, button)]);
  assert.equal(picker.isMultiple(), button === "add");
  await picker.setFiles(files);
}
const upload = (page, name, files) => by(page, name).setInputFiles(files);
const input = (name, data) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(data) });
const secret = "private original <img src='https://example.invalid/test'>";
const source = input("work.txt", secret);
const other = input("notes.csv", "date,subject");
let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ headless: true, executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

async function open(t, mobile = false, acceptDownloads = true) {
  const device = mobile ? { viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true } : {};
  const context = await browser.newContext({ ...device, acceptDownloads });
  t.after(() => context.close());
  context.setDefaultTimeout(6000);
  return context.newPage();
}

async function ready(page) {
  await page.locator('[data-testid="files-availability"][data-state="ready"]').waitFor();
  const scopes = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations())
    .map(reg => [new URL(reg.scope).pathname, new URL(reg.active.scriptURL).pathname]));
  assert.deepEqual(scopes, [[path, worker]]);
}

async function fits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

async function download(page, button) {
  const [event] = await Promise.all([page.waitForEvent("download"), go(page, button)]);
  assert.equal(await event.failure(), null);
  return { name: event.suggestedFilename(), data: await readFile(await event.path()) };
}

test("the public sign-in page opens an isolated, bookmarkable file shelf before login in six locales", async t => {
  const login = await open(t, true);
  await login.goto(baseUrl + "/login");
  const link = by(login, "entry");
  for (const language of interfaceLocales) {
    await login.locator(".auth-header select").selectOption(language);
    await login.locator("html[lang='" + language + "']").waitFor({ state: "attached" });
    assert.equal(await link.getAttribute("href"), path + "#" + language);
    assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
    assert.equal(await link.evaluate(el => !el.closest("form") && el.getBoundingClientRect().height >= 44), true);
    await fits(login);
  }
  const [page] = await Promise.all([login.context().waitForEvent("page"), link.click()]);
  await ready(page);
  assert.equal(await page.evaluate(() => window.opener === null && !document.referrer), true);
  for (const language of interfaceLocales) {
    await by(page, "language").selectOption(language);
    await page.locator("html[lang='" + language + "']").waitFor({ state: "attached" });
    assert.equal(new URL(page.url()).hash, "#" + language);
    assert.ok(await by(page, "add").evaluate(el => el.getBoundingClientRect().height >= 44));
    await fits(page);
  }
  await login.context().setOffline(true);
  await page.reload();
  await ready(page);
  await by(page, "add").waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
});

async function pageWithShelf(t, mobile = false, acceptDownloads = true) {
  const page = await open(t, mobile, acceptDownloads);
  await page.goto(baseUrl + path + "#zh-CN");
  await ready(page);
  return page;
}

for (const action of ["switch", "remove", "return", "suspend", "add", "link", "open"]) {
  test("a late file choice cannot change a different selection · " + action, async t => {
    const page = await pageWithShelf(t, true);
    await page.context().setOffline(true);
    await checkLatePicker(page, action);
  });
}

for (const acceptDownloads of [false, true]) {
  test("snapshot export keeps unsaved edits protected · " + (acceptDownloads ? "completed" : "refused"), async t => {
    const page = await pageWithShelf(t, false, acceptDownloads);
    await checkSnapshotWarning(page, acceptDownloads);
  });
}

async function makeSnapshot(page) {
  await choose(page, "add", [source, other]);
  await by(page, "title").fill("航行记录");
  await by(page, "row").first().click();
  await go(page, "edit");
  await by(page, "name").fill("说明.txt");
  await by(page, "note").fill("交接说明");
  await go(page, "confirm");
  await go(page, "down");
  assert.match(await by(page, "row").last().innerText(), /交接说明/);
  await go(page, "export");
  await by(page, "cancel").waitFor();
  assert.equal(await by(page, "cancel").evaluate(el => document.activeElement === el), true);
  await go(page, "confirm");
  const result = await download(page, "download-snapshot");
  assert.equal(result.name, "collection.cyanrex");
  assert.ok(result.data.length <= 65536);
  assert.doesNotMatch(result.data.toString(), /private original|work\.txt|example\.invalid/);
  const doc = JSON.parse(result.data);
  assert.deepEqual(doc.entries.map(e => e.name), ["notes.csv", "说明.txt"]);
  assert.equal(doc.title, "航行记录");
  return input(result.name, result.data);
}

test("snapshot undo history stays with the original title until a replacement is approved", async t => {
  const page = await pageWithShelf(t);
  const title = by(page, "title"), snapshot = await makeSnapshot(page);
  await title.fill("航行记");
  await title.press("End");
  await page.keyboard.insertText("录");
  await choose(page, "open", snapshot);
  await go(page, "cancel");
  await title.press("ControlOrMeta+z");
  assert.equal(await title.inputValue(), "航行记");
  await title.press("ControlOrMeta+Shift+z");
  assert.equal(await title.inputValue(), "航行记录");
  await choose(page, "open", snapshot);
  await go(page, "confirm");
  await title.press("ControlOrMeta+z");
  assert.equal(await title.inputValue(), "航行记录");
  await go(page, "export");
  await go(page, "confirm");
  assert.deepEqual((await download(page, "download-snapshot")).data, snapshot.buffer);
});

test("two separate offline profiles exchange a snapshot and require confirmation to save the verified original", async t => {
  const sender = await pageWithShelf(t);
  const reader = await pageWithShelf(t, true);
  const reads = [], downloads = [];
  reader.on("download", event => downloads.push(event.suggestedFilename()));
  reader.on("request", req => { if (/^https?:/.test(req.url())) reads.push(req.method()); });
  await sender.context().setOffline(true);
  await reader.context().setOffline(true);
  const snapshot = await makeSnapshot(sender);
  await sender.close();
  await choose(reader, "open", snapshot);
  await by(reader, "row").last().click();
  await fits(reader);
  assert.equal(await by(reader, "title").inputValue(), "航行记录");
  assert.equal(await by(reader, "row").count(), 2);
  assert.equal(await by(reader, "save-copy").count(), 0);
  assert.equal(await by(reader, "preview").count(), 0);
  await upload(reader, "link-input", input("说明.txt", "x".repeat(source.buffer.length)));
  await go(reader, "confirm");
  await reader.locator('[data-testid="files-error"][data-code="mismatch"]').waitFor();
  assert.equal(await by(reader, "save-copy").count(), 0);
  await choose(reader, "link", source);
  await reader.keyboard.press("Escape");
  await by(reader, "confirm").waitFor({ state: "detached" });
  assert.equal(await by(reader, "save-copy").count(), 0);
  await choose(reader, "link", source);
  await go(reader, "confirm");
  await by(reader, "save-copy").waitFor();
  await go(reader, "preview");
  assert.equal(await by(reader, "excerpt").textContent(), secret);
  assert.equal(await by(reader, "excerpt").locator("img").count(), 0);
  await go(reader, "cancel");
  await go(reader, "save-copy");
  assert.match(await reader.locator("dialog").innerText(), /work\.txt/);
  await go(reader, "cancel");
  await reader.context().setOffline(false);
  assert.deepEqual(downloads, []);
  await go(reader, "save-copy");
  await go(reader, "confirm");
  await by(reader, "download-original").waitFor();
  assert.deepEqual(downloads, []);
  const copy = await download(reader, "download-original");
  assert.equal(copy.name, "work.txt");
  assert.ok(copy.data.equals(source.buffer));
  assert.deepEqual(downloads, ["work.txt"]);
  assert.deepEqual(reads, []);
  await fits(reader);
});

test("an explicit local cover is the only image transferred and can be hidden on receipt", async t => {
  const page = await pageWithShelf(t, true);
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 120; canvas.height = 75;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#119966";
    ctx.fillRect(0, 0, 120, 75);
    return canvas.toDataURL().split(",")[1];
  });
  await upload(page, "original-input", input("map.png", Buffer.from(png, "base64")));
  await go(page, "preview");
  const preview = await by(page, "image").getAttribute("src");
  assert.ok(preview.startsWith("data:image/jpeg;base64,") && preview.length <= 524288);
  await go(page, "cancel");
  assert.equal(await by(page, "cover").count(), 0);
  await go(page, "use-cover");
  await by(page, "cover").first().waitFor();
  await go(page, "export");
  await go(page, "confirm");
  const sent = await download(page, "download-snapshot");
  assert.equal(JSON.parse(sent.data).entries[0].cover.length, 15360);
  assert.ok(!sent.data.includes(png));
  const recipient = await pageWithShelf(t);
  await by(recipient, "saver").check();
  await upload(recipient, "snapshot-input", input(sent.name, sent.data));
  await by(recipient, "reveal").waitFor();
  assert.equal(await by(recipient, "cover").count(), 0);
  await go(recipient, "reveal");
  const pixel = await by(recipient, "cover").first().evaluate(canvas =>
    Array.from(canvas.getContext("2d").getImageData(40, 30, 1, 1).data));
  assert.ok(pixel[1] > 145 && pixel[0] < 30 && pixel[3] === 255);
  await go(recipient, "remove-cover");
  assert.equal(await by(recipient, "cover").count(), 0);
});

test("oversized, malformed and declined replacements never discard a current collection", async t => {
  const page = await pageWithShelf(t);
  const snapshot = await makeSnapshot(page);
  await by(page, "title").fill("保留原来的");
  for (const [buffer, reason] of [[Buffer.alloc(65537), "budget"], [Buffer.from('{"format":"other"}'), "invalid"]]) {
    await upload(page, "snapshot-input", input("oversize.cyanrex", buffer));
    await page.locator('[data-testid="files-error"][data-code="' + reason + '"]').waitFor();
    assert.equal(await by(page, "title").inputValue(), "保留原来的");
  }
  await upload(page, "snapshot-input", snapshot);
  await go(page, "cancel");
  assert.equal(await by(page, "title").inputValue(), "保留原来的");
  await upload(page, "snapshot-input", snapshot);
  await go(page, "confirm");
  assert.equal(await by(page, "title").inputValue(), "航行记录");
  assert.equal(await by(page, "row").count(), 2);
  assert.equal(await by(page, "save-copy").count(), 0);
  await go(page, "remove");
  await go(page, "cancel");
  assert.equal(await by(page, "row").count(), 2);
  await go(page, "remove");
  await go(page, "confirm");
  assert.equal(await by(page, "row").count(), 1);
});

test("a 20 GiB sparse video stays untouched until approved, cancellation drains only the current block", async t => {
  const directory = await mkdtemp(join(tmpdir(), "cyanrex-library-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const video = join(directory, "recording.mp4");
  await writeFile(video, "");
  await truncate(video, 20 * 1024 ** 3);
  const page = await pageWithShelf(t, true);
  const downloads = [];
  page.on("download", item => downloads.push(item.suggestedFilename()));
  await page.evaluate(() => {
    window.testReads = [];
    const slice = File.prototype.slice;
    File.prototype.slice = function (start, end, type) {
      if (this.name !== "recording.mp4") return slice.call(this, start, end, type);
      window.testReads.push([start, end]);
      const part = slice.call(this, start, end, type);
      if (window.testReads.length !== 1 || end > 4194304) throw new Error("extra read");
      const first = part.arrayBuffer();
      part.arrayBuffer = () => new Promise(resolve => { window.releaseFirst = () => resolve(first); });
      return part;
    };
    File.prototype.arrayBuffer = function () {
      window.testReads.push("whole");
      return Promise.reject(new Error("unbounded"));
    };
  });
  await upload(page, "original-input", video);
  await by(page, "row").waitFor();
  assert.match(await by(page, "row").innerText(), /20 GiB/);
  assert.equal(await by(page, "preview").count(), 0);
  await go(page, "export");
  assert.match(await page.locator(".read-size").innerText(), /20 GiB/);
  await go(page, "cancel");
  assert.deepEqual(await page.evaluate(() => window.testReads), []);
  await go(page, "export");
  await go(page, "confirm");
  await page.waitForFunction(() => !!window.releaseFirst);
  await go(page, "stop");
  assert.ok(await by(page, "add").isDisabled());
  assert.ok(await by(page, "stop").isDisabled());
  await page.evaluate(() => window.releaseFirst());
  await by(page, "work").waitFor({ state: "detached" });
  assert.deepEqual(await page.evaluate(() => window.testReads), [[0, 4194304]]);
  assert.ok(await by(page, "add").isEnabled());
  assert.equal(await page.locator("dialog").count(), 0);
  assert.equal(await by(page, "error").count(), 0);
  assert.deepEqual(downloads, []);
});

test("a lost source on preview leaves the snapshot available and never silently reuses the verified badge", async t => {
  const page = await pageWithShelf(t);
  await makeSnapshot(page);
  await by(page, "preview").waitFor();
  await page.evaluate(() => {
    const slice = File.prototype.slice;
    File.prototype.slice = function (...args) {
      if (this.name === "work.txt") throw new DOMException("private details", "NotReadableError");
      return slice.apply(this, args);
    };
  });
  await go(page, "preview");
  await page.locator('[data-testid="files-error"][data-code="read"]').waitFor();
  assert.equal(await by(page, "save-copy").count(), 0);
  assert.equal(await by(page, "preview").count(), 0);
  assert.ok(await by(page, "link").isVisible());
  assert.doesNotMatch(await page.locator("body").innerText(), /private details/);
  await go(page, "export");
  assert.equal(await page.locator(".read-size strong").innerText(), "0 B");
  await go(page, "confirm");
  const result = await download(page, "download-snapshot");
  assert.equal(JSON.parse(result.data).entries[1].name, "说明.txt");
});

test("excluding a private file from a handoff omits it from the snapshot and all verification reads", async t => {
  const page = await pageWithShelf(t);
  await upload(page, "original-input", [other, source]);
  await by(page, "row").last().click();
  await go(page, "edit");
  await by(page, "note").fill("private");
  await go(page, "confirm");
  await page.evaluate(() => {
    const slice = File.prototype.slice;
    window.filesRead = [];
    File.prototype.slice = function (...args) {
      window.filesRead.push(this.name);
      return slice.apply(this, args);
    };
  });
  await go(page, "export");
  await by(page, "include").last().uncheck();
  assert.equal(await page.locator(".read-size strong").innerText(), other.buffer.length + " B");
  await by(page, "include").first().uncheck();
  assert.ok(await by(page, "confirm").isDisabled());
  await by(page, "include").first().check();
  await go(page, "confirm");
  await by(page, "download-snapshot").waitFor();
  assert.deepEqual(await page.evaluate(() => window.filesRead), ["notes.csv"]);
  const result = await download(page, "download-snapshot");
  assert.deepEqual(JSON.parse(result.data).entries.map(e => e.name), ["notes.csv"]);
  assert.doesNotMatch(result.data.toString(), /private|work\.txt/);
  assert.deepEqual(await page.evaluate(() => window.filesRead), ["notes.csv", "collection.cyanrex"]);
  assert.equal(await by(page, "row").count(), 2);
  assert.match(await by(page, "row").last().innerText(), /private/);
});

test("portable HTML starts cold offline, survives a restart and restores only the selected snapshot", async t => {
  const directory = await mkdtemp(join(tmpdir(), "cyanrex-library-html-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const builder = await import("../scripts/build-local-draft-preview.mjs");
  const url = pathToFileURL(await builder.buildPortableFiles(directory)).href + "#zh-CN";
  const network = [];
  const boot = async () => {
    const page = await open(t);
    page.on("request", request => { if (/^https?:/.test(request.url())) network.push(request.method()); });
    await page.context().setOffline(true);
    await page.goto(url);
    await page.locator('[data-testid="files-availability"][data-state="file"]').waitFor();
    assert.equal(await by(page, "row").count(), 0);
    return page;
  };
  const first = await boot();
  const snapshot = await makeSnapshot(first);
  await first.context().close();
  const next = await boot();
  await upload(next, "snapshot-input", snapshot);
  await by(next, "link").waitFor();
  assert.equal(await by(next, "row").count(), 2);
  assert.equal(await by(next, "save-copy").count(), 0);
  assert.deepEqual(network, []);
});

test("the 64 KiB limit applies to the exact selection, even with hidden covers and very long display names", async t => {
  const page = await pageWithShelf(t, true);
  // Three received covers fit. Adding a fourth locally pushes this collection over budget.
  const cover = Buffer.alloc(11520, 32).toString("base64");
  const entries = Array.from({ length: 5 }, (_, i) => ({
    name: (i + 1) + "文".repeat(220) + ".png", bytes: i + 1,
    chunksSha256: "a".repeat(64), note: "b".repeat(250), ...(i < 3 ? { cover } : {}),
  }));
  const incoming = JSON.stringify({ format: "cyanrex.references", version: 1, title: "文件".repeat(46), entries });
  await upload(page, "snapshot-input", input("covers.cyanrex", incoming));
  await by(page, "row").nth(3).click();
  const png = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
  await upload(page, "cover-input", input("photo.png", Buffer.from(png, "base64")));
  await page.locator('[data-testid="files-error"][data-code="budget"]').waitFor();
  await by(page, "saver").check();
  await fits(page);
  await go(page, "export");
  assert.ok(await by(page, "confirm").isDisabled());
  assert.equal(await page.locator("dialog canvas").count(), 0);
  assert.ok(await page.locator("dialog").evaluate(el => el.scrollWidth <= el.clientWidth));
  await by(page, "include").first().uncheck();
  assert.ok(await by(page, "confirm").isEnabled());
  await go(page, "confirm");
  const result = await download(page, "download-snapshot");
  const chosen = JSON.parse(result.data).entries;
  assert.deepEqual(chosen.map(x => x.name), entries.slice(1).map(x => x.name));
  assert.equal(chosen.filter(x => x.cover).length, 3);
  assert.ok(result.data.length <= 65536);
  assert.equal(await by(page, "row").count(), 5);
});

test("only an explicit share gesture hands the snapshot to an available system share sheet", async t => {
  const page = await open(t);
  await page.addInitScript(() => {
    const shares = [];
    window.shares = shares;
    Object.defineProperty(navigator, "canShare", { value: data =>
      data.files.length === 1 && data.files[0].name === "collection.cyanrex" });
    Object.defineProperty(navigator, "share", { value: async data => {
      const snapshot = data.files[0];
      shares.push([Object.keys(data), data.files.length, snapshot.name, snapshot.size,
        (await snapshot.text()).includes("private original")]);
      if (shares.length === 1) throw new DOMException("Canceled", "AbortError");
    } });
  });
  await page.goto(baseUrl + path);
  await ready(page);
  await upload(page, "original-input", source);
  await go(page, "export");
  await go(page, "confirm");
  await by(page, "share").waitFor();
  assert.equal(await page.evaluate(() => window.shares.length), 0);
  await go(page, "share");
  await by(page, "share").waitFor();
  assert.equal(await page.evaluate(() => window.shares.length), 1);
  assert.equal(await by(page, "error").count(), 0);
  await go(page, "share");
  await page.locator("p[role=status]").waitFor();
  const calls = await page.evaluate(() => window.shares);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[1].slice(0, 3), [["files"], 1, "collection.cyanrex"]);
  assert.ok(calls[1][3] <= 65536);
  assert.equal(calls[1][4], false);
});

test("history retains an unsaved selection but clears it and both fields during passphrase setup", async t => {
  const page = await pageWithShelf(t);
  const title = "整理中";
  await upload(page, "original-input", source);
  await by(page, "title").fill(title);
  const restore = () => page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    const inputs = document.querySelectorAll('input[type="password"],[data-testid="files-row"]').length;
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    return inputs;
  });
  assert.equal(await restore(), 1);
  assert.equal(await by(page, "title").inputValue(), title);
  await by(page, "save-copy").waitFor();
  await go(page, "persist");
  for (const field of ["key", "repeat"]) await by(page, field).fill("fixture only phrase");
  assert.equal(await restore(), 0);
  await by(page, "add").waitFor();
  assert.equal(await by(page, "row").count(), 0);
  assert.equal(await by(page, "key").count(), 0);
  await upload(page, "original-input", other);
  assert.notEqual(await by(page, "title").inputValue(), title);
  assert.equal(await by(page, "row").count(), 1);
});

test("a later tab restoration cannot resume verification or an old download confirmation", async t => {
  const page = await pageWithShelf(t);
  await upload(page, "original-input", source);
  await go(page, "save-copy");
  await go(page, "confirm");
  await by(page, "download-original").waitFor();
  const downloads = [];
  page.on("download", event => downloads.push(event.suggestedFilename()));
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await by(page, "download-original").waitFor({ state: "detached" });
  assert.deepEqual(downloads, []);
  await by(page, "save-copy").waitFor();
  await go(page, "unlink");
  await by(page, "link").waitFor();
  assert.equal(await by(page, "save-copy").count(), 0);
  assert.equal(await by(page, "preview").count(), 0);
});

test("moving the selected item on a 320px phone keeps it visible without modifying the files", async t => {
  const page = await pageWithShelf(t, true);
  const collection = Array.from({ length: 32 }, (_, index) => input("log" + index + ".txt", String(index)));
  await choose(page, "add", collection);
  await by(page, "row").nth(31).click();
  await go(page, "up");
  await go(page, "up");
  await go(page, "up");
  await go(page, "up");
  await go(page, "up");
  assert.equal(await page.locator("#active-file").innerText(), "log31.txt");
  await page.waitForFunction(() => {
    const list = document.querySelector(".file-list");
    const active = list.querySelector('[aria-pressed="true"]').getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    return active.top >= bounds.top && active.bottom <= bounds.bottom;
  }, undefined, { timeout: 1800 });
  await choose(page, "add", [source]);
  await page.locator('[data-testid="files-error"][data-code="count"]').waitFor();
  assert.equal(await by(page, "row").count(), 32);
  await go(page, "preview");
  assert.equal(await by(page, "excerpt").textContent(), "31");
  await fits(page);
});

test("a verified local copy that changes is detached before another save", async t => {
  const page = await pageWithShelf(t, true);
  const snap = await makeSnapshot(page);
  await choose(page, "open", snap);
  await go(page, "confirm");
  await choose(page, "link", other);
  await go(page, "confirm");
  await by(page, "save-copy").waitFor();
  await page.evaluate(() => {
    const slice = File.prototype.slice;
    File.prototype.slice = function (start, end, type) {
      return this.name === "notes.csv" ? new Blob([new Uint8Array(end - start)]) : slice.call(this, start, end, type);
    };
  });
  const downloads = [];
  page.on("download", event => downloads.push(event.suggestedFilename()));
  await go(page, "save-copy");
  await go(page, "confirm");
  await page.locator('[data-testid="files-error"][data-code="mismatch"]').waitFor();
  assert.equal(await by(page, "save-copy").count(), 0);
  assert.equal(await by(page, "download-original").count(), 0);
  assert.ok(await by(page, "link").isVisible());
  assert.deepEqual(downloads, []);
});

test("moving an actual file requires relinking and uses its new local name on download", async t => {
  const directory = await mkdtemp(join(tmpdir(), "cyanrex-library-move-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const oldPath = join(directory, "initial.txt");
  const newPath = join(directory, "moved.txt");
  const text = "local fixture\n".repeat(4000);
  await writeFile(oldPath, text);
  const page = await pageWithShelf(t);
  await page.context().setOffline(true);
  await choose(page, "add", oldPath);
  await go(page, "export");
  await go(page, "confirm");
  await by(page, "download-snapshot").waitFor();
  await go(page, "cancel");
  await rename(oldPath, newPath);
  await go(page, "preview");
  await page.locator('[data-testid="files-error"][data-code="read"]').waitFor();
  assert.equal(await by(page, "save-copy").count(), 0);
  await choose(page, "link", newPath);
  await go(page, "confirm");
  await go(page, "preview");
  assert.ok(await by(page, "excerpt").textContent() === text);
  await go(page, "cancel");
  await go(page, "save-copy");
  await go(page, "confirm");
  const result = await download(page, "download-original");
  assert.equal(result.name, "moved.txt");
  assert.ok(result.data.equals(Buffer.from(text)));
});

test("choosing a language before adding files localizes a fresh collection but preserves an existing title", async t => {
  const page = await pageWithShelf(t, true);
  await by(page, "language").selectOption("en");
  await choose(page, "add", [source]);
  assert.equal(await by(page, "title").inputValue(), "My files");
  await by(page, "title").fill("Title chosen by owner");
  await by(page, "language").selectOption("ko");
  assert.equal(await by(page, "title").inputValue(), "Title chosen by owner");
  assert.match(await by(page, "row").innerText(), /work\.txt/);
  await fits(page);
});
