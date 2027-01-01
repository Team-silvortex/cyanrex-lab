import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";

const runner = new URL("../frontend-task-browser-ci.mjs", import.meta.url);

test("frontend CI selects the built task payload and document suites once", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const frontend = workflow.split("\n  frontend:\n")[1]?.split("\n  sdk:\n")[0] ?? "";
  assert.equal((frontend.match(/bash scripts\/test-frontend-task-browser-ci\.sh/g) ?? []).length, 1);
  assert.ok(frontend.indexOf("npm run build") < frontend.indexOf("test-frontend-task-browser-ci.sh"));
  assert.match(frontend, /timeout-minutes: 15/);
  const { browserFiles } = await import(runner);
  const packageJson = JSON.parse(await readFile(new URL("../../frontend/package.json", import.meta.url)));
  const selected = ["test:task-payload-browser", "test:documents-browser"].flatMap(name => {
    assert.ok(packageJson.scripts[name]?.startsWith("node --test "), name);
    return packageJson.scripts[name].split(" ").slice(2);
  });
  assert.deepEqual(browserFiles, selected);
  assert.equal(new Set(browserFiles).size, browserFiles.length);
  for (const name of ["markdownDocument", "courseReader"]) {
    assert.ok(browserFiles.includes(`tests/${name}.browser.mjs`), name);
  }
  for (const name of ["markdownDocument", "courseDocument"]) {
    assert.ok(packageJson.scripts["test:documents"].split(" ").includes(`tests/${name}.test.mjs`), name);
  }
  assert.match(frontend, /npm run test:documents\b/);
  assert.match(await readFile(new URL("../quality-gate.sh", import.meta.url), "utf8"), /run test:documents\b/);
  assert.equal(browserFiles.filter(file => file === "tests/leseTaskHost.browser.mjs").length, 1);
  assert.equal(browserFiles.filter(file => file === "tests/leseBody.browser.mjs").length, 1);
  assert.ok(packageJson.scripts["test:lese-task-browser"].split(" ").includes("tests/leseBody.browser.mjs"));
  assert.ok(packageJson.scripts["test:editor-languages"].split(" ").includes("tests/bodyRevision.test.mjs"));
  for (const file of ["tests/leseAssembly.browser.mjs", "tests/leseAssemblyHandback.browser.mjs",
    "tests/leseDocument.browser.mjs", "tests/leseFiles.browser.mjs", "tests/leseNotes.browser.mjs"]) {
    assert.equal(browserFiles.filter(path => path === file).length, 1, file);
    assert.ok(packageJson.scripts["test:lese-task-browser"].split(" ").includes(file), file);
  }
  for (const file of ["tests/documentAssembly.test.mjs", "tests/reviewedDraft.test.mjs",
    "tests/fileOrganization.test.mjs", "tests/documentReview.test.mjs", "tests/localLeseCopy.test.mjs", "tests/localLeseAgent.test.mjs",
    "tests/reviewNotes.test.mjs", "tests/reviewNotesCopy.test.mjs"]) {
    assert.ok(packageJson.scripts["test:editor-languages"].split(" ").includes(file), file);
  }
  for (const testFile of ["tests/localDraftPreview.browser.mjs", "tests/localDraftStore.browser.mjs", "tests/personalEntry.browser.mjs",
    "tests/localFiles.browser.mjs", "tests/localCollection.browser.mjs", "tests/localHandoff.browser.mjs"]) {
    assert.equal(browserFiles.filter(file => file === testFile).length, 1, testFile);
  }
  assert.ok(packageJson.scripts["test:editor-languages"].split(" ").includes("tests/localDraft.test.mjs"));
  for (const testFile of ["tests/personalEntry.test.mjs", "tests/fileSnapshots.test.mjs", "tests/filePreviews.test.mjs",
    "tests/localCollection.test.mjs"]) {
    assert.ok(packageJson.scripts["test:editor-languages"].split(" ").includes(testFile));
  }
});

