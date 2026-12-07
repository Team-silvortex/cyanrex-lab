import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = file => readFile(new URL(`../../engine/src/${file}`, import.meta.url), "utf8");
const production = source => source.split("#[cfg(test)]")[0];
const between = (source, start, end) => {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first, `${start} through ${end}`);
  return source.slice(first, last);
};
const inOrder = (source, parts) => {
  let previous = -1;
  for (const part of parts) {
    const index = source.indexOf(part, previous + 1);
    assert.ok(index > previous, part);
    previous = index;
  }
};

test("job DTOs retain serde shapes with seven owned time values and no caller clock", async () => {
  const model = await read("models/runner_job.rs");
  assert.doesNotMatch(model, /\bchrono::|\bDateTime\s*</);
  for (const name of ["RunnerJobClaim", "RunnerJobView", "RunnerJobInventory"]) {
    assert.match(model, new RegExp(`#\\[derive\\(Debug, Clone, Deserialize, Serialize\\)\\]\\s*pub struct ${name}\\s*\\{`));
  }
  const claim = between(model, "pub struct RunnerJobClaim {", "pub struct RunnerJobClaimResponse");
  assert.match(claim, /pub claimed_at: UtcTimestamp,\s*pub deadline: UtcTimestamp,/);
  assert.equal([...claim.matchAll(/pub \w+: /g)].length, 8);
  const view = between(model, "pub struct RunnerJobView {", "pub struct RunnerJobInventory");
  assert.match(view, /pub created_at: UtcTimestamp,/);
  for (const field of ["claimed_at", "deadline", "completed_at"]) {
    assert.match(view, new RegExp(`pub ${field}: Option<UtcTimestamp>,`));
  }
  assert.equal([...view.matchAll(/pub \w+: /g)].length, 16);
  assert.match(model, /pub generated_at: UtcTimestamp,/);
  assert.doesNotMatch(between(model, "pub struct RunnerProbeSubmitRequest", "pub struct RunnerJobClaim {"), /UtcTimestamp|DateTime|clock|created_at|claimed_at|deadline|completed_at/);
});

test("queue operations keep all eight original samples before locks and original validations", async () => {
  const queue = production(await read("services/runner_job_queue.rs"));
  assert.doesNotMatch(queue, /\bchrono::|\bDateTime\s*<|\bUtc::/);
  assert.equal([...queue.matchAll(/UtcTimestamp::now\(\)/g)].length, 8);
  for (const [start, end] of [
    ["pub fn submit_probe(", "pub fn submit_compile_check("],
    ["fn submit_compile_check_scoped(", "pub fn claim("],
    ["pub fn claim(", "pub fn cancel("],
    ["fn cancel_scoped(", "pub fn job_for_owner("],
    ["pub fn job_for_owner(", "pub fn sync("],
    ["pub fn sync(", "pub fn complete("],
    ["pub fn complete(", "pub fn inventory("],
    ["pub fn inventory(", "fn jobs("],
  ]) {
    const method = between(queue, start, end);
    assert.equal([...method.matchAll(/UtcTimestamp::now\(\)/g)].length, 1, start);
    inOrder(method, ["let now = UtcTimestamp::now();", "let mut jobs = self.jobs();", "reap(&mut jobs, now);"]);
  }
  inOrder(between(queue, "pub fn complete(", "pub fn inventory("), ["validate_result(&request)?;", "let now = UtcTimestamp::now();", "lease_matches(job, &request.agent_id, &request.lease_token)", "job.completed_at = Some(now);"]);
  inOrder(between(queue, "pub fn claim(", "pub fn cancel("), ["max_active_jobs == 0 || max_active_jobs > 32", "let now = UtcTimestamp::now();", ".min_by_key(|job| job.created_at)", "let deadline = now + TimestampSpan::seconds(job.timeout_seconds as i64);", "job.claimed_at = Some(now);", "job.deadline = Some(deadline);", "source: job.source.take(),", "claimed_at: now,"]);
});

