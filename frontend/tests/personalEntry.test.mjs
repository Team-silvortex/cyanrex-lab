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

function loadWorker(scope = url, address = workerURL, source = worker) {
  const events = new Map();
  // No fetch, cache, message channel, cookie store, IDB or client APIs are supplied.
  const self = {
    location: new URL(address), registration: { scope },
    addEventListener: (name, handler) => events.set(name, handler),
  };
  runInNewContext(source, { self, URL, Response }, { timeout: 2000 });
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

test("file library has one dedicated local store and cannot claim the editor or account", async () => {
  const files = origin + "/personal/files.html";
  const script = origin + "/personal/files-offline.js";
  const output = await builder.buildFilesEntry(dir);
  const source = await readFile(join(dir, "files-offline.js"), "utf8");
  const document = await readFile(output, "utf8");
  assert.equal(output, join(dir, "files.html"));
  assert.match(document, /indexedDB\.open/);
  assert.match(document, /cyanrex\.personal-files/);
  assert.ok(!/\/auth\/me|__NEXT_DATA__|\/platform\/v1\/|localStorage|sessionStorage|cyanrex_locale/.test(document));
  assert.ok(!/cyanrex\.personal-draft|cyanrex\.local-draft|cyanrex\.task-draft/.test(document));
  assert.ok(!/cyanrex\.personal-files/.test(html));
  const handle = loadWorker(files, script, source);
  for (const fragment of ["", ...interfaceLocales.map(locale => "#" + locale)]) {
    const reply = await handle({ url: files + fragment });
    assert.equal(reply.status, 200);
    assert.ok(await reply.text() === document);
    assert.match(reply.headers.get("content-security-policy"), /connect-src 'none'/);
    assert.equal(reply.headers.get("cache-control"), "no-store");
    assert.equal(reply.headers.get("x-frame-options"), "DENY");
  }
  for (const changes of [
    {}, { url: workerURL }, { url: script }, { url: origin + "/login" }, { url: files + "?foo=1" },
    { url: files + "#not-a-locale" }, { url: files, method: "POST" }, { url: files, destination: "iframe" },
  ]) assert.equal(handle(changes), undefined);
  assert.equal(loadWorker(files, workerURL, source)({ url: files }), undefined);
  assert.equal(loadWorker(url, script, source)({ url: files }), undefined);
  assert.equal(loadWorker()({ url: files }), undefined);
  assert.ok(await readFile(join(dir, "draft.html"), "utf8") === html);
  assert.ok(await readFile(join(dir, "offline.js"), "utf8") === worker);
});

test("portable file library boots with no site, worker, storage or bundled user content", async () => {
  const file = await builder.buildPortableFiles(dir);
  assert.equal(file, join(dir, "cyanrex-local-files.html"));
  const standalone = await readFile(file, "utf8");
  const policy = standalone.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.match(policy, /connect-src 'none'/);
  assert.doesNotMatch(policy, /worker-src/);
  assert.ok(!/serviceWorker|indexedDB|\/personal\/files-offline\.js|__NEXT_DATA__|\/auth\/me/.test(standalone));
  for (const tag of ["script", "style"]) {
    const blocks = [...standalone.matchAll(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "g"))];
    assert.equal(blocks.length, 1);
    const hash = createHash("sha256").update(blocks[0][1]).digest("base64");
    assert.ok(policy.includes(tag + "-src 'sha256-" + hash + "'"));
  }
});
