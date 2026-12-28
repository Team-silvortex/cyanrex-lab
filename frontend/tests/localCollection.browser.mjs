import assert from "node:assert/strict";
import { readFile, rename, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { baseUrl } from "./helpers/taskPayloadEditorBrowser.mjs";
import { bookmarkServer, collectionProfile as profile } from "./helpers/personalBrowser.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import {
  checkCollectionCommit, checkCollectionDialogs, checkCollectionUnlock, checkCollectionWriteFocus,
  checkFileDialogs, checkFileError, checkMoveFocus, checkRemoveFocus,
} from "./helpers/fileKeyboard.mjs";

const by = (page, id) => page.getByTestId("files-" + id);
const go = (page, id) => by(page, id).click();
const input = (page, id, value) => by(page, id).fill(value);
const original = (name, bytes) => ({ name, mimeType: "text/plain", buffer: Buffer.from(bytes) });
const file = original("private-name.txt", "local text only");
const phrase = "a synthetic local phrase";
const title = "会前资料 🐲";
const dbName = "cyanrex.personal-files";

test("offline file dialogs return keyboard focus after cancellation and preview", checkFileDialogs);
test("offline collection dialogs return focus after chained confirmations", checkCollectionDialogs);
test("a slow collection save keeps focus through failure and a fresh save", checkCollectionWriteFocus);
test("confirmed local writes stop offering cancellation until settlement", async t => {
  const f = await profile(t);
  await checkCollectionCommit(await f.restart());
});
test("a failed collection unlock keeps the retry field and explanation together", checkCollectionUnlock);
test("keyboard ordering follows the moved file when it reaches a boundary", checkMoveFocus);
test("keyboard removal leaves focus off the next destructive action and identifies an empty list", checkRemoveFocus);
for (const action of ["edit", "persist"]) {
  test("short file dialogs keep feedback above the footer · " + action, t => checkFileError(t, action));
}

async function save(page, first = false, passphrase = phrase) {
  await go(page, "persist");
  if (first) {
    await input(page, "key", passphrase);
    await input(page, "repeat", passphrase);
  }
  await go(page, "confirm");
}
async function saved(page, revision) {
  await page.locator('[data-testid="files-saved"][data-revision="' + revision + '"]').waitFor();
}
async function unlock(page, passphrase = phrase) {
  await input(page, "key", passphrase);
  await go(page, "unlock");
}
async function error(page, code) {
  await page.locator('[data-testid="files-local-error"][data-code="' + code + '"]').waitFor();
}
async function fits(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
}
async function seed(page) {
  await by(page, "original-input").setInputFiles(file);
  await input(page, "title", title);
  await save(page, true);
  await saved(page, 1);
}