function fixture(failure) {
  const calls = [], environment = { HOME: "/existing-home", RUNNER_TEMP: "/private-worker" };
  const process = name => ({ name });
  const dependencies = {
    async prepare() { calls.push("prepare"); if (failure === "prepare") throw Error("prepare-failed"); return { environment, temporary: "/exclusive-tools" }; },
    start(command, args, options) { const child = process(command === "next" ? "server" : "tests"); calls.push({ child, command, args, options }); return child; },
    async ready(child) { calls.push(["ready", child.name]); if (failure === "ready") throw Error("ready-failed"); },
    async complete(child) { calls.push(["complete", child.name]); if (failure === "test") throw Error("test-failed"); },
    async stop(child) { calls.push(["stop", child.name]); },
    async remove(directory) { calls.push(["remove", directory]); },
  };
  return { calls, environment, dependencies };
}

test("a successful suite owns two child groups, uses loopback and cleans its own temporary directory", async () => {
  const { runBrowserChecks, browserFiles } = await import(runner);
  const f = fixture();
  await runBrowserChecks({ root: "/repo", node: "/node" }, f.dependencies);
  const starts = f.calls.filter(call => call.command);
  assert.equal(starts.length, 2);
  assert.deepEqual(starts[0].args, ["start", "--hostname", "127.0.0.1", "--port", "3217"]);
  assert.deepEqual(starts[1].args, ["--test", "--test-concurrency=1", ...browserFiles]);
  for (const call of starts) {
    assert.equal(call.options.cwd, "/repo/frontend");
    assert.equal(call.options.env.HOME, "/existing-home");
    assert.equal(call.options.env.CYANREX_UI_BASE_URL, "http://127.0.0.1:3217");
  }
  assert.deepEqual(f.calls.filter(Array.isArray), [["ready", "server"], ["complete", "tests"],
    ["stop", "tests"], ["stop", "server"], ["remove", "/exclusive-tools"]]);
});

for (const phase of ["prepare", "ready", "test"]) {
  test(`${phase} failure stays failed, never retries or starts an unready suite, and cleans owned resources`, async () => {
    const { runBrowserChecks } = await import(runner);
    const f = fixture(phase);
    await assert.rejects(runBrowserChecks({ root: "/repo", node: "/node" }, f.dependencies), new RegExp(`${phase}-failed`));
    assert.equal(f.calls.filter(call => call === "prepare").length, 1);
    assert.equal(f.calls.filter(call => call.command === "/node").length, phase === "test" ? 1 : 0);
    assert.equal(f.calls.filter(call => Array.isArray(call) && call[0] === "complete").length, phase === "test" ? 1 : 0);
    assert.deepEqual(f.calls.filter(call => Array.isArray(call) && call[0] === "stop").map(call => call[1]),
      phase === "prepare" ? [] : phase === "ready" ? ["server"] : ["tests", "server"]);
  });
}

