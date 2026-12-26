import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import ts from "typescript";

// Serve only the local ES modules in a fresh browser profile. No Engine, account,
// worker, storage mock or IndexedDB shim. The browser still uses real disk transactions.
const origin = "http://127.0.0.1:33971";
const modules = new Map();
before(async () => {
  for (const name of ["taskDraft", "taskPayloadLanguage", "localDraft/recovery", "localDraft/indexedStore",
    "../personal/record", "../personal/indexedStore"]) {
    const source = await readFile(new URL("../src/features/tasks/" + name + ".ts", import.meta.url), "utf8");
    modules.set(new URL(name, origin).pathname, ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText);
  }
});

async function fixture(t) {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  const directory = await mkdtemp(join(tmpdir(), "cyanrex-personal-test-"));
  const errors = [];
  let context;
  t.after(async () => {
    try { await context?.close(); }
    finally { await rm(directory, { recursive: true, force: true }); }
    assert.deepEqual(errors, []);
  });
  async function tab() {
    const page = await context.newPage();
    page.on("pageerror", () => errors.push("page error"));
    await page.goto(origin);
    await page.evaluate(async () => {
      const { indexedStore } = await import("/localDraft/indexedStore");
      const api = await import("/localDraft/recovery");
      const { createTaskDraft, updateTaskTitle } = await import("/taskDraft");
      const fresh = title => updateTaskTitle(createTaskDraft(), title);
      const signal = new AbortController().signal, phrase = "fresh synthetic phrase";
      window.local = { api, db: indexedStore, fresh, signal, phrase };
    });
    return page;
  }
  async function restart() {
    await context?.close();
    context = await chromium.launchPersistentContext(directory, {
      headless: true, executablePath: process.env.CYANREX_CHROMIUM_PATH, serviceWorkers: "block",
    });
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && route.request().method() === "GET" && !url.search) {
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Local</title>" });
        if (modules.has(url.pathname)) return route.fulfill({ contentType: "text/javascript", body: modules.get(url.pathname) });
      }
      errors.push("unexpected request");
      return route.abort();
    });
    return tab();
  }
  return { restart, tab };
}

test("the browser reopens the last confirmed revision after an actual process restart", { timeout: 60000 }, async t => {
  const f = await fixture(t), first = await f.restart();
  const result = await first.evaluate(async () => {
    const { api, db, fresh, signal, phrase } = window.local;
    const initial = await api.saveLocalDraft(db, fresh("alpha"), phrase, signal);
    await api.saveLocalDraft(db, fresh("beta"), initial, signal);
    return [localStorage.length, sessionStorage.length];
  });
  assert.deepEqual(result, [0, 0]);
  const next = await f.restart();
  assert.deepEqual(await next.evaluate(async () => {
    const { api, db, signal, phrase } = window.local;
    const active = await api.openLocalDraft(db, phrase, signal);
    const state = [active.saved.revision, active.saved.draft.title, active.pending];
    await api.removeLocalDraft(db, active, signal);
    return [...state, (await db.read(signal)) === undefined];
  }), [2, "beta", null, true]);
});

test("two tabs cannot both advance the same saved revision", { timeout: 60000 }, async t => {
  const f = await fixture(t), a = await f.restart(), b = await f.tab();
  await a.evaluate(async () => {
    const { api, db, fresh, signal, phrase } = window.local;
    window.local.base = await api.saveLocalDraft(db, fresh("begin"), phrase, signal);
  });
  await b.evaluate(async () => {
    const { api, db, signal, phrase } = window.local;
    window.local.base = await api.openLocalDraft(db, phrase, signal);
  });
  const writes = await Promise.all([a, b].map((page, i) => page.evaluate(async title => {
    const { api, db, fresh, signal, base } = window.local;
    try { return (await api.saveLocalDraft(db, fresh(title), base, signal)).saved.draft.title; }
    catch (error) { return error.message; }
  }, "edit " + i)));
  assert.equal(writes.filter(s => s === "localDraft.conflict").length, 1);
  const winner = writes.find(s => s.startsWith("edit "));
  assert.ok(winner);
  assert.deepEqual(await a.evaluate(async () => {
    const { api, db, signal, phrase } = window.local;
    const head = await api.openLocalDraft(db, phrase, signal);
    return [head.saved.revision, head.saved.draft.title, head.pending];
  }), [2, winner, null]);
});

test("an interrupted browser save requires a separate decision after restart", { timeout: 60000 }, async t => {
  const f = await fixture(t), first = await f.restart();
  assert.equal(await first.evaluate(async () => {
    const { api, db, fresh, signal, phrase } = window.local;
    const before = await api.saveLocalDraft(db, fresh("confirmed"), phrase, signal);
    const stop = new AbortController();
    const interrupted = { ...db, replace: async (...args) => { await db.replace(...args); stop.abort(); } };
    try { await api.saveLocalDraft(interrupted, fresh("candidate"), before, stop.signal); }
    catch (error) { return error.message; }
  }), "localDraft.unknown");
  const next = await f.restart();
  assert.deepEqual(await next.evaluate(async () => {
    const { api, db, signal, phrase } = window.local;
    const head = await api.openLocalDraft(db, phrase, signal);
    const result = await api.resolvePendingDraft(db, head, "keep-saved", signal);
    return [head.saved.draft.title, head.pending.draft.title, result.saved.revision, result.pending];
  }), ["confirmed", "candidate", 1, null]);
});

test("a denied browser store and cancellation fail explicitly, without a fallback", { timeout: 30000 }, async t => {
  const f = await fixture(t), page = await f.restart();
  assert.deepEqual(await page.evaluate(async () => {
    const { db, signal } = window.local;
    const results = [];
    await db.read(AbortSignal.abort()).catch(error => results.push(error.name));
    Object.defineProperty(window, "indexedDB", { get() { throw new DOMException("private data", "SecurityError"); } });
    await db.read(signal).catch(error => results.push(error.message));
    return [...results, localStorage.length, sessionStorage.length];
  }), ["AbortError", "localDraft.unavailable", 0, 0]);
});
