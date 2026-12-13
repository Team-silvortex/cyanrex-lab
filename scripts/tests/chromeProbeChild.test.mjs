import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { executeChromeProbe } from "../chrome-probe-child.mjs";

const options = { timeout: 1_200, env: process.env };
const running = pid => { try { process.kill(pid, 0); return true; } catch (error) { if (error.code === "ESRCH") return false; throw error; } };
const groupRunning = pid => running(-pid);

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "cyanrex-probe-child-test-"));
  const file = path.join(root, "owned-pids.json");
  const pids = async () => JSON.parse(await readFile(file, "utf8"));
  t.after(async () => {
    // Broken implementations still cannot strand this test's synthetic processes.
    let own;
    try { own = await pids(); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (own?.parent > 1) {
      try { process.kill(-own.parent, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") throw error; }
    }
    await rm(root, { recursive: true, force: true });
  });
  return { file, pids };
}

function script(file, body) {
  return ["-e", `const fs=require("node:fs"),cp=require("node:child_process");const file=${JSON.stringify(file)};${body}`];
}

async function waitForPids(f) {
  const until = performance.now() + 3_000;
  while (performance.now() < until) {
    try { return await f.pids(); }
    catch (error) { if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error; }
    await delay(10);
  }
  assert.fail("synthetic probe did not publish its ownership fixture");
}

const ownParent = "fs.writeFileSync(file,JSON.stringify({parent:process.pid}));";
const ownGrandchild = (stdio = "inherit") => `const child=cp.spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:${JSON.stringify(stdio)}});child.unref();fs.writeFileSync(file,JSON.stringify({parent:process.pid,grandchild:child.pid}));`;
const safeError = error => {
  assert.doesNotMatch(error.message, /private-marker|synthetic-missing|Google Chrome/);
  assert.equal(Object.hasOwn(error, "stdout"), false);
  assert.equal(Object.hasOwn(error, "stderr"), false);
  return true;
};

test("version probe ignores stdin, collects a complete bounded reply and exits normally", { timeout: 8_000 }, async t => {
  const f = await fixture(t);
  const result = await executeChromeProbe(process.execPath, script(f.file, `${ownParent}
    process.stdin.on("end",()=>process.stdout.write("Google Chrome 155.0.0.0\\n"));process.stdin.resume();`), options);
  assert.deepEqual(result, { stdout: "Google Chrome 155.0.0.0\n" });
  assert.equal(groupRunning((await f.pids()).parent), false);
});

test("nonzero probe exit remains failure and never exposes captured output", { timeout: 8_000 }, async t => {
  const f = await fixture(t);
  await assert.rejects(executeChromeProbe(process.execPath, script(f.file, `${ownParent}
    process.stdout.write("private-marker");process.stderr.write("private-marker");process.exit(23);`), options), safeError);
  assert.equal(groupRunning((await f.pids()).parent), false);
});

test("spawn failure is a fixed safe error instead of the executable path", { timeout: 8_000 }, async () => {
  await assert.rejects(executeChromeProbe("/synthetic-missing/private-marker", [], options), error => {
    assert.equal(error.message, "child-start-failed");
    return safeError(error);
  });
});

test("a live probe deadline fails once and reaps its own direct child and descendant", { timeout: 8_000 }, async t => {
  const f = await fixture(t);
  await assert.rejects(executeChromeProbe(process.execPath, script(f.file,
    `${ownGrandchild()}setInterval(()=>{},1000);`), options), error => {
    assert.equal(error.killed, true);
    assert.equal(error.signal, "SIGTERM");
    assert.equal(error.waitingForPipes, false);
    return safeError(error);
  });
  const pids = await f.pids();
  assert.equal(groupRunning(pids.parent), false);
  assert.equal(running(pids.grandchild), false);
});

for (const timeout of [options.timeout, 10_000]) {
  test(`a successful parent with inherited pipes still fails at the earlier deadline (${timeout} ms probe)`, { timeout: 8_000 }, async t => {
    const f = await fixture(t);
    await assert.rejects(executeChromeProbe(process.execPath, script(f.file,
      `${ownGrandchild()}process.stdout.write("Google Chrome 155.0.0.0\\n");process.exit(0);`), { ...options, timeout }), error => {
      assert.equal(error.killed, true);
      assert.equal(error.signal, "SIGTERM");
      assert.equal(error.waitingForPipes, true);
      return safeError(error);
    });
    const pids = await f.pids();
    assert.equal(groupRunning(pids.parent), false);
    assert.equal(running(pids.grandchild), false);
  });
}

test("normal output completion still cleans a silent surviving descendant", { timeout: 8_000 }, async t => {
  const f = await fixture(t);
  const result = await executeChromeProbe(process.execPath, script(f.file,
    `${ownGrandchild("ignore")}process.stdout.write("Google Chrome 155.0.0.0\\n");process.exit(0);`), options);
  assert.deepEqual(result, { stdout: "Google Chrome 155.0.0.0\n" });
  const pids = await f.pids();
  assert.equal(groupRunning(pids.parent), false);
  assert.equal(running(pids.grandchild), false);
});

test("cancellation during a live probe stops only its owned process group", { timeout: 8_000 }, async t => {
  const f = await fixture(t), controller = new AbortController();
  const pending = executeChromeProbe(process.execPath, script(f.file,
    `${ownGrandchild()}setInterval(()=>{},1000);`), { ...options, timeout: 3_000, signal: controller.signal });
  const rejected = assert.rejects(pending, error => { assert.equal(error.message, "canceled"); return safeError(error); });
  const pids = await waitForPids(f);
  controller.abort(Error("private-marker"));
  await rejected;
  assert.equal(groupRunning(pids.parent), false);
  assert.equal(running(pids.grandchild), false);
});

test("already canceled probe cannot start even the executable lookup", { timeout: 8_000 }, async t => {
  const f = await fixture(t), controller = new AbortController();
  controller.abort(Error("private-marker"));
  await assert.rejects(executeChromeProbe("/synthetic-missing/private-marker", [],
    { ...options, signal: controller.signal }), error => { assert.equal(error.message, "canceled"); return safeError(error); });
  await assert.rejects(access(f.file), { code: "ENOENT" });
});

test("a probe ignoring TERM is still killed within its bounded cleanup window", { timeout: 8_000 }, async t => {
  const f = await fixture(t);
  await assert.rejects(executeChromeProbe(process.execPath, script(f.file,
    `process.on("SIGTERM",()=>{});${ownParent}setInterval(()=>{},1000);`), options), error => {
    assert.equal(error.killed, true);
    assert.equal(error.signal, "SIGTERM");
    return safeError(error);
  });
  assert.equal(groupRunning((await f.pids()).parent), false);
});

for (const stream of ["stdout", "stderr"]) {
  test(`${stream} overflow remains hard failure and discards private output`, { timeout: 8_000 }, async t => {
    const f = await fixture(t);
    await assert.rejects(executeChromeProbe(process.execPath, script(f.file, `${ownParent}
      process.${stream}.write("private-marker".repeat(8_192));setInterval(()=>{},1000);`), options), error => {
      assert.equal(error.code, "ERR_CHILD_PROCESS_STDIO_MAXBUFFER");
      return safeError(error);
    });
    assert.equal(groupRunning((await f.pids()).parent), false);
  });
}

test("probe cleanup never signals an unrelated process group", { timeout: 8_000 }, async t => {
  const f = await fixture(t);
  const unrelated = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { detached: true, stdio: "ignore" });
  t.after(async () => {
    if (unrelated.exitCode === null && unrelated.signalCode === null) {
      const exited = once(unrelated, "exit");
      process.kill(-unrelated.pid, "SIGKILL");
      await exited;
    }
  });
  await executeChromeProbe(process.execPath, script(f.file,
    `${ownParent}process.stdout.write("Google Chrome 155.0.0.0\\n");`), options);
  assert.equal(running(unrelated.pid), true);
  assert.equal(groupRunning((await f.pids()).parent), false);
});
