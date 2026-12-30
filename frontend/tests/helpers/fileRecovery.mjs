import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The Playwright WebKit offline switch also disables Blob reads and file: URLs.
// Check the worker response on navigation, stop the bookmark origin for recovery
// tests, and reject HTTP(S) during file operations on every engine.
export async function emulateOffline(context) {
  if (context.browser().browserType().name() !== "webkit") await context.setOffline(true);
}

export async function forbidHttp(t, context) {
  const requests = [];
  await context.route(/^https?:/, route => {
    requests.push(route.request().method());
    return route.abort("internetdisconnected");
  });
  t.after(() => assert.deepEqual(requests, []));
}

export function registerFileRecovery({ offlineShelf, by, go, choose, download }) {
  test("moving an actual file requires relinking and uses its new local name on download", async t => {
    const directory = await mkdtemp(join(tmpdir(), "cyanrex-library-move-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const oldPath = join(directory, "initial.txt");
    const newPath = join(directory, "moved.txt");
    const text = "local fixture\n".repeat(4000);
    await writeFile(oldPath, text);
    const page = await offlineShelf(t);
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

  async function movedBeforeRead(t, multiple) {
    const directory = await mkdtemp(join(tmpdir(), "cyanrex-library-first-read-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const names = multiple ? ["agenda.txt", "private.txt", "minutes.txt"] : ["minutes.txt"];
    const paths = names.map(name => join(directory, name));
    for (const path of paths) await writeFile(path, "meeting notes\n");
    const page = await offlineShelf(t, true);
    const downloads = [];
    page.on("download", event => downloads.push(event.suggestedFilename()));
    await choose(page, "add", paths);
    await by(page, "row").last().click();
    await go(page, "edit");
    await by(page, "note").fill("keep this note");
    await go(page, "confirm");
    await by(page, "row").first().click();
    const newPath = join(directory, "moved.txt");
    await rename(paths.at(-1), newPath);
    return { page, newPath, downloads };
  }

  for (const action of ["preview", "save-copy"]) {
    test("first read of a moved file offers a new baseline without losing the note · " + action, async t => {
      const { page, newPath, downloads } = await movedBeforeRead(t, false);
      await go(page, action);
      if (action === "save-copy") await go(page, "confirm");
      await page.locator('[data-testid="files-error"][data-code="read"]').waitFor();
      assert.equal(await by(page, "save-copy").count(), 0);
      assert.equal(await by(page, "preview").count(), 0);
      assert.match(await by(page, "row").innerText(), /keep this note/);
      await choose(page, "link", newPath);
      await by(page, "baseline").waitFor();
      await go(page, "cancel");
      assert.ok(await by(page, "link").isVisible());
      await choose(page, "link", newPath);
      await go(page, "confirm");
      await go(page, "preview");
      assert.equal(await by(page, "excerpt").textContent(), "meeting notes\n");
      assert.deepEqual(downloads, []);
    });
  }

  const choices = page => by(page, "include").evaluateAll(fields => fields.map(field => field.checked));

  test("a refused snapshot download keeps the same subset on retry without reading a private original", async t => {
    const page = await offlineShelf(t, true, false);
    await choose(page, "add", ["agenda", "private"].map(name =>
      ({ name: name + ".txt", mimeType: "text/plain", buffer: Buffer.from(name) })));
    await page.evaluate(() => {
      const slice = File.prototype.slice;
      window.privateReads = 0;
      File.prototype.slice = function (...range) {
        if (this.name === "private.txt") window.privateReads++;
        return slice.apply(this, range);
      };
    });
    await go(page, "export");
    await by(page, "include").last().uncheck();
    await go(page, "confirm");
    const [request] = await Promise.all([page.waitForEvent("download"), go(page, "download-snapshot")]);
    assert.notEqual(await request.failure(), null);
    await by(page, "handoff-hint").waitFor();
    await go(page, "export");
    assert.deepEqual(await choices(page), [true, false]);
    await go(page, "confirm");
    await by(page, "download-snapshot").waitFor();
    assert.equal(await page.evaluate(() => window.privateReads), 0);
    await go(page, "cancel");
    await go(page, "export");
    assert.deepEqual(await choices(page), [true, false]);
    await by(page, "include").last().check();
    await go(page, "confirm");
    await by(page, "download-snapshot").waitFor();
    assert.equal(await page.evaluate(() => window.privateReads), 1);
  });

  test("keyboard recovery reaches the moved original directly after an export error", async t => {
    const { page } = await movedBeforeRead(t, true);
    await page.setViewportSize({ width: 320, height: 568 });
    await by(page, "export").press("Enter");
    await by(page, "confirm").press("Enter");
    const warning = by(page, "error");
    await warning.waitFor();
    assert.ok(await warning.evaluate(node => node === document.activeElement), "the failure receives focus");
    assert.match(await warning.innerText(), /3 .*minutes\.txt/);
    await page.keyboard.press("Tab");
    assert.ok(await by(page, "link").evaluate(node => {
      const rect = node.getBoundingClientRect();
      return node === document.activeElement && rect.top >= 0 && rect.bottom <= innerHeight;
    }), "one Tab reaches the visible relink action");
    await by(page, "persist").press("Enter");
    await by(page, "key").waitFor();
    await page.keyboard.press("Escape");
    await by(page, "key").waitFor({ state: "detached" });
    assert.ok(await warning.isVisible());
    assert.ok(await by(page, "persist").evaluate(node => node === document.activeElement),
      "a previous failure must not steal focus from a later dialog");
  });

  test("failed snapshot names the moved row and keeps private entries excluded through relinking", async t => {
    const { page, newPath, downloads } = await movedBeforeRead(t, true);
    await go(page, "export");
    await by(page, "include").nth(1).uncheck();
    await go(page, "confirm");
    const warning = page.locator('[data-testid="files-error"][data-code="read"]');
    await warning.waitFor();
    assert.equal(await by(page, "row").last().getAttribute("aria-pressed"), "true");
    assert.match(await warning.innerText(), /minutes\.txt/);
    assert.doesNotMatch(await warning.innerText(), /private|cyanrex-library-first-read/);
    assert.match(await by(page, "row").last().innerText(), /keep this note/);
    assert.ok(await by(page, "link").isVisible());
    await go(page, "export");
    assert.deepEqual(await choices(page), [true, false, false]);
    assert.ok(await by(page, "include").last().isDisabled());
    await go(page, "cancel");
    await choose(page, "link", newPath);
    await by(page, "baseline").waitFor();
    await go(page, "confirm");
    await by(page, "preview").waitFor();
    await go(page, "export");
    assert.deepEqual(await choices(page), [true, false, true]);
    assert.deepEqual(downloads, []);
    await go(page, "confirm");
    const { data } = await download(page, "download-snapshot");
    assert.deepEqual(JSON.parse(data).entries.map(e => [e.name, e.note]),
      [["agenda.txt", ""], ["minutes.txt", "keep this note"]]);
    assert.ok(!data.includes("private"));
    assert.equal(await by(page, "row").count(), 3);
  });

  test("stopping snapshot preparation keeps exclusions and ignores a late read failure", async t => {
    const page = await offlineShelf(t);
    await choose(page, "add", ["agenda", "private", "minutes"].map(name =>
      ({ name: name + ".txt", mimeType: "text/plain", buffer: Buffer.from("sample") })));
    await page.evaluate(() => {
      const slice = File.prototype.slice;
      File.prototype.slice = function (...args) {
        if (this.name !== "minutes.txt") return slice.apply(this, args);
        return { arrayBuffer: () => new Promise((_, reject) => {
          window.finishRead = () => reject(new DOMException("private", "NotReadableError"));
        }) };
      };
    });
    await go(page, "export");
    await by(page, "include").nth(1).uncheck();
    await go(page, "confirm");
    await page.waitForFunction(() => !!window.finishRead);
    await go(page, "stop");
    await page.evaluate(() => window.finishRead());
    await by(page, "work").waitFor({ state: "detached" });
    assert.equal(await by(page, "error").count(), 0);
    assert.equal(await by(page, "row").first().getAttribute("aria-pressed"), "true");
    await go(page, "export");
    assert.ok(await by(page, "include").last().isEnabled());
    assert.deepEqual(await choices(page), [true, false, true]);
  });
}
