import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = file => readFile(new URL(`../../engine/src/${file}`, import.meta.url), "utf8");
const production = source => source.split("#[cfg(test)]\nmod tests")[0];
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

test("Agent view and inventory use owned serde times without adding caller clock inputs", async () => {
  const model = await read("models/runner_agent.rs");
  assert.doesNotMatch(model, /\bchrono::|\bDateTime\s*</);
  for (const name of ["RunnerAgentView", "RunnerAgentInventory", "RunnerAgentRegistrationResponse"]) {
    assert.match(model, new RegExp(`#\\[derive\\(Debug, Clone, Deserialize, Serialize\\)\\]\\s*pub struct ${name}`));
  }
  const view = between(model, "pub struct RunnerAgentView", "pub struct RunnerAgentInventory");
  for (const field of ["registered_at", "last_seen_at", "expires_at"]) {
    assert.match(view, new RegExp(`pub ${field}: UtcTimestamp,`));
  }
  assert.equal([...view.matchAll(/pub \w+: /g)].length, 15);
  const inventory = between(model, "pub struct RunnerAgentInventory", "pub struct RunnerAgentRegistrationResponse");
  assert.match(inventory, /pub generated_at: UtcTimestamp,/);
  assert.equal([...inventory.matchAll(/pub \w+: /g)].length, 5);
  assert.match(model, /#\[serde\(flatten\)\]\s*pub agent: RunnerAgentView,/);
  assert.doesNotMatch(between(model, "pub struct RunnerAgentRegisterRequest", "pub struct RunnerAgentView"), /UtcTimestamp|DateTime|clock|expires_at|registered_at|last_seen_at/);
});

test("registration and heartbeat retain their original single sample before registry locking", async () => {
  const registry = production(await read("services/runner_agent_registry.rs"));
  assert.equal([...registry.matchAll(/UtcTimestamp::now\(\)/g)].length, 5);
  assert.doesNotMatch(registry, /\bchrono::|\bDateTime\s*<|\bUtc::/);
  assert.match(registry, /registered_at: UtcTimestamp,\s*last_seen_at: UtcTimestamp,/);
  const register = between(registry, "pub fn register(", "pub fn heartbeat(");
  inOrder(register, [
    "validate_registration(&request)?;", "request.capabilities.sort();",
    "request.capabilities.dedup();", "let now = UtcTimestamp::now();",
    "registered_at: now,", "last_seen_at: now,", "let view = self.view(&record, now);",
    "let mut agents = self.agents();", "self.prune(&mut agents, now);",
    "!agents.contains_key(&request.agent_id) && agents.len() >= MAX_REGISTERED_AGENTS",
    "agents.insert(request.agent_id, record);", "Ok(view)",
  ]);
  const heartbeat = between(registry, "pub fn heartbeat(", "pub fn inventory(");
  inOrder(heartbeat, [
    "validate_heartbeat(&request)?;", "let now = UtcTimestamp::now();",
    "let mut agents = self.agents();", "self.prune(&mut agents, now);",
    ".get_mut(&request.agent_id)", "request.active_jobs > record.max_concurrent",
    "record.state = request.state;", "record.last_seen_at = now;", "Ok(self.view(record, now))",
  ]);
});

test("TTL and retention preserve strict offline comparison and signed-age subtraction", async () => {
  const registry = production(await read("services/runner_agent_registry.rs"));
  const view = between(registry, "fn view(", "fn prune(");
  assert.match(view, /now: UtcTimestamp/);
  assert.match(view, /let expires_at = record\.last_seen_at\s*\+ TimestampSpan::from_std\(self\.inner\.heartbeat_ttl\)\s*\.expect\("agent heartbeat TTL is within chrono range"\)/);
  assert.match(view, /state: if now > expires_at\s*\{\s*RunnerAgentState::Offline\s*\} else\s*\{\s*record\.state/);
  const prune = between(registry, "fn prune(", "fn agents(");
  assert.match(prune, /now: UtcTimestamp/);
  assert.match(prune, /TimestampSpan::from_std\(self\.inner\.retention\)\s*\.expect\("agent retention is within chrono range"\)/);
  assert.match(prune, /agents\.retain\(\|_, record\| now - record\.last_seen_at <= retention\);/);
  assert.doesNotMatch(prune, /last_seen_at\s*\+|as_secs|as_millis/);
  assert.equal([...registry.matchAll(/TimestampSpan::from_std\(/g)].length, 2);
});

test("inventory and retained-ID projections share each original sample without new eligibility policy", async () => {
  const registry = production(await read("services/runner_agent_registry.rs"));
  const inventory = between(registry, "pub fn inventory(", "pub fn active_agent_ids(");
  inOrder(inventory, ["let now = UtcTimestamp::now();", "let mut agents = self.agents();", "self.prune(&mut agents, now);", "self.view(record, now)", "views.sort_by(|left, right| left.agent_id.cmp(&right.agent_id));", "generated_at: now,"]);
  assert.match(inventory, /\.filter\(\|agent\| agent\.state != RunnerAgentState::Offline\)/);
  const ids = between(registry, "pub fn active_agent_ids(", "pub fn agent(");
  inOrder(ids, ["let now = UtcTimestamp::now();", "let mut agents = self.agents();", "self.prune(&mut agents, now);", "agents.keys().cloned().collect()"]);
  assert.doesNotMatch(ids, /\.filter|Healthy|Offline/);
  const agent = between(registry, "pub fn agent(", "fn view(");
  inOrder(agent, ["let now = UtcTimestamp::now();", "let mut agents = self.agents();", "self.prune(&mut agents, now);", "agents.get(agent_id).map(|record| self.view(record, now))"]);
});

test("registry limits and credential protocol remain separate from display timestamp migration", async () => {
  const registry = production(await read("services/runner_agent_registry.rs"));
  assert.match(registry, /const MAX_REGISTERED_AGENTS: usize = 256;/);
  assert.match(registry, /env_u64\("CYANREX_RUNNER_AGENT_TTL_SECS", 30\)\.clamp\(10, 300\)/);
  assert.match(registry, /env_u64\("CYANREX_RUNNER_AGENT_RETENTION_SECS", 300\)\s*\.clamp\(heartbeat_ttl\.as_secs\(\), 3600\)/);
  assert.match(registry, /if retention < heartbeat_ttl/);
  assert.match(registry, /presented_token\.filter\(\|value\| value\.len\(\) <= 512\)/);
  assert.match(registry, /constant_time_token_match\(expected, presented\)/);
  assert.match(registry, /presented_mac\.verify_slice\(&expected_tag\)\.is_ok\(\)/);
  const client = await read("services/runner_agent_client.rs");
  assert.match(client, /let registration: RunnerAgentRegistrationResponse = decode_response\(response\)\.await\?/);
  assert.match(client, /self\.signed_post\("\/runner\/agent\/heartbeat", &request\)\.await/);
  const auth = production(await read("services/runner_agent_authenticator.rs"));
  assert.match(auth, /now\.abs_diff\(timestamp\) > self\.inner\.freshness_window\.as_secs\(\)/);
  assert.match(auth, /if credential\.observed_nonces\.contains_key\(request\.nonce\)/);
  assert.match(auth, /const SIGNATURE_SCHEME: &str = "hmac-sha256-v1";/);
});
