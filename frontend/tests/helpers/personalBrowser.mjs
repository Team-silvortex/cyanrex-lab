import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseUrl } from "./taskPayloadEditorBrowser.mjs";

// Serve just this built bookmark and its worker, then close the listener before a cold launch.
export async function bookmarkServer(t, editor, worker) {
  const documents = new Map(await Promise.all([editor, worker].map(async path => [
    path, await readFile(new URL("../../public" + path, import.meta.url)),
  ])));
  const requests = [];
  const server = createServer((request, response) => {
    requests.push([request.method, request.url]);
    const content = documents.get(request.url);
    if (!content) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, {
      "Content-Type": request.url === worker ? "application/javascript" : "text/html; charset=utf-8",
      "Cache-Control": "no-store", "Service-Worker-Allowed": editor,
    });
    response.end(content);
  });
  const stop = async () => {
    if (!server.listening) return;
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  };
  t.after(stop);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const site = "http://127.0.0.1:" + server.address().port;
  return { site, requests, stop };
}

// Keep one temporary profile across browser processes. Synthetic originals live outside it.
export async function browserProfile(t, options = {}) {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  const path = await mkdtemp(join(tmpdir(), "cyanrex-personal-browser-"));
  const errors = [];
  let context;
  t.after(async () => {
    try { await context?.close(); }
    finally { await rm(path, { recursive: true, force: true }); }
    assert.deepEqual(errors, []);
  });
  async function launch(offline = false) {
    await context?.close();
    context = await chromium.launchPersistentContext(join(path, "profile"), {
      headless: true, executablePath: process.env.CYANREX_CHROMIUM_PATH, locale: "en",
      offline, acceptDownloads: true, ...options,
    });
    context.setDefaultTimeout(10000);
    context.on("page", page => {
      page.on("pageerror", () => errors.push("page error"));
      page.on("websocket", () => errors.push("unexpected socket"));
    });
    return context;
  }
  return { launch, path };
}

export async function collectionProfile(t, phone = false, bookmark = baseUrl + "/personal/files.html#zh-CN") {
  const { launch, path } = await browserProfile(t, phone
    ? { viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true } : {});
  let context;
  async function tab(url = bookmark, setup, expectOffline = false) {
    const page = await context.newPage();
    if (setup) await page.addInitScript(setup);
    const response = await page.goto(url);
    if (expectOffline) {
      assert.equal(await page.evaluate(() => navigator.onLine), false);
      assert.equal(response.fromServiceWorker(), true);
    }
    await page.locator('[data-testid="files-availability"][data-state="ready"]').waitFor();
    return page;
  }
  async function restart(offline = false, setup) {
    context = await launch(offline);
    context.setDefaultTimeout(6000);
    return tab(bookmark, setup, offline);
  }
  return { restart, tab, path };
}
