import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { executeChromeProbe } from "./chrome-probe-child.mjs";

export const browserFiles = ["tests/taskPayloadEditor.browser.mjs", "tests/editorFilenameImport.browser.mjs",
  "tests/taskNavigation.browser.mjs", "tests/taskTextFiles.browser.mjs", "tests/taskPayloadImport.browser.mjs",
  "tests/taskPluginPlatform.browser.mjs", "tests/ebpfTeachingPayload.browser.mjs", "tests/textJob.browser.mjs",
  "tests/leseTaskHost.browser.mjs", "tests/leseBody.browser.mjs",
  "tests/leseAssembly.browser.mjs", "tests/leseAssemblyHandback.browser.mjs",
  "tests/leseDocument.browser.mjs", "tests/leseFiles.browser.mjs", "tests/leseNotes.browser.mjs",
  "tests/localDraftStore.browser.mjs", "tests/localDraftPreview.browser.mjs",
  "tests/personalEntry.browser.mjs", "tests/localFiles.browser.mjs", "tests/localCollection.browser.mjs", "tests/localHandoff.browser.mjs",
  "tests/markdownDocument.browser.mjs", "tests/courseReader.browser.mjs"];
const baseUrl = "http://127.0.0.1:3217";
const failureCodes = new Set(["build-missing", "chrome-unavailable",
  "chrome-lookup-timeout", "chrome-lookup-pipe-timeout", "chrome-lookup-failed",
  "chrome-version-timeout", "chrome-version-pipe-timeout", "chrome-version-failed", "chrome-version-invalid", "chrome-version-too-old",
  "playwright-install-failed", "playwright-unavailable",
  "port-unavailable", "server-readiness-failed", "server-exited", "test-failed", "test-timeout", "cleanup-failed",
  "child-failed", "child-timeout", "child-start-failed", "canceled", "platform-unsupported", "unexpected"]);
const failure = code => Error(code);
export const safeFailureCode = error => failureCodes.has(error?.message) ? error.message : "unexpected";
export function childEnvironment(environment) {
  const clean = { ...environment, NEXT_TELEMETRY_DISABLED: "1" };
  for (const key of ["DATABASE_URL", "CYANREX_TEST_DATABASE_URL", "CYANREX_TEST_DATABASE_PASSWORD", "CYANREX_DB_FALLBACK",
    "PGHOST", "PGPORT", "PGUSER", "PGDATABASE", "PGPASSWORD", "PGSERVICE", "PGSERVICEFILE", "PGPASSFILE"]) delete clean[key];
  return clean;
}

export function createOwnedStarter(owned, isCanceled, spawnChild = startOwned) {
  return (command, args, options, timeout) => {
    if (isCanceled()) throw failure("canceled");
    const child = spawnChild(command, args, options, timeout);
    owned.add(child);
    return child;
  };
}

// A fixed stage/reason identifies a failed probe without exposing the command,
// executable path, raw output or exception text. These remain single attempts.
export async function probeChrome(environment, ensureActive, executeChild = executeChromeProbe, signal) {
  const classify = (phase, error) => {
    if (error?.killed !== true || error?.signal !== "SIGTERM" || error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
      return failure(`chrome-${phase}-failed`);
    }
    return failure(`chrome-${phase}-${error.waitingForPipes === true ? "pipe-timeout" : "timeout"}`);
  };
  const active = () => { ensureActive(); if (signal?.aborted) throw failure("canceled"); };
  const failedProbe = (phase, error) => {
    if (error?.message === "cleanup-failed") throw failure("cleanup-failed");
    active();
    throw classify(phase, error);
  };
  active();
  let chrome = environment.CYANREX_CHROMIUM_PATH;
  if (chrome === undefined) {
    try { chrome = (await executeChild("which", ["google-chrome"], { timeout: 3_000, env: environment, signal })).stdout.trim(); }
    catch (error) { failedProbe("lookup", error); }
  }
  active();
  if (!path.isAbsolute(chrome)) throw failure("chrome-lookup-failed");
  let stdout;
  // Starting Chrome on a cold runner can take longer than locating the launcher.
  try { ({ stdout } = await executeChild(chrome, ["--version"], { timeout: 10_000, env: environment, signal })); }
  catch (error) { failedProbe("version", error); }
  active();
  const major = stdout.match(/(?:Chrome(?: for Testing)?|Chromium)\s+(\d+)\./)?.[1];
  if (!major) throw failure("chrome-version-invalid");
  if (Number(major) < 146) throw failure("chrome-version-too-old");
  return { chrome, major };
}

