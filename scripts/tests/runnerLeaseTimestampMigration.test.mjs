import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = file => readFile(new URL(`../../engine/src/${file}`, import.meta.url), "utf8");
const production = source => source.split("#[cfg(test)]\n#[path =")[0];
const between = (source, start, end) => {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, `${start} through ${end}`);
  return source.slice(first, last);
};

test("local lease display fields are owned Serialize-only values, not execution deadlines", async () => {
  const model = await read("models/runner.rs");
  const manager = production(await read("services/runner_manager.rs"));
  assert.doesNotMatch(model, /\bchrono::|\bDateTime\s*<|\bDeserialize\b/);
  assert.match(model, /#\[derive\(Debug, Clone, Serialize\)\]\s*pub struct RunnerLeaseView/);
  const view = between(model, "pub struct RunnerLeaseView", "pub struct RunnerOverview");
  assert.equal([...view.matchAll(/pub \w+: /g)].length, 5);
  assert.match(view, /pub started_at: UtcTimestamp,\s*pub deadline: UtcTimestamp,/);
  assert.match(manager, /struct ActiveLease\s*\{[^}]*started_at: UtcTimestamp,\s*deadline: UtcTimestamp,/);
  assert.match(manager, /pub struct RunnerLease\s*\{[^}]*deadline: Instant,/);
  assert.doesNotMatch(manager, /\bchrono::|\bDateTime\s*<|\bUtc::/);
});

test("admission retains one native wall sample and a separate full-resolution Instant budget", async () => {
  const manager = production(await read("services/runner_manager.rs"));
  const acquire = between(manager, "pub fn try_acquire(", "pub fn status_for(");
  const ordered = [
    "let mut active = self.active();",
    "return Err(RunnerAcquireError::GlobalCapacity);",
    "return Err(RunnerAcquireError::UserCapacity);",
    "Uuid::new_v4().simple()",
    "let started_at = UtcTimestamp::now();",
    "TimestampSpan::from_std(self.inner.config.execution_timeout)",
    '.expect("runner timeout is within chrono range")',
    "active.insert(",
    "drop(active);",
    "deadline: Instant::now() + self.inner.config.execution_timeout,",
  ];
  let previous = -1;
  for (const part of ordered) {
    const index = acquire.indexOf(part);
    assert.ok(index > previous, part);
    previous = index;
  }
  assert.equal([...manager.matchAll(/UtcTimestamp::now\(\)/g)].length, 1);
  assert.doesNotMatch(acquire, /as_secs|as_millis|as_nanos|from_secs|from_millis|from_nanos/);
});

test("driver execution still validates ownership then consumes only the remaining Instant budget", async () => {
  const manager = production(await read("services/runner_manager.rs"));
  const execute = between(manager, "pub async fn execute(", "pub async fn list_attachments(");
  assert.match(execute, /Arc::ptr_eq\(&self\.inner, &lease\.manager\.inner\)/);
  assert.match(execute, /active\.get_mut\(lease\.runner_id\(\)\)/);
  assert.match(execute, /active_lease\.username != request\.owner_username/);
  assert.equal([...execute.matchAll(/return Err\(RunnerExecutionError::InvalidLease\)/g)].length, 3);
  assert.ok(execute.indexOf("request.owner_username") < execute.indexOf("let remaining = lease.remaining();"));
  assert.match(execute, /let remaining = lease\.remaining\(\);\s*if remaining\.is_zero\(\)\s*\{\s*return Err\(RunnerExecutionError::Timeout\);/);
  assert.match(execute, /tokio::time::timeout\(remaining, self\.inner\.driver\.execute\(request\)\)/);
  assert.doesNotMatch(execute, /started_at|active_lease\.deadline|UtcTimestamp|TimestampSpan|Instant::now/);
  assert.match(manager, /pub fn remaining\(&self\) -> Duration\s*\{\s*self\.deadline\.saturating_duration_since\(Instant::now\(\)\)/);
  assert.match(manager, /impl Drop for RunnerLease\s*\{\s*fn drop\(&mut self\)\s*\{\s*self\.manager\.active\(\)\.remove\(&self\.runner_id\);/);
});

test("overview keeps its original raw time sort while compiler and operation limits stay separate", async () => {
  const manager = production(await read("services/runner_manager.rs"));
  const overview = between(manager, "pub fn overview(", "pub fn execution_timeout(");
  assert.match(overview, /let active = self\.active\(\);/);
  assert.match(overview, /started_at: lease\.started_at,\s*deadline: lease\.deadline,/);
  assert.match(overview, /active_leases\.sort_by_key\(\|lease\| lease\.started_at\);/);
  assert.doesNotMatch(overview, /then_with|sort_by\(|\.runner_id\.cmp|UtcTimestamp::now/);
  assert.match(manager, /check_slots: Semaphore::new\(2\),\s*completion_slots: Semaphore::new\(3\),/);
  assert.match(manager, /\.min\(Duration::from_secs\(15\)\)/);
  assert.match(manager, /\.min\(Duration::from_secs\(8\)\)/);
  for (const [start, end] of [
    ["pub async fn list_attachments(", "pub async fn check("],
    ["pub async fn detach(", "fn build_status("],
  ]) {
    assert.match(between(manager, start, end), /tokio::time::timeout\(\s*self\.inner\.config\.execution_timeout,/);
  }
});
