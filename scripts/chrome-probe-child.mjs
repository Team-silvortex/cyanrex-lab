import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const outputLimit = 64 * 1024;
const pipeDrainLimitMs = 3_000;
const failure = (message, properties = {}) => Object.assign(Error(message), properties);

function signalGroup(pid, signal) {
  try { process.kill(-pid, signal); return true; }
  catch (error) {
    if (error.code === "ESRCH") return false;
    throw failure("cleanup-failed");
  }
}

async function waitForGroup(pid, milliseconds) {
  const deadline = performance.now() + milliseconds;
  do {
    if (!signalGroup(pid, 0)) return true;
    await delay(25);
  } while (performance.now() < deadline);
  return !signalGroup(pid, 0);
}

async function stopGroup(child) {
  if (!Number.isSafeInteger(child?.pid) || child.pid < 2) return;
  if (!signalGroup(child.pid, "SIGTERM")) return;
  if (await waitForGroup(child.pid, 250)) return;
  if (!signalGroup(child.pid, "SIGKILL")) return;
  if (!await waitForGroup(child.pid, 1_000)) throw failure("cleanup-failed");
}

// One bounded probe owns its complete process group, including launcher helpers.
// Accept a reply only after a successful exit AND natural completion of both
// pipes. In particular, a deadline must not turn a parent that already exited
// into success merely by destroying pipes still held by its descendants.
export async function executeChromeProbe(command, args, { timeout = 3_000, env, signal } = {}) {
  if (signal?.aborted) throw failure("canceled");
  if (!Number.isSafeInteger(timeout) || timeout < 1) throw failure("child-start-failed");
  let child;
  try { child = spawn(command, args, { env, detached: true, stdio: ["ignore", "pipe", "pipe"] }); }
  catch { throw failure("child-start-failed"); }

  let resolveCompletion, rejectCompletion, settled = false;
  let stdoutEnded = false, stderrEnded = false, stdoutLength = 0, stderrLength = 0;
  const chunks = [];
  const completion = new Promise((resolve, reject) => { resolveCompletion = resolve; rejectCompletion = reject; });
  const fail = error => {
    if (settled) return;
    settled = true;
    rejectCompletion(error);
  };
  const overflow = () => fail(failure("child-output-limit", { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }));
  child.stdout.on("data", chunk => {
    if (settled) return;
    stdoutLength += chunk.length;
    if (stdoutLength > outputLimit) overflow();
    else chunks.push(chunk);
  });
  child.stderr.on("data", chunk => {
    if (settled) return;
    stderrLength += chunk.length;
    if (stderrLength > outputLimit) overflow();
  });
  child.stdout.once("end", () => { stdoutEnded = true; });
  child.stderr.once("end", () => { stderrEnded = true; });
  child.stdout.once("error", () => fail(failure("child-failed")));
  child.stderr.once("error", () => fail(failure("child-failed")));
  child.once("error", () => fail(failure("child-start-failed")));
  child.once("close", (code, exitSignal) => {
    if (settled) return;
    if (code !== 0 || exitSignal !== null || !stdoutEnded || !stderrEnded) fail(failure("child-failed"));
    else { settled = true; resolveCompletion(); }
  });
  const abort = () => fail(failure("canceled"));
  signal?.addEventListener("abort", abort, { once: true });
  const timedOut = () => fail(failure("child-timeout", {
    killed: true, signal: "SIGTERM",
    waitingForPipes: (child.exitCode !== null || child.signalCode !== null) && (!stdoutEnded || !stderrEnded),
  }));
  const timer = setTimeout(timedOut, timeout);
  // A launcher helper may inherit a pipe. Bound the wait after exit without
  // restarting or extending the overall deadline. Only close can signal success.
  let drainTimer;
  child.once("exit", () => {
    if (!settled && timeout > pipeDrainLimitMs && (!stdoutEnded || !stderrEnded)) {
      drainTimer = setTimeout(timedOut, pipeDrainLimitMs);
    }
  });
  if (signal?.aborted) abort();

  let error;
  try { await completion; }
  catch (observed) { error = observed; }
  finally {
    clearTimeout(timer);
    clearTimeout(drainTimer);
    try { await stopGroup(child); }
    finally {
      signal?.removeEventListener("abort", abort);
      child.stdout.destroy();
      child.stderr.destroy();
    }
  }
  if (signal?.aborted) throw failure("canceled");
  if (error) throw error;
  return { stdout: Buffer.concat(chunks, stdoutLength).toString("utf8") };
}