// Only groups created here are signaled: Next, the single test invocation and
// optional npm install. The group includes their children, not unrelated workers.
export function startOwned(command, args, options, timeout = 600_000) {
  const child = spawn(command, args, { ...options, detached: true, stdio: options.stdio ?? "inherit" });
  child.done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(failure("child-timeout")), timeout);
    child.once("error", () => { clearTimeout(timer); reject(failure("child-start-failed")); });
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      if (code === 0 && !signal) resolve();
      else reject(failure("child-failed"));
    });
  });
  // A server can fail while its readiness probe is awaiting IO; retain the
  // original rejection for the caller without an unhandled-rejection race.
  void child.done.catch(() => {});
  return child;
}

export async function stopOwned(child) {
  if (!Number.isSafeInteger(child?.pid) || child.pid < 2) return;
  const signal = value => {
    try { process.kill(-child.pid, value); return true; }
    catch (error) { if (error.code === "ESRCH") return false; throw failure("cleanup-failed"); }
  };
  if (!signal("SIGTERM")) return;
  for (let attempt = 0; attempt < 25; attempt++) {
    await delay(100);
    if (!signal(0)) return;
  }
  signal("SIGKILL");
  for (let attempt = 0; attempt < 25; attempt++) {
    await delay(100);
    if (!signal(0)) return;
  }
  throw failure("cleanup-failed");
}

async function freePort() {
  const listener = createServer();
  try {
    await new Promise((resolve, reject) => {
      listener.once("error", reject);
      listener.listen({ host: "127.0.0.1", port: 3217, exclusive: true }, resolve);
    });
  } catch { throw failure("port-unavailable"); }
  finally { if (listener.listening) await new Promise(resolve => listener.close(resolve)); }
}

async function ready(child) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) throw failure("server-exited");
    let healthy = false;
    try {
      const reply = await fetch(`${baseUrl}/tasks/new`, { method: "HEAD", redirect: "error", signal: AbortSignal.timeout(1_000) });
      healthy = reply.status === 200;
    } catch { /* Startup probes only; browser tests themselves are never retried. */ }
    if (healthy && child.exitCode === null && child.signalCode === null) return;
    await delay(100);
  }
  throw failure("server-readiness-failed");
}