test("bootstrap pins official tooling and never changes trust, HOME or test failure behavior", async () => {
  const source = await readFile(runner, "utf8");
  assert.match(source, /playwright@1\.62\.1/);
  assert.match(source, /https:\/\/registry\.npmjs\.org/);
  assert.match(source, /--ignore-scripts/);
  assert.match(source, /--fetch-retries=0/);
  assert.match(source, /detached: true/);
  assert.match(source, /process\.kill\(-child\.pid/);
  assert.match(source, /SIGTERM/);
  assert.match(source, /SIGKILL/);
  assert.match(source, /process\.on\("SIGINT"/);
  assert.match(source, /process\.on\("SIGTERM"/);
  assert.doesNotMatch(source, /(?:sudo|apt-get|certutil|update-ca-certificates|killall|pkill|ignoreHTTPSErrors|ignore-certificate|NODE_TLS_REJECT_UNAUTHORIZED|HOME\s*=)/);
});

test("a child exit is preserved as failure and no running process is replaced", { timeout: 5_000 }, async t => {
  const { startOwned, stopOwned } = await import(runner);
  const child = startOwned(process.execPath, ["-e", "process.exit(47)"], { stdio: "ignore" });
  t.after(() => stopOwned(child));
  await assert.rejects(child.done, /child-failed/);
  assert.equal(child.exitCode, 47);
  await stopOwned(child);
});

test("a timed out child is terminated using only its owned process group", { timeout: 5_000 }, async t => {
  const { startOwned, stopOwned } = await import(runner);
  const child = startOwned(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }, 150);
  t.after(() => stopOwned(child));
  const exited = once(child, "exit");
  await assert.rejects(child.done, /child-timeout/);
  await stopOwned(child);
  await exited;
  assert.equal(child.signalCode, "SIGTERM");
  assert.throws(() => process.kill(-child.pid, 0), { code: "ESRCH" });
});

test("failure stopping tests still stops the server and removes only owned tooling", async () => {
  const { runBrowserChecks } = await import(runner);
  const f = fixture();
  const stop = f.dependencies.stop;
  f.dependencies.stop = async child => { await stop(child); if (child.name === "tests") throw Error("test-stop-failed"); };
  await assert.rejects(runBrowserChecks({ root: "/repo", node: "/node" }, f.dependencies), /test-stop-failed/);
  assert.deepEqual(f.calls.slice(-3), [["stop", "tests"], ["stop", "server"], ["remove", "/exclusive-tools"]]);
});

test("cancellation during preparation forbids the later npm child, rather than installing after the signal", async () => {
  const { createOwnedStarter } = await import(runner);
  const owned = new Set(), children = [];
  let canceled = false;
  const started = Promise.withResolvers();
  const start = createOwnedStarter(owned, () => canceled, (...args) => { children.push(args); return { pid: 100 }; });
  const preparing = (async () => { await started.promise; start("npm", ["install"], {}); })();
  canceled = true;
  started.resolve();
  await assert.rejects(preparing, /canceled/);
  assert.deepEqual(children, []);
  assert.equal(owned.size, 0);
  // The same guarded entry point covers Next and the test process too.
  for (const command of ["next", process.execPath]) assert.throws(() => start(command, [], {}), /canceled/);
});

test("child environments exclude database authority and keep the existing account and trust unchanged", async () => {
  const { childEnvironment } = await import(runner);
  const original = { HOME: "/existing-account", DATABASE_URL: "private-db", CYANREX_TEST_DATABASE_URL: "private-test-db",
    CYANREX_TEST_DATABASE_PASSWORD: "private-password", CYANREX_DB_FALLBACK: "private-fallback",
    PGHOST: "private-host", PGPORT: "private-port", PGUSER: "private-user", PGDATABASE: "private-name", PGPASSWORD: "private-value",
    PGSERVICE: "private-service", PGSERVICEFILE: "private-service-file", PGPASSFILE: "private-pass-file", PATH: "/existing-tools" };
  const result = childEnvironment(original);
  assert.deepEqual(result, { HOME: "/existing-account", PATH: "/existing-tools", NEXT_TELEMETRY_DISABLED: "1" });
  assert.equal(original.PGPASSWORD, "private-value");
});

test("diagnostics expose only finite safe failure codes, never exception contents", async () => {
  const { safeFailureCode } = await import(runner);
  for (const code of ["build-missing", "chrome-unavailable", "playwright-install-failed", "port-unavailable",
    "server-readiness-failed", "test-failed", "cleanup-failed", "canceled"]) assert.equal(safeFailureCode(Error(code)), code);
  for (const input of [undefined, null, Error("private URL/header/body/password"), { message: "test-failed/private-suffix" },
    { code: "test-failed", message: "private exception" }]) assert.equal(safeFailureCode(input), "unexpected");
});

test("Chrome lookup and version failures have exact safe stage codes and separate deadlines", async () => {
  const { probeChrome, safeFailureCode } = await import(runner);
  const failure = (killed, signal) => Object.assign(Error("private command/header/response"), { killed, signal });
  for (const phase of ["lookup", "version"]) {
    for (const [error, reason] of [[failure(true, "SIGTERM"), "timeout"], [failure(false, null), "failed"],
      [Object.assign(failure(true, "SIGTERM"), { waitingForPipes: true }), "pipe-timeout"],
      [Object.assign(failure(true, "SIGTERM"), { waitingForPipes: "private-marker" }), "timeout"],
      [Object.assign(failure(true, "SIGTERM"), { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }), "failed"],
      [failure(true, "private-signal"), "failed"]]) {
      const calls = [];
      const execute = async (command, args, options) => { calls.push({ command, args, options }); throw error; };
      const environment = phase === "lookup" ? {} : { CYANREX_CHROMIUM_PATH: "/explicit/chrome" };
      await assert.rejects(probeChrome(environment, () => {}, execute), observed => {
        assert.equal(safeFailureCode(observed), `chrome-${phase}-${reason}`);
        assert.doesNotMatch(observed.message, /private/);
        return true;
      });
      assert.equal(calls.length, 1, "a failed probe is never retried or replaced");
      assert.equal(calls[0].options.timeout, phase === "lookup" ? 3_000 : 10_000);
      assert.deepEqual(calls[0].args, phase === "lookup" ? ["google-chrome"] : ["--version"]);
    }
  }
});

test("Chrome probe distinguishes malformed versions and the unchanged minimum version", async () => {
  const { probeChrome, safeFailureCode } = await import(runner);
  for (const [stdout, code] of [["private unrelated output", "chrome-version-invalid"],
    ["Google Chrome 145.0.0.0", "chrome-version-too-old"]]) {
    await assert.rejects(probeChrome({ CYANREX_CHROMIUM_PATH: "/explicit/chrome" }, () => {}, async () => ({ stdout })),
      error => safeFailureCode(error) === code);
  }
  const calls = [];
  const found = await probeChrome({}, () => {}, async (command, args, options) => {
    calls.push({ command, args, options });
    return { stdout: command === "which" ? "/installed/chrome\n" : "Google Chrome 146.0.0.0\n" };
  });
  assert.deepEqual(found, { chrome: "/installed/chrome", major: "146" });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => call.options.timeout), [3_000, 10_000]);
});