test("one explicit private save survives an offline browser restart without reading or retaining originals",
  { timeout: 45000 }, async t => {
    const f = await profile(t, true);
    const live = await f.restart();
    const video = join(f.path, "recording.mp4");
    await writeFile(video, "");
    await truncate(video, 20 * 1024 ** 3);
    await live.evaluate(() => {
      window.sourceReads = 0;
      for (const key of ["slice", "arrayBuffer", "stream", "text"]) {
        File.prototype[key] = () => { window.sourceReads++; throw new Error("unexpected read"); };
      }
    });
    await by(live, "original-input").setInputFiles(video);
    await by(live, "original-input").setInputFiles(file);
    await input(live, "title", title);
    await go(live, "edit");
    await input(live, "name", "手记.txt");
    await input(live, "note", "未公开的备注");
    await go(live, "confirm");
    await go(live, "up");
    await save(live, true);
    await saved(live, 1);
    await fits(live);
    assert.equal(await live.evaluate(() => window.sourceReads), 0);
    assert.equal(await live.evaluate(() => localStorage.length + sessionStorage.length), 0);
    const stored = await live.evaluate(async database => {
      const open = indexedDB.open(database);
      const db = await new Promise(resolve => { open.onsuccess = () => resolve(open.result); });
      try {
        const all = db.transaction("revisions").objectStore("revisions").getAll();
        const [value] = await new Promise(resolve => { all.onsuccess = () => resolve(all.result); });
        return [Object.keys(value).sort(), Object.keys(value.saved).sort(),
          value.saved.body instanceof Uint8Array, value.saved.body.length, new TextDecoder().decode(value.saved.body)];
      } finally { db.close(); }
    }, dbName);
    assert.deepEqual(stored.slice(0, 3), [["pending", "saved", "version"], ["body", "iv", "revision", "salt", "savedAt"], true]);
    assert.ok(stored[3] < 2048);
    assert.doesNotMatch(stored[4], /手记|备注|recording|private-name|local text|synthetic/);
    const offline = await f.restart(true);
    await by(offline, "unlock").waitFor();
    await fits(offline);
    assert.equal(await by(offline, "row").count(), 0);
    assert.doesNotMatch(await offline.locator("body").innerText(), /会前资料|手记|备注|recording/);
    await unlock(offline, "incorrect phrase only");
    await error(offline, "locked");
    assert.equal(await by(offline, "row").count(), 0);
    await unlock(offline);
    await saved(offline, 1);
    assert.equal(await by(offline, "title").inputValue(), title);
    const rows = await by(offline, "row").allInnerTexts();
    assert.equal(rows.length, 2);
    assert.match(rows[0], /手记\.txt[\s\S]*未公开的备注/);
    assert.match(rows[1], /recording\.mp4[\s\S]*20 GiB/);
    assert.equal(await by(offline, "row").locator('[data-state="unverified"]').count(), 2);
    assert.equal(await by(offline, "save-copy").count(), 0);
    assert.equal(await by(offline, "preview").count(), 0);
    await go(offline, "export");
    assert.equal(await by(offline, "confirm").isDisabled(), true);
    await go(offline, "cancel");
    await fits(offline);
  });

test("with the server gone and the original moved, offline edits survive a second cold launch",
  { timeout: 45000 }, async t => {
    const path = "/personal/files.html", worker = "/personal/files-offline.js";
    const { site, requests, stop } = await bookmarkServer(t, path, worker);
    const f = await profile(t, true, site + path + "#zh-CN");
    const first = await f.restart();
    const source = join(f.path, "meeting.txt");
    await writeFile(source, "local only");
    await by(first, "original-input").setInputFiles(source);
    await save(first, true);
    await saved(first, 1);
    await stop();
    assert.deepEqual(requests, [["GET", path], ["GET", worker]]);
    await rename(source, join(f.path, "moved.txt"));

    // Keep Chromium online for this launch. No process is listening on the original port.
    const second = await f.restart();
    await unlock(second);
    await saved(second, 1);
    assert.equal(await by(second, "link").isVisible(), true);
    assert.equal(await by(second, "preview").count(), 0);
    await go(second, "edit");
    await input(second, "note", "离线补充的记录");
    await go(second, "confirm");
    await save(second);
    await saved(second, 2);

    const third = await f.restart(true);
    await unlock(third);
    await saved(third, 2);
    assert.match(await by(third, "row").innerText(), /meeting\.txt[\s\S]*离线补充的记录/);
    assert.equal(await by(third, "save-copy").count(), 0);
    await fits(third);
  });