async function prepare(root, owned, start, ensureActive, signal) {
  const environment = childEnvironment(process.env);
  try {
    await access(path.join(root, "frontend/.next/BUILD_ID"));
    await access(path.join(root, "frontend/node_modules/next/dist/bin/next"));
  } catch { throw failure("build-missing"); }
  ensureActive();
  await freePort();
  const { chrome, major } = await probeChrome(environment, ensureActive, executeChromeProbe, signal);
  let temporary, module = process.env.CYANREX_PLAYWRIGHT_MODULE;
  try {
    if (!module) {
      temporary = await mkdtemp(path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), "cyanrex-frontend-browser-"));
      const install = start("npm", ["install", "--prefix", temporary, "--ignore-scripts", "--no-audit", "--no-fund",
        "--cache", path.join(temporary, "cache"), "--fetch-retries=0", "--registry=https://registry.npmjs.org", "playwright@1.62.1"],
      { cwd: root, env: { ...environment, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" }, stdio: "ignore" }, 120_000);
      try { await install.done; }
      catch { throw failure("playwright-install-failed"); }
      finally { await stopOwned(install); owned.delete(install); }
      module = path.join(temporary, "node_modules/playwright/index.mjs");
    }
    ensureActive();
    try {
      if (!path.isAbsolute(module)) throw failure("playwright-unavailable");
      await access(module);
      const metadata = JSON.parse(await readFile(path.join(path.dirname(module), "package.json"), "utf8"));
      if (metadata.name !== "playwright" || metadata.version !== "1.62.1") throw failure("playwright-unavailable");
    } catch { throw failure("playwright-unavailable"); }
    console.log(`Frontend browser runtime: Node ${process.version}; Chrome ${major}; Playwright 1.62.1`);
    return { temporary, environment: { ...environment, CYANREX_PLAYWRIGHT_MODULE: module, CYANREX_CHROMIUM_PATH: chrome } };
  } catch (error) {
    if (temporary) await rm(temporary, { recursive: true, force: true }).catch(() => { throw failure("cleanup-failed"); });
    throw error;
  }
}

export async function runBrowserChecks({ root, node }, dependencies) {
  let runtime, server, tests;
  try {
    runtime = await dependencies.prepare();
    const options = { cwd: path.join(root, "frontend"), env: { ...runtime.environment, CYANREX_UI_BASE_URL: baseUrl } };
    server = dependencies.start("next", ["start", "--hostname", "127.0.0.1", "--port", "3217"], options);
    await dependencies.ready(server);
    tests = dependencies.start(node, ["--test", "--test-concurrency=1", ...browserFiles], options);
    await dependencies.complete(tests, server);
  } finally {
    // Separate finally blocks ensure a cleanup failure cannot strand the server.
    try { if (tests) await dependencies.stop(tests); }
    finally {
      try { if (server) await dependencies.stop(server); }
      finally { if (runtime?.temporary) await dependencies.remove(runtime.temporary); }
    }
  }
}

async function main() {
  if (process.platform === "win32") throw failure("platform-unsupported");
  const root = fileURLToPath(new URL("../", import.meta.url));
  const owned = new Set();
  const controller = new AbortController();
  let canceled = false;
  const terminate = () => {
    canceled = true;
    controller.abort();
    for (const child of owned) { try { process.kill(-child.pid, "SIGTERM"); } catch {} }
  };
  const ensureActive = () => { if (canceled) throw failure("canceled"); };
  const start = createOwnedStarter(owned, () => canceled);
  process.on("SIGINT", terminate);
  process.on("SIGTERM", terminate);
  try {
    await runBrowserChecks({ root, node: process.execPath }, {
      prepare: () => prepare(root, owned, start, ensureActive, controller.signal),
      start(command, args, options) {
        ensureActive();
        const child = command === "next"
          ? start(process.execPath, [path.join(root, "frontend/node_modules/next/dist/bin/next"), ...args], { ...options, stdio: "ignore" }, 780_000)
          : start(command, args, options);
        return child;
      },
      ready,
      complete: (tests, server) => Promise.race([
        tests.done.catch(error => { throw failure(safeFailureCode(error) === "child-timeout" ? "test-timeout" : "test-failed"); }),
        server.done.then(() => { throw failure("server-exited"); }, () => { throw failure("server-exited"); }),
      ]),
      async stop(child) { await stopOwned(child); owned.delete(child); },
      remove: temporary => rm(temporary, { recursive: true, force: true }).catch(() => { throw failure("cleanup-failed"); }),
    });
    ensureActive();
  } finally {
    try {
      const cleaned = await Promise.allSettled([...owned].map(stopOwned));
      if (cleaned.some(result => result.status === "rejected")) throw failure("cleanup-failed");
    } finally {
      process.off("SIGINT", terminate);
      process.off("SIGTERM", terminate);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(`Frontend task browser CI failed (${safeFailureCode(error)}); no fallback or retry was used.`); process.exitCode = 1; });
}
