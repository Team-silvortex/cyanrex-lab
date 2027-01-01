import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { runInNewContext } from "node:vm";
import * as builder from "../scripts/build-local-draft-preview.mjs";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import { withFeatureImports } from "./helpers/featureImports.mjs";

const language = await withFeatureImports(() => import("../src/features/personal/language.ts"));
const origin = "https://ui.example.invalid";
const url = origin + "/personal/draft.html";
const workerURL = origin + "/personal/offline.js";
const accountPreferences = /localStorage|sessionStorage|cyanrex_locale/;
const workspaceMessages = /loginHintDefault|resumeTemplateMissing|src\/i18n\/(?:catalog|translations)\.ts/;
let dir, html, worker;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "cyanrex-personal-build-"));
  await builder.buildPersonalEntry(dir);
  html = await readFile(join(dir, "draft.html"), "utf8");
  worker = await readFile(join(dir, "offline.js"), "utf8");
});
after(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

function languageTab(t, address) {
  const location = new URL(address);
  const history = { replaceState: t.mock.fn((state, title, href) => { location.href = new URL(href, location).href; }) };
  const previous = globalThis.window;
  globalThis.window = Object.assign(new EventTarget(), { location, history, navigator: { language: "zh-TW" } });
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const change = hash => { location.hash = hash; window.dispatchEvent(new Event("hashchange")); };
  return { location, history, change };
}

test("personal pages offer the same ordered languages as the workspace", async () => {
  const { localeLabels } = await import("../src/i18n/localeRegistry.ts");
  assert.deepEqual(Object.entries(language.languages), Object.entries(localeLabels));
  assert.deepEqual(Object.keys(language.languages), ["en", "zh-CN", "zh-Hant", "es", "ja", "ko"]);
});

test("draft and file bookmarks keep different rules for unknown and cleared fragments", t => {
  const { change } = languageTab(t, url + "#ja");
  assert.equal(language.preferred(), "ja");
  for (const page of ["draft", "files"]) {
    const seen = [];
    const refreshBookmark = t.mock.fn();
    const stop = language.watchLanguage({ page, setLocale: locale => seen.push(locale), refreshBookmark });
    change("#es");
    change("#unknown");
    assert.deepEqual(seen, page === "draft" ? ["es"] : ["es", "zh-Hant"]);
    change("#ko");
    change("");
    assert.deepEqual(seen.slice(-2), ["ko", "zh-Hant"]);
    stop();
    change("#ja");
    assert.equal(seen.at(-1), "zh-Hant");
    assert.equal(refreshBookmark.mock.callCount(), 4);
  }
});

test("without refreshBookmark only the file library follows or updates the bookmark", t => {
  const { location, change, history } = languageTab(t, url);
  const seen = [];
  const draft = { page: "draft", setLocale: value => seen.push(value) };
  const files = { ...draft, page: "files" };
  const stopDraft = language.watchLanguage(draft);
  language.chooseLanguage(draft, "es");
  change("#ko");
  stopDraft?.();
  assert.deepEqual(seen, ["es"]);
  assert.equal(history.replaceState.mock.callCount(), 0);
  location.pathname = "/personal/files.html";
  const stopFiles = language.watchLanguage(files);
  change("#ja");
  language.chooseLanguage(files, "en");
  stopFiles();
  assert.deepEqual(seen, ["es", "ja", "en"]);
  assert.equal(location.hash, "#en");
  assert.equal(history.replaceState.mock.callCount(), 1);
});

for (const page of ["draft", "files"]) {
  test(page + " language selection only rewrites its own unqueried page and survives blocked history", t => {
    const address = origin + "/personal/" + page + ".html";
    const { location, history } = languageTab(t, address);
    const seen = [];
    const refreshBookmark = t.mock.fn();
    const choose = value => language.chooseLanguage({ page, setLocale: locale => seen.push(locale), refreshBookmark }, value);
    for (const value of ["", "en&extra", "constructor", "unknown"]) choose(value);
    assert.deepEqual(seen, []);
    const otherPage = page === "files" ? url : origin + "/personal/files.html";
    for (const href of [address + "?other=1", address + "/extra", otherPage]) {
      location.href = href;
      choose("es");
      assert.equal(location.href, href);
    }
    assert.deepEqual(seen, ["es", "es", "es"]);
    assert.equal(history.replaceState.mock.callCount(), 0);
    assert.equal(refreshBookmark.mock.callCount(), 0);
    location.href = address + "?#unknown"; // Empty query delimiter, location.search is empty.
    for (const locale of interfaceLocales) {
      choose(locale);
      assert.equal(location.href, address + "#" + locale);
      assert.equal(seen.at(-1), locale);
    }
    history.replaceState = () => { throw new Error("browser policy"); };
    choose("ko");
    assert.equal(seen.at(-1), "ko");
    assert.equal(location.href, address + "#" + interfaceLocales.at(-1));
    assert.equal(refreshBookmark.mock.callCount(), interfaceLocales.length + 1);
  });
}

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

test("relocating a personal build with shared dependencies keeps the page and worker byte-identical", async () => {
  const copy = join(dir, "relocated");
  for (const name of ["scripts", "src", "styles", "config", "public/cyanrex.svg", "public/lese", "vendor/lese/pin.json"]) {
    await cp(new URL("../" + name, import.meta.url), join(copy, name), { recursive: true });
  }
  await symlink(new URL("../node_modules", import.meta.url), join(copy, "node_modules"), "junction");
  const relocated = await import(pathToFileURL(join(copy, "scripts/build-local-draft-preview.mjs")).href);
  const out = join(copy, "out");
  await relocated.buildPersonalEntry(out);
  const digest = source => createHash("sha256").update(source).digest("hex");
  assert.equal(digest(await readFile(join(out, "draft.html"))), digest(html));
  assert.equal(digest(await readFile(join(out, "offline.js"))), digest(worker));
  // A new pin with an old npm install must never publish a mixed pair.
  const pinPath = join(copy, "vendor/lese/pin.json");
  const pin = await readFile(pinPath, "utf8");
  await writeFile(pinPath, JSON.stringify({ ...JSON.parse(pin), projectVersion: "0.0.0" }));
  await assert.rejects(relocated.buildPortableFiles(out), /Lese bridge version/);
  await assert.rejects(relocated.buildFilesEntry(out), /Lese bridge version/);
  for (const name of ["cyanrex-local-files.html", "files.html", "files-offline.js"]) {
    await assert.rejects(readFile(join(out, name)), { code: "ENOENT" });
  }
  await writeFile(pinPath, pin);
  await writeFile(join(copy, "public/lese/registered.wasm"), "fixture");
  await assert.rejects(relocated.buildPortableFiles(out), /Lese integrity/);
  await assert.rejects(relocated.buildFilesEntry(out), /Lese integrity/);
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
  assert.ok(!/\/auth\/me|ebpf_code_v1|__NEXT_DATA__/.test(html));
  assert.ok(!accountPreferences.test(html));
  assert.ok(!workspaceMessages.test(html));
  assert.ok(!html.includes(process.cwd()));
});

test("the standalone HTML retains its no-worker policy", async () => {
  const file = await builder.buildLocalDraftPreview(dir);
  const standalone = await readFile(file, "utf8");
  const csp = standalone.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /worker-src/);
  assert.doesNotMatch(standalone, /\/personal\/offline\.js/);
  assert.ok(!accountPreferences.test(standalone));
  assert.ok(!workspaceMessages.test(standalone));
});