test("saved fingerprints survive a restart and bind only the selected snapshot entries", async t => {
  const f = await profile(t);
  const page = await f.restart();
  await by(page, "original-input").setInputFiles([file, original("private.csv", "keep me private")]);
  await go(page, "export");
  await by(page, "include").nth(1).uncheck();
  await go(page, "confirm");
  await by(page, "download-snapshot").waitFor();
  await go(page, "cancel");
  await save(page, true);
  await saved(page, 1);
  const restored = await f.restart(true);
  await unlock(restored);
  await saved(restored, 1);
  assert.equal(await by(restored, "row").locator('[data-state="missing"]').count(), 1);
  assert.equal(await by(restored, "row").locator('[data-state="unverified"]').count(), 1);
  await by(restored, "link-input").setInputFiles(original(file.name, "local text only".toUpperCase()));
  await go(restored, "confirm");
  await restored.locator('[data-testid="files-error"][data-code="mismatch"]').waitFor();
  assert.equal(await by(restored, "save-copy").count(), 0);
  await by(restored, "link-input").setInputFiles(file);
  await go(restored, "confirm");
  await by(restored, "save-copy").waitFor();
  await go(restored, "export");
  assert.equal(await by(restored, "include").nth(1).isChecked(), false);
  assert.equal(await by(restored, "include").nth(1).isDisabled(), true);
  await go(restored, "confirm");
  const [download] = await Promise.all([restored.waitForEvent("download"), go(restored, "download-snapshot")]);
  const text = await readFile(await download.path(), "utf8");
  assert.doesNotMatch(text, /private\.csv|local text only|savedAt|revision|synthetic/);
  assert.equal(JSON.parse(text).entries.length, 1);
  await by(restored, "row").last().click();
  await by(restored, "link-input").setInputFiles(original("renamed.csv", "keep me private"));
  await by(restored, "baseline").waitFor();
  await go(restored, "cancel");
  assert.equal(await by(restored, "save-copy").count(), 0);
  await by(restored, "link-input").setInputFiles(original("renamed.csv", "keep me private"));
  await go(restored, "confirm");
  await by(restored, "save-copy").waitFor();
  await save(restored);
  await saved(restored, 2);
  const next = await f.restart(true);
  await unlock(next);
  await saved(next, 2);
  assert.equal(await by(next, "row").locator('[data-state="missing"]').count(), 2);
});

test("a selective handoff leaves two independent private lists after both browsers restart offline",
  { timeout: 45000 }, async t => {
    const owner = await profile(t);
    const guest = await profile(t, true);
    const first = await owner.restart();
    const second = await guest.restart();
    for (const page of [first, second]) await page.context().setOffline(true);
    const otherPhrase = "separate guest phrase";
    await by(first, "original-input").setInputFiles([
      original("minutes.md", "internal"), original("board.jpg", "sample binary"),
      original("video.mp4", "sample clip"), original("private-plan.txt", "local only"),
    ]);
    await input(first, "title", title);
    await by(first, "row").last().click();
    await go(first, "edit");
    await input(first, "note", "给自己看的私人批注");
    await go(first, "confirm");
    await save(first, true);
    await saved(first, 1);
    await go(first, "export");
    await by(first, "include").first().uncheck();
    await by(first, "include").last().uncheck();
    await go(first, "confirm");
    const [download] = await Promise.all([first.waitForEvent("download"), go(first, "download-snapshot")]);
    const buffer = await readFile(await download.path());
    assert.deepEqual(JSON.parse(buffer).entries.map(item => item.name), ["board.jpg", "video.mp4"]);
    assert.doesNotMatch(buffer.toString(), /minutes|private|私人批注|sample binary|sample clip/);
    await save(first);
    await saved(first, 2);

    await by(second, "snapshot-input").setInputFiles({ name: download.suggestedFilename(),
      mimeType: "application/octet-stream", buffer });
    await go(second, "down");
    await input(second, "title", "乙的笔记");
    await save(second, true, otherPhrase);
    await saved(second, 1);
    const reader = await guest.restart(true);
    await unlock(reader, otherPhrase);
    await saved(reader, 1);
    assert.equal(await by(reader, "title").inputValue(), "乙的笔记");
    assert.equal(await by(reader, "row").count(), 2);
    assert.match(await by(reader, "row").first().innerText(), /video\.mp4/);
    assert.doesNotMatch(await reader.locator("body").innerText(), /minutes|private|私人批注/);
    const author = await owner.restart(true);
    await unlock(author);
    await saved(author, 2);
    assert.equal(await by(author, "title").inputValue(), title);
    const rows = await by(author, "row").allInnerTexts();
    assert.equal(rows.length, 4);
    assert.match(rows[1], /board\.jpg/);
    assert.match(rows[2], /video\.mp4/);
    assert.match(rows[3], /给自己看的私人批注/);
  });