test("a cold Chrome can complete its single version check after three seconds", { timeout: 15_000 }, async () => {
  const { probeChrome } = await import(runner);
  const { executeChromeProbe } = await import("../chrome-probe-child.mjs");
  const calls = [];
  const found = await probeChrome({ CYANREX_CHROMIUM_PATH: process.execPath }, () => {}, (command, args, options) => {
    calls.push([command, args]);
    return executeChromeProbe(command, ["-e", 'setTimeout(() => console.log("Google Chrome 158.0.0.0"), 3200)'], options);
  });
  assert.deepEqual(calls, [[process.execPath, ["--version"]]]);
  assert.deepEqual(found, { chrome: process.execPath, major: "158" });
});

test("Chrome cancellation between discovery and version does not execute a later probe", async () => {
  const { probeChrome } = await import(runner);
  let canceled = false, calls = 0;
  const ensureActive = () => { if (canceled) throw Error("canceled"); };
  await assert.rejects(probeChrome({}, ensureActive, async () => {
    calls++;
    canceled = true;
    return { stdout: "/installed/chrome\n" };
  }), /canceled/);
  assert.equal(calls, 1);
});

test("Chrome lookup and version forward the same cancellation signal with their own deadlines", async () => {
  const { probeChrome } = await import(runner);
  const controller = new AbortController(), calls = [];
  const environment = { HOME: "/existing-home" };
  const result = await probeChrome(environment, () => {}, async (command, args, options) => {
    calls.push({ command, args, options });
    return { stdout: command === "which" ? "/installed/chrome\n" : "Google Chrome 155.0.0.0\n" };
  }, controller.signal);
  assert.deepEqual(result, { chrome: "/installed/chrome", major: "155" });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => call.options.timeout), [3_000, 10_000]);
  for (const call of calls) {
    assert.equal(call.options.signal, controller.signal);
    assert.equal(call.options.env, environment);
  }
});

test("Chrome probe cancellation during a rejected child keeps the canceled outcome private", async () => {
  const { probeChrome } = await import(runner);
  const controller = new AbortController();
  let calls = 0;
  const ensureActive = () => { if (controller.signal.aborted) throw Error("canceled"); };
  await assert.rejects(probeChrome({}, ensureActive, async () => {
    calls++;
    controller.abort(Error("private signal reason"));
    throw Error("private executable/output");
  }, controller.signal), error => {
    assert.equal(error.message, "canceled");
    return true;
  });
  assert.equal(calls, 1, "canceling lookup cannot start version discovery");
});

test("a probe cleanup failure stays visible even when cancellation arrives during cleanup", async () => {
  const { probeChrome } = await import(runner);
  for (const environment of [{}, { CYANREX_CHROMIUM_PATH: "/installed/chrome" }]) {
    const controller = new AbortController();
    const ensureActive = () => { if (controller.signal.aborted) throw Error("canceled"); };
    await assert.rejects(probeChrome(environment, ensureActive, async () => {
      controller.abort();
      throw Error("cleanup-failed");
    }, controller.signal), error => { assert.equal(error.message, "cleanup-failed"); return true; });
  }
});