test("reaping retains inclusive queue age, strict lease expiry and signed terminal retention", async () => {
  const queue = production(await read("services/runner_job_queue.rs"));
  const reap = between(queue, "fn reap(", "fn view(");
  assert.match(reap, /now: UtcTimestamp/);
  assert.match(reap, /TimestampSpan::from_std\(USER_CHECK_QUEUE_TIMEOUT\)\.unwrap\(\)/);
  assert.match(reap, /job\.state == RunnerJobState::Queued\s*&& job\.owner_username\.is_some\(\)\s*&& now - job\.created_at >= queue_timeout/);
  assert.match(reap, /RunnerJobState::Claimed \| RunnerJobState::CancelRequested\s*\) && job\.deadline\.is_some_and\(\|deadline\| now > deadline\)/);
  inOrder(reap, ["if abandoned_user_check || lease_expired", "job.state = RunnerJobState::Expired;", "job.source = None;", "job.completed_at = Some(now);"]);
  assert.match(reap, /TimestampSpan::from_std\(TERMINAL_RETENTION\)\.unwrap\(\)/);
  assert.match(reap, /\.is_none_or\(\|completed_at\| now - completed_at <= retention\)/);
  assert.doesNotMatch(reap, /created_at\s*\+|completed_at\s*\+|as_secs|num_seconds|num_milliseconds|terminal\(/);
  assert.match(queue, /const MAX_JOBS: usize = 512;/);
  assert.match(queue, /const MAX_USER_ACTIVE_CHECKS: usize = 2;/);
  assert.match(queue, /const USER_CHECK_QUEUE_TIMEOUT: Duration = Duration::from_secs\(35\);/);
  assert.match(queue, /const TERMINAL_RETENTION: Duration = Duration::from_secs\(15 \* 60\);/);
});

test("executor preserves original two native samples and signed truncated millisecond admission", async () => {
  const executor = production(await read("services/runner_agent_executor.rs"));
  assert.doesNotMatch(executor, /\bchrono::|\bUtc::|\bDateTime\s*</);
  assert.equal([...executor.matchAll(/UtcTimestamp::now\(\)/g)].length, 2);
  assert.match(executor, /"observed_at": UtcTimestamp::now\(\),/);
  const execute = between(executor, "async fn execute_compile_job(", "pub(crate) fn validate_compile_source(");
  inOrder(execute, ["let Some(config) = config", "let Some(source) = job.source.as_deref()", "validate_compile_source(source)", ".signed_duration_since(UtcTimestamp::now())", ".num_milliseconds();", "if remaining_ms <= 0", "Duration::from_millis(remaining_ms as u64)"]);
  assert.doesNotMatch(execute, /to_std\(|num_seconds|as_millis|saturating|retry|Instant::now/);
  inOrder(between(executor, "async fn compile_source(", "impl CompileWorkspace"), ["let allowed = available.min(Duration::from_secs(60));", "let started = Instant::now();", ".env_clear()", ".kill_on_drop(true);", "configure_resource_limits(&mut command, allowed);", "match timeout(allowed, child.wait()).await", "stop_compile_process(&mut child).await?;", "duration_ms: started.elapsed().as_millis(),"]);
});

test("inventory ordering, lease ownership and cancellation acknowledgement do not change", async () => {
  const queue = production(await read("services/runner_job_queue.rs"));
  const inventory = between(queue, "pub fn inventory(", "fn jobs(");
  assert.match(inventory, /views\.sort_by_key\(\|job\| job\.created_at\);/);
  assert.match(inventory, /generated_at: now,/);
  assert.doesNotMatch(inventory, /then_with|sort_by\(|job_id\.cmp/);
  assert.match(queue, /job\.assigned_agent_id\.as_deref\(\) == Some\(agent_id\)\s*&& job\.lease_token\.as_deref\(\) == Some\(lease_token\)/);
  assert.match(queue, /job\.state == RunnerJobState::CancelRequested\s*&& request\.state != RunnerJobResultState::Cancelled/);
  assert.doesNotMatch(queue, /pub (?:async )?fn \w*(?:clock|_at)\b|clock_override|sqlx::/);
});