test("an interrupted save cannot silently promote a pending list or lose its predecessor", async t => {
  const f = await profile(t);
  const first = await f.restart();
  await seed(first);
  await first.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, key) {
      const request = put.call(this, value, key);
      if (this.transaction.db.name === "cyanrex.personal-files" && !value.pending) this.transaction.abort();
      return request;
    };
  });
  await go(first, "export");
  await go(first, "confirm");
  await by(first, "download-snapshot").waitFor();
  await go(first, "cancel");
  await input(first, "title", "新修改");
  await save(first);
  await error(first, "unknown");
  assert.equal(await by(first, "title").inputValue(), "新修改");
  const second = await f.restart(true);
  await unlock(second);
  await by(second, "candidate").waitFor();
  assert.match(await by(second, "candidate").innerText(), /新修改/);
  assert.match(await by(second, "previous").innerText(), /未核验/);
  assert.match(await by(second, "candidate").innerText(), /未关联原件/);
  await by(second, "candidate").locator("summary").click();
  assert.match(await by(second, "candidate").locator("code").innerText(), /^[0-9a-f]{64}$/);
  assert.ok((await by(second, "previous").innerText()).includes(title));
  assert.equal(await by(second, "persist").count(), 0);
  await go(second, "keep");
  await go(second, "cancel");
  await by(second, "candidate").waitFor();
  await go(second, "use");
  await go(second, "confirm");
  await saved(second, 2);
  assert.equal(await by(second, "title").inputValue(), "新修改");
  const final = await f.restart(true);
  await unlock(final);
  await saved(final, 2);
  assert.equal(await by(final, "title").inputValue(), "新修改");
  assert.equal(await by(final, "candidate").count(), 0);
});

test("stale tabs keep edits but cannot overwrite or delete another revision", async t => {
  const f = await profile(t);
  const one = await f.restart();
  await seed(one);
  const two = await f.tab();
  const three = await f.tab();
  for (const page of [two, three]) {
    await page.bringToFront();
    await unlock(page);
    await saved(page, 1);
  }
  await one.bringToFront();
  await input(one, "title", "最新保存");
  await save(one);
  await saved(one, 2);
  await two.bringToFront();
  await input(two, "title", "我的修改");
  await save(two);
  await error(two, "conflict");
  assert.equal(await by(two, "title").inputValue(), "我的修改");
  assert.equal(await by(two, "persist").isEnabled(), false);
  assert.equal(await by(two, "delete").count(), 0);
  await three.bringToFront();
  await go(three, "manage");
  await go(three, "delete");
  await go(three, "confirm");
  await error(three, "conflict");
  await two.bringToFront();
  await go(two, "reopen");
  await go(two, "cancel");
  assert.equal(await by(two, "title").inputValue(), "我的修改");
  await go(two, "reopen");
  await go(two, "confirm");
  await unlock(two);
  await saved(two, 2);
  assert.equal(await by(two, "title").inputValue(), "最新保存");
});

test("locking or page suspension clears private UI and deleting requires a separate decision", async t => {
  const f = await profile(t, true);
  const page = await f.restart();
  await seed(page);
  await input(page, "title", "uncommitted");
  await go(page, "lock");
  await go(page, "cancel");
  assert.equal(await by(page, "title").inputValue(), "uncommitted");
  await go(page, "lock");
  await go(page, "confirm");
  await unlock(page);
  await saved(page, 1);
  assert.equal(await by(page, "title").inputValue(), title);
  await go(page, "edit");
  assert.equal(await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    const cleared = !document.querySelector('[data-testid="files-name"],[data-testid="files-row"]');
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    return cleared;
  }), true);
  await by(page, "unlock").waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /会前资料|private-name/);
  await unlock(page);
  await go(page, "manage");
  await go(page, "delete");
  await go(page, "cancel");
  await saved(page, 1);
  await go(page, "manage");
  await go(page, "delete");
  await go(page, "confirm");
  // The Add button exists during deletion. Wait for the verified delete to close its prompt.
  await by(page, "confirm").waitFor({ state: "detached" });
  await by(page, "add").waitFor();
  assert.equal(await by(page, "saved").count(), 0);
  assert.equal(await by(page, "row").count(), 0);
  const next = await f.restart(true);
  await by(next, "add").waitFor();
  assert.equal(await by(next, "unlock").count(), 0);
});