async function assertBundledLese(document) {
  const pin = JSON.parse(await readFile(new URL("../vendor/lese/pin.json", import.meta.url), "utf8"));
  const wasm = await readFile(new URL("../public/lese/registered.wasm", import.meta.url));
  const license = await readFile(new URL("../public/lese/LICENSE.txt", import.meta.url), "utf8");
  const script = document.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  const csp = document.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  const hash = value => "sha256-" + createHash("sha256").update(value).digest("base64");
  assert.equal(hash(wasm), pin.wasmIntegrity);
  assert.ok(document.includes(license.trim()));
  assert.equal(script.split(wasm.toString("base64")).length, 2, "one pinned local module");
  assert.ok(!script.includes("/lese/registered.wasm"));
  assert.ok(csp.split("; ").includes("connect-src 'none'"));
  assert.ok(csp.split("; ").includes("script-src '" + hash(script) + "' 'wasm-unsafe-eval'"));
  assert.ok(!html.includes("wasm-unsafe-eval") && !html.includes(wasm.toString("base64")));
}

test("file library has one dedicated local store and cannot claim the editor or account", async () => {
  const files = origin + "/personal/files.html";
  const script = origin + "/personal/files-offline.js";
  const output = await builder.buildFilesEntry(dir);
  const source = await readFile(join(dir, "files-offline.js"), "utf8");
  const document = await readFile(output, "utf8");
  assert.equal(output, join(dir, "files.html"));
  await assertBundledLese(document);
  assert.match(document, /indexedDB\.open/);
  assert.match(document, /cyanrex\.personal-files/);
  assert.ok(!/\/auth\/me|__NEXT_DATA__|\/platform\/v1\//.test(document));
  assert.ok(!accountPreferences.test(document));
  assert.ok(!workspaceMessages.test(document));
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
  await assertBundledLese(standalone);
  const policy = standalone.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.match(policy, /connect-src 'none'/);
  assert.doesNotMatch(policy, /worker-src/);
  assert.ok(!/serviceWorker|indexedDB|\/personal\/files-offline\.js|__NEXT_DATA__|\/auth\/me/.test(standalone));
  assert.ok(!accountPreferences.test(standalone));
  assert.ok(!workspaceMessages.test(standalone));
  for (const tag of ["script", "style"]) {
    const blocks = [...standalone.matchAll(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "g"))];
    assert.equal(blocks.length, 1);
    const hash = createHash("sha256").update(blocks[0][1]).digest("base64");
    assert.ok(policy.includes(tag + "-src 'sha256-" + hash + "'"));
  }
});
