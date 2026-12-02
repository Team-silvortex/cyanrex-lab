import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { created } from "../platformTaskCreate/browserFixture.mjs";
import { SESSION, TASK, active } from "../platformTaskBody/browserFixture.mjs";

// Independent, opt-in mock profile for the create-ACK admission test only. It grants
// exactly collection POST plus Session/content GET, never Artifact POST or content PUT.
// This leaves both earlier fixtures' request allowlists unchanged.
const root = new URL("../../../engine/src/bin/cyanrex-platform/session_ui/", import.meta.url);
const CREATE = "/platform/v1/tasks";
const files = ["app.js", "labels.js", "tasks.js", "task-contract.js", "task-edit.js", "request.js", "style.css",
  "body-contract.js", "task-save/taskContentSave.js", "task-save/taskSaveContract.js", "task-save/taskDraft.js",
  "task-save/taskPayloadLanguage.js"];
export const createCounts = { fixtures: 0, posts: 0, reads: 0 };
export async function setupCreated(browser) {
  let html = await readFile(new URL("index.html", root), "utf8");
  assert.match(html, /data-task-text-publication="disabled"/);
  html = html.replace('data-task-text-publication="disabled"', 'data-task-text-publication="enabled"');
  const assets = new Map([["/platform/", { type: "text/html; charset=utf-8", body: html }]]);
  for (const file of files) assets.set(`/platform/ui/${file}`, {
    type: `${file.endsWith("css") ? "text/css" : "text/javascript"}; charset=utf-8`, body: await readFile(new URL(file, root)),
  });
  assert.equal(assets.size, 13);
  const rust = await readFile(new URL("../session_ui.rs", root), "utf8");
  const policy = rust.match(/const POLICY: &str = "([^"\n]+)";/)?.[1]; assert.ok(policy);
  const headers = { "content-security-policy": policy, "cache-control": "no-store", pragma: "no-cache",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY",
    "cross-origin-resource-policy": "same-origin", "cross-origin-opener-policy": "same-origin" };
  const records = [], errors = [], violations = [], pending = new Set();
  let origin, receipt = null;
  const permitted = record => record.url === record.path && ((record.method === "POST" && record.path === CREATE)
    || (record.method === "GET" && (record.path === SESSION
      || record.path === `${TASK}${receipt?.task.reference.task_id}`)));
  const respond = (record, body, status = 200) => {
    record.response.writeHead(status, { ...headers, "content-type": "application/json" });
    record.response.end(JSON.stringify(body));
  };
  const server = createServer(async (request, response) => {
    pending.add(response); response.on("close", () => pending.delete(response));
    const url = new URL(request.url, origin), record = { method: request.method, path: url.pathname,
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
        violations.push("unexpected API target or method"); response.writeHead(405, headers); response.end(); return;
      }
      if (record.method === "POST") {
        createCounts.posts++; receipt = created(record); respond(record, receipt, 201);
      } else {
        createCounts.reads++;
        respond(record, record.path === SESSION ? JSON.parse(active) : { ...receipt, contents: [] });
      }
      return;
    }
    if (record.method !== "GET") violations.push("unexpected non-API write");
    response.writeHead(404, headers); response.end();
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  let context;
  try {
    context = await browser.newContext({ viewport: { width: 1180, height: 1050 }, locale: "en-US", serviceWorkers: "block" });
    await context.route("**/*", route => {
      if (new URL(route.request().url()).origin !== origin) {
        violations.push("unexpected external traffic"); return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage(); page.setDefaultTimeout(4000);
    page.on("pageerror", () => errors.push("unexpected create admission page error")); createCounts.fixtures++;
    return { page, origin, records,
      api: path => records.filter(record => record.path.startsWith("/platform/v1/") && (!path || path === record.path)),
      async session() { await page.waitForFunction(() => document.querySelector("#status")?.dataset.state === "active"); },
      async ready() { await page.waitForFunction(() => document.body.dataset.busy === "false"); },
      async state(expected) { await page.waitForFunction(value => document.querySelector("#task-edit-state")?.dataset.state === value, expected); },
      async readState(expected) { await page.waitForFunction(value => document.querySelector("#task-read-state")?.dataset.state === value, expected); },
      async safe() {
        assert.deepEqual(errors, []); assert.deepEqual(violations, []);
        for (const record of records.filter(item => item.path.startsWith("/platform/v1/"))) {
          assert.ok(permitted(record)); assert.equal(record.headers.authorization, undefined);
          assert.equal(record.headers["x-cyanrex-platform-request"], "1");
          assert.equal(record.headers["sec-fetch-mode"], "same-origin"); assert.equal(record.headers["sec-fetch-site"], "same-origin");
          if (record.method === "POST") {
            assert.equal(record.headers.origin, origin); assert.equal(record.headers["content-type"], "application/json");
          }
        }
        assert.ok(records.every(record => record.method === "GET" || (record.method === "POST" && record.url === CREATE)));
        assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
      },
      async close() {
        await context.close(); for (const response of pending) response.destroy();
        server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
      },
    };
  } catch (error) {
    await context?.close(); for (const response of pending) response.destroy();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); throw error;
  }
}