test("a late unlock cannot reveal a private list after returning through the page cache", async t => {
  const f = await profile(t);
  const page = await f.restart();
  await seed(page);
  const next = await f.restart(true, () => {
    const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
    crypto.subtle.decrypt = async (...args) => {
      const bytes = await decrypt(...args);
      crypto.subtle.decrypt = decrypt;
      await new Promise(resolve => { window.finishUnlock = resolve; });
      return bytes;
    };
  });
  await unlock(next);
  await next.waitForFunction(() => !!window.finishUnlock);
  assert.equal(await by(next, "key").inputValue(), "");
  await next.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await next.locator('[data-testid="files-unlock"]:enabled').waitFor();
  await next.evaluate(async () => {
    window.finishUnlock();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  assert.equal(await by(next, "row").count(), 0);
  assert.equal(await by(next, "key").inputValue(), "");
  await unlock(next);
  await saved(next, 1);
  assert.equal(await by(next, "title").inputValue(), title);
});

test("storage denial offers an explicit temporary list, never an overwrite or a fallback save", async t => {
  const f = await profile(t);
  const page = await f.restart();
  await seed(page);
  const blocked = await f.restart(true, () => {
    Object.defineProperty(window, "indexedDB", { get() { throw new DOMException("denied", "SecurityError"); } });
  });
  await error(blocked, "unavailable");
  assert.equal(await by(blocked, "add").count(), 0);
  await go(blocked, "temporary");
  await by(blocked, "original-input").setInputFiles(file);
  assert.equal(await by(blocked, "persist").count(), 0);
  assert.equal(await by(blocked, "export").count(), 1);
  const ok = await f.restart(true);
  await unlock(ok);
  await saved(ok, 1);
});

test("setup needs matching phrases and is cancelable on a narrow screen in each language", async t => {
  const f = await profile(t, true);
  const page = await f.restart();
  await by(page, "original-input").setInputFiles(file);
  for (const locale of interfaceLocales) {
    await by(page, "language").selectOption(locale);
    await go(page, "persist");
    await input(page, "key", phrase);
    await input(page, "repeat", phrase + "!");
    await go(page, "confirm");
    await error(page, "mismatch");
    await fits(page);
    await go(page, "cancel");
    assert.equal(await by(page, "saved").count(), 0);
  }
  const offline = await f.restart(true);
  await by(offline, "add").waitFor();
  assert.equal(await by(offline, "row").count(), 0);
});

test("an interrupted first write is never presented as confirmed and may be selected after restart", async t => {
  const f = await profile(t);
  const page = await f.restart(false, () => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, key) {
      if (this.transaction.db.name === "cyanrex.personal-files" && value.saved) this.transaction.abort();
      return put.call(this, value, key);
    };
  });
  await by(page, "original-input").setInputFiles(file);
  await save(page, true);
  await error(page, "unknown");
  assert.equal(await by(page, "saved").count(), 0);
  assert.equal(await by(page, "persist").isDisabled(), true);
  const next = await f.restart(true);
  await unlock(next);
  await by(next, "candidate").waitFor();
  assert.equal(await by(next, "previous").count(), 0);
  assert.equal(await by(next, "keep").count(), 0);
  await go(next, "use");
  await go(next, "confirm");
  await saved(next, 1);
  assert.match(await by(next, "row").innerText(), /private-name/);
});

