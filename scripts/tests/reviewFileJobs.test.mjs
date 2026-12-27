import assert from "node:assert/strict";
import test from "node:test";
import { fileJobs } from "../../engine/src/platform_http/review/ui/file-jobs.js";

function setup() {
  const session = {};
  const events = [];
  let active = session;
  const jobs = fileJobs({
    live: value => value === active,
    started: name => events.push(name),
    progress: (s,n) => events.push(["progress",s,n]),
    failed: (s,failure) => events.push(["failed",s,failure]),
    released: () => events.push("released"),
  });
  return { jobs, session, events, switchTo: next => { active = next; } };
}

test("dismissal keeps the old file job exclusive until its last callback returns", async () => {
  const { jobs, session, events, switchTo } = setup();
  let finish, old, signal;
  const pending = jobs.start(session, "pick", (s,task) => {
    old = task;
    signal = s;
    return new Promise(resolve => { finish = resolve; });
  });
  assert.equal(jobs.active, true);
  assert.equal(jobs.cancel(), true);
  assert.equal(jobs.cancel(), false);
  assert.equal(signal.aborted, true);
  const next = {};
  switchTo(next);
  old.progress(2);
  await jobs.start(next, "pick", () => assert.fail("started too early"));
  finish(() => events.push("late selection"));
  await pending;
  assert.equal(jobs.active, false);
  assert.deepEqual(events, ["pick","released"]);
  await jobs.start(next, "check", async (_,task) => {
    old.progress(3);
    task.progress(4);
    return () => events.push("ready");
  });
  assert.deepEqual(events.slice(2), ["check", ["progress",next,4], "ready", "released"]);
});

test("a completed file operation cannot report progress into the next one on the same conversation", async () => {
  const { jobs, session, events } = setup();
  let report;
  await jobs.start(session, "loading", async (_,task) => {
    report = task.progress;
    return () => {};
  });
  await jobs.start(session, "check", async (_,task) => {
    report(1);
    task.progress(2);
    return () => {};
  });
  report(3);
  assert.deepEqual(events, ["loading","released","check",["progress",session,2],"released"]);
});

test("commit cannot be stopped, but interrupted readback records an already saved file", async () => {
  const { jobs, session, events } = setup();
  await jobs.start(session, "download", async (signal,task) => {
    task.destination({ target: {}, keep: true });
    task.beginClose();
    assert.equal(jobs.cancel(), false);
    assert.equal(signal.aborted, false);
    task.beginReadback();
    assert.equal(jobs.cancel(), true);
    assert.equal(signal.aborted, true);
    task.progress(10);
    return () => events.push("unexpected completion");
  });
  assert.deepEqual(events, ["download", ["failed", session, {
    mode: "idle", code: "checkSavedFailed", keep: true,
  }], "released"]);
});

test("switching conversations during close neither cancels a commit nor repaints the old modal", async () => {
  const { jobs, session, events, switchTo } = setup();
  let signal;
  await jobs.start(session, "download", async (s,task) => {
    signal = s;
    task.beginClose();
    switchTo({});
    jobs.cancel();
    return () => events.push("stale");
  });
  assert.equal(signal.aborted, false);
  assert.deepEqual(events, ["download", "released"]);
});

for (const [action, message, mode, code] of [
  ["write", "private", "clear", "uncertain"],
  ["write", "unknownBlock", "clear", "unknownBlock"],
  ["loading", "private", "clear", "failed"],
  ["download", "denied", "clear", "denied"],
  ["download", "conflict", "clear", "uncertain"],
  ["download", "unconfirmed", "idle", "unconfirmed"],
  ["download", "private", "idle", "failed"],
  ["pick", "occupied", "picker", "occupied"],
  ["import", "private", "idle", "invalid"],
]) {
  test("file failures expose only a fixed notice · " + action + " · " + code, async () => {
    const { jobs, session, events } = setup();
    await jobs.start(session, action, async () => { throw Error(message); });
    assert.deepEqual(events, [action, ["failed", session, { mode, code, keep: false }], "released"]);
  });
}

test("only a local destination exposes a specific storage error, never the original error text", async () => {
  for (const direct of [true, false]) {
    const { jobs, session, events } = setup();
    await jobs.start(session, "download", async (_,task) => {
      task.destination({ target: direct && {} });
      throw new DOMException("private", "QuotaExceededError");
    });
    assert.deepEqual(events[1][2], { mode: "idle", code: direct ? "storageLimit" : "failed", keep: false });
  }
});
