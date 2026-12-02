import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { content, copy, entry } from "../platformTasks/data.mjs";

// Owned loopback HTTP MOCK only. The original thirteen production assets and CSP
// stay unchanged; no real authentication, SQL, TLS, Artifact or server COMMIT runs.
const root = new URL("../../../engine/src/bin/cyanrex-platform/session_ui/", import.meta.url);
const files = ["app.js", "labels.js", "tasks.js", "task-contract.js", "task-edit.js", "request.js", "style.css",
  "body-contract.js", "task-save/taskContentSave.js", "task-save/taskSaveContract.js", "task-save/taskDraft.js",
  "task-save/taskPayloadLanguage.js"];
export const SESSION = "/platform/v1/session", INDEX = "/platform/v1/task-index";
export const CREATE = "/platform/v1/tasks", TASK = `${CREATE}/`;
export const active = '{"schema_version":1,"authenticated":true}';
export const invalid = '{"schema_version":1,"error":{"code":"invalid_session","outcome":"unconfirmed"}}';
export const failed = '{"schema_version":1,"error":{"code":"service_unavailable","outcome":"unconfirmed"}}';
export const counts = { fixtures: 0, posts: 0, reads: 0 };
export async function waitFor(check) {
  const until = Date.now() + 4000;
  while (!check()) {
    assert.ok(Date.now() < until, "owned create fixture did not reach expected observation");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}
export function created(record) {
  const body = JSON.parse(record.body);
  const snapshot = content(entry(10, { title: body.title, revision: 1, payload_items: 0 }), []);
  snapshot.task.reference.task_id = body.task_id;
  delete snapshot.contents;
  return copy(snapshot);
}

export async function setup(browser, options = {}) {
  const assets = new Map([["/platform/", { type: "text/html; charset=utf-8", body: await readFile(new URL("index.html", root)) }]]);
  assert.match(assets.get("/platform/").body.toString("utf8"), /data-task-text-publication="disabled"/);
  assert.doesNotMatch(assets.get("/platform/").body.toString("utf8"), /data-task-text-publication="enabled"/);
  for (const file of files) assets.set(`/platform/ui/${file}`, {
    type: `${file.endsWith("css") ? "text/css" : "text/javascript"}; charset=utf-8`, body: await readFile(new URL(file, root)),
  });
  assert.equal(assets.size, 13, "preserve the thirteen original production assets");
  const rust = await readFile(new URL("../session_ui.rs", root), "utf8");
  const policy = rust.match(/const POLICY: &str = "([^"\n]+)";/)?.[1];
  assert.ok(policy, "use the actual production CSP");
  const headers = { "content-security-policy": policy, "cache-control": "no-store", pragma: "no-cache",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY",
    "cross-origin-resource-policy": "same-origin", "cross-origin-opener-policy": "same-origin" };
  const records = [], violations = [], errors = [], pending = new Set();
  let f;
  const permitted = record => (record.method === "POST" && record.path === CREATE && record.url === CREATE)
    || (record.method === "GET" && (record.path === SESSION || record.path === INDEX
      || /^\/platform\/v1\/tasks\/[a-f0-9-]{36}$/.test(record.path)));
  const server = createServer(async (request, response) => {
    pending.add(response); response.on("close", () => pending.delete(response));
    const url = new URL(request.url, f.origin), record = { method: request.method, path: url.pathname,
      url: request.url, headers: request.headers, body: "", response };
    for await (const chunk of request) {
      record.body += chunk.toString("utf8");
      if (Buffer.byteLength(record.body) > 64 * 1024) { response.destroy(); return; }
    }
    records.push(record);
    const asset = assets.get(record.path);
    if (record.method === "GET" && asset && !url.search) {
      response.writeHead(200, { ...headers, "content-type": asset.type }); response.end(asset.body); return;
    }
    if (record.path.startsWith("/platform/v1/")) {
      if (!permitted(record)) {
        violations.push("blocked unexpected API method or target"); response.writeHead(405, headers); response.end(); return;
      }
      if (record.method === "POST") counts.posts++; else counts.reads++;
      if (options.api) return options.api(record, f);
      return f.respond(record, record.path === SESSION ? 200 : 503, record.path === SESSION ? active : failed);
    }
    response.writeHead(404, headers); response.end();
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  let context;
  try {
    context = await browser.newContext({ viewport: options.viewport || { width: 1180, height: 1050 },
      locale: "en-US", hasTouch: Boolean(options.touch) });
    if (options.fastTimeout) await context.addInitScript(() => {
      const original = window.setTimeout;
      window.setTimeout = function(callback, delay, ...args) {
        return original.call(this, callback, delay === 10_000 ? 250 : delay, ...args);
      };
    });
    if (options.init) await context.addInitScript(options.init);
    await context.route("**/*", route => {
      if (new URL(route.request().url()).origin !== origin) {
        violations.push("blocked unexpected external traffic"); return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage(); page.setDefaultTimeout(4000);
    page.on("pageerror", error => errors.push(error.message));
    counts.fixtures++;
    f = { page, context, origin, records, violations, errors,
      api: path => records.filter(record => record.path.startsWith("/platform/v1/") && (!path || path === record.path)),
      posts: () => records.filter(record => record.method === "POST" && record.path === CREATE),
      holdHeaders(record, status, extra = {}) {
        assert.ok(!record.response.headersSent && !record.response.writableEnded);
        record.response.writeHead(status, { ...headers, "content-type": "application/json", ...extra });
        record.response.flushHeaders();
      },
      respond(record, status, body, extra = {}) {
        if (record.response.destroyed || record.response.writableEnded) return false;
        record.response.writeHead(status, { ...headers, "content-type": "application/json", ...extra });
        record.response.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); return true;
      },
      async session(expected = "active") { await page.waitForFunction(value => document.querySelector("#status")?.dataset.state === value, expected); },
      async state(expected) { await page.waitForFunction(value => document.querySelector("#task-edit-state")?.dataset.state === value, expected); },
      async readState(expected) { await page.waitForFunction(value => document.querySelector("#task-read-state")?.dataset.state === value, expected); },
      async ready() { await page.waitForFunction(() => document.body.dataset.busy === "false"); },
      async safe() {
        assert.deepEqual(violations, []); assert.deepEqual(errors, []);
        assert.ok(f.api().every(permitted), "only the exact collection POST and selected reads are permitted");
        assert.ok(records.every(record => record.method === "GET"
          || (record.method === "POST" && record.path === CREATE && record.url === CREATE)),
        "no other HTTP write target is permitted, even outside the API prefix");
        assert.ok(records.every(record => !record.path.startsWith("/api/") && !record.path.startsWith("/engine/")));
        assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
      },
      async close() {
        await context.close();
        for (const response of pending) response.destroy();
        server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
        assert.equal(server.listening, false);
      },
    };
    return f;
  } catch (error) {
    await context?.close(); for (const response of pending) response.destroy();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); throw error;
  }
}