test("the web library and personal draft unlock separately, deleting the library does not touch the draft", async t => {
  const f = await profile(t);
  const page = await f.restart();
  const draftURL = baseUrl + "/personal/draft.html#zh-CN";
  const phrase2 = "draft fixture isolated";
  async function draftPage(context) {
    const draft = await context.newPage();
    await draft.goto(draftURL);
    await draft.locator('[data-testid="personal-availability"][data-state="ready"]').waitFor();
    return name => draft.getByTestId("personal-" + name);
  }
  const draft = await draftPage(page.context());
  await draft("body").fill("independent notes");
  await draft("save").click();
  await draft("key").fill(phrase2);
  await draft("repeat").fill(phrase2);
  await draft("confirm").click();
  await draft("saved").waitFor();
  await seed(page);
  const next = await f.restart(true);
  await unlock(next, phrase2);
  await error(next, "locked");
  await unlock(next);
  await saved(next, 1);
  await go(next, "manage");
  await go(next, "delete");
  await go(next, "confirm");
  await by(next, "confirm").waitFor({ state: "detached" });
  const third = await f.restart(true);
  await by(third, "add").waitFor();
  const restored = await draftPage(third.context());
  await restored("key").fill(phrase2);
  await restored("unlock").click();
  await restored("saved").waitFor();
  assert.equal(await restored("body").inputValue(), "independent notes");
});

test("storage corruption blocks writes and does not leak a decrypted list into a temporary one", async t => {
  const f = await profile(t);
  const page = await f.restart();
  await seed(page);
  await page.evaluate(async dbName => {
    const open = indexedDB.open(dbName);
    const db = await new Promise(resolve => { open.onsuccess = () => resolve(open.result); });
    const tx = db.transaction("revisions", "readwrite");
    const store = tx.objectStore("revisions");
    const read = store.get("personal");
    read.onsuccess = () => store.put({ ...read.result, version: 99 }, "personal");
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
    db.close();
  }, dbName);
  const blocked = await f.restart(true);
  await error(blocked, "invalid");
  assert.equal(await by(blocked, "persist").count(), 0);
  await go(blocked, "temporary");
  await by(blocked, "add").waitFor();
  assert.equal(await by(blocked, "row").count(), 0);
  await go(blocked, "reopen");
  await error(blocked, "invalid");
});

test("a temporary list cannot overwrite a saved list, and exporting all files does not save an edit", async t => {
  const f = await profile(t);
  const live = await f.restart();
  await seed(live);
  await input(live, "title", "share this revision");
  await go(live, "export");
  await go(live, "confirm");
  const [doc] = await Promise.all([live.waitForEvent("download"), go(live, "download-snapshot")]);
  assert.equal(await doc.failure(), null);
  assert.equal(await by(live, "persist").isEnabled(), true);
  const other = await f.tab();
  await go(other, "temporary");
  await by(other, "original-input").setInputFiles(original("unrelated.txt", "unrelated"));
  assert.equal(await by(other, "persist").count(), 0);
  await go(other, "reopen");
  await go(other, "confirm");
  await unlock(other);
  await saved(other, 1);
  assert.equal(await by(other, "title").inputValue(), title);
  assert.equal(await by(other, "row").count(), 1);
});

test("a private collection restores explicit covers beyond the snapshot limit without reopening originals", async t => {
  const f = await profile(t, true);
  const page = await f.restart();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0ea689";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL().split(",")[1];
  });
  await by(page, "original-input").setInputFiles(Array.from({ length: 5 }, (_, i) => ({
    name: "board-" + i + ".png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  })));
  for (let i = 0; i < 5; i++) {
    await by(page, "row").nth(i).click();
    await go(page, "use-cover");
    await by(page, "remove-cover").waitFor();
  }
  await page.locator('[data-testid="files-error"][data-code="budget"]').waitFor();
  await save(page, true);
  await saved(page, 1);
  const recovered = await f.restart(true);
  assert.equal(await by(recovered, "cover").count(), 0);
  await unlock(recovered);
  await saved(recovered, 1);
  const covers = by(recovered, "row").locator("canvas");
  assert.equal(await covers.count(), 5);
  const pixel = await covers.last().evaluate(canvas =>
    Array.from(canvas.getContext("2d").getImageData(5, 5, 1, 1).data));
  assert.ok(pixel[0] < 30 && pixel[1] > 145 && pixel[2] > 110 && pixel[3] === 255);
  assert.equal(await by(recovered, "preview").count(), 0);
  await by(recovered, "saver").check();
  assert.equal(await covers.count(), 0);
  await fits(recovered);
});
