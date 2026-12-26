import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { runInNewContext } from "node:vm";
import * as builder from "../scripts/build-local-draft-preview.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";

const origin = "https://ui.example.invalid";
const url = origin + "/personal/draft.html";
const workerURL = origin + "/personal/offline.js";
let dir, html, worker;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "cyanrex-personal-build-"));
  await builder.buildPersonalEntry(dir);
  html = await readFile(join(dir, "draft.html"), "utf8");
  worker = await readFile(join(dir, "offline.js"), "utf8");
});
after(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

function loadWorker(scope = url, address = workerURL) {
  const events = new Map();
  // No fetch, cache, message channel, cookie store, IDB or client APIs are supplied.
  const self = {
    location: new URL(address), registration: { scope },
    addEventListener: (name, handler) => events.set(name, handler),
  };
  runInNewContext(worker, { self, URL, Response }, { timeout: 2000 });
  assert.deepEqual([...events.keys()], ["fetch"]);
  return changes => {
    let reply;
    const request = { url, method: "GET", mode: "navigate", destination: "document", ...changes };
    events.get("fetch")({ request, respondWith(value) { assert.equal(reply, undefined); reply = value; } });
    return reply;
  };
}

test("the worker only replays the exact public editor for a top-level GET", async () => {
  const handle = loadWorker();
  const reply = await handle({});
  assert.equal(reply.status, 200);
  assert.ok((await reply.text()) === html, "offline shell matches the built public document");
  assert.equal(reply.headers.get("cache-control"), "no-store");
  assert.equal(reply.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(reply.headers.get("referrer-policy"), "no-referrer");
  assert.equal(reply.headers.get("x-frame-options"), "DENY");
  assert.equal(reply.headers.get("x-content-type-options"), "nosniff");
  assert.match(reply.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(reply.headers.has("set-cookie"), false);
  for (const locale of interfaceLocales) {
    const localized = await handle({ url: url + "#" + locale });
    assert.ok(localized, "the declared locale fragment must work offline: " + locale);
    assert.ok(await localized.text() === html);
  }
  for (const change of [
    { method: "POST" }, { method: "HEAD" }, { mode: "cors" }, { destination: "iframe" }, { destination: "script" },
    { url: origin + "/" }, { url: origin + "/login" }, { url: origin + "/auth/me" }, { url: origin + "/tasks/new" },
    { url: origin + "/dashboard" }, { url: workerURL }, { url: url + ".json" }, { url: url + "/tail" },
    { url: url + "?" }, { url: url + "?#en" }, { url: url + "#" },
    { url: url + "?next=private" }, { url: url + "?next=private#en" }, { url: url + "#unknown" },
    { url: url + "#en&extra" }, { url: "https://other.example.invalid/personal/draft.html" },
  ]) assert.equal(handle(change), undefined);
  assert.equal(loadWorker(origin + "/")({}), undefined);
  assert.equal(loadWorker(url, origin + "/different.js")({}), undefined);
});

test("only the embedded code and style run and no server or user data enters the editor bundle", () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(csp);
  for (const rule of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
    "worker-src 'self'"]) assert.ok(csp.split("; ").includes(rule), rule);
  for (const tag of ["script", "style"]) {
    const blocks = [...html.matchAll(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "g"))];
    assert.equal(blocks.length, 1);
    const digest = createHash("sha256").update(blocks[0][1]).digest("base64");
    assert.ok(csp.split("; ").includes(tag + "-src 'sha256-" + digest + "'"));
  }
  const markup = html.replace(/<script>[\s\S]*?<\/script>/, "");
  assert.ok(!/<script\b|<link[^>]*\bstylesheet\b/i.test(markup));
  assert.ok(!/\/auth\/me|ebpf_code_v1|cyanrex_locale|__NEXT_DATA__/.test(html));
  assert.ok(!html.includes(process.cwd()));
});

test("the standalone HTML retains its no-worker policy", async () => {
  const file = await builder.buildLocalDraftPreview(dir);
  const standalone = await readFile(file, "utf8");
  const csp = standalone.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /worker-src/);
  assert.doesNotMatch(standalone, /\/personal\/offline\.js/);
});
