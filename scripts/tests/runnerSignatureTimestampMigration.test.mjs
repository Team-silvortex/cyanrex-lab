import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = file => readFile(new URL(`../../engine/src/services/${file}.rs`, import.meta.url), "utf8");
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

test("verifier retains one owned native floor-second sample after field and i64 validation", async () => {
  const auth = production(await read("runner_agent_authenticator"));
  assert.doesNotMatch(auth, /\bchrono::|\bUtc::|\bDateTime\s*</);
  assert.equal([...auth.matchAll(/UtcTimestamp::now\(\)/g)].length, 1);
  const verify = between(auth, "pub fn verify(", "pub fn signature_scheme(");
  inOrder(verify, [
    "validate_signed_fields(&request)?;", ".timestamp", ".parse::<i64>()",
    "let now = UtcTimestamp::now().unix_seconds();",
    "if now.abs_diff(timestamp) > self.inner.freshness_window.as_secs()",
    "return Err(RunnerAgentSignatureError::Stale);", "let mut credentials = self.credentials();",
    ".get_mut(request.agent_id)", "let canonical = canonical_request(&request);",
    ".decode(request.signature.as_bytes())", "mac.verify_slice(&signature)",
    "let oldest = now - self.inner.freshness_window.as_secs() as i64;",
  ]);
  assert.doesNotMatch(verify, /timestamp\.trim|timestamp\.to_string|from_str|from_unix|TimestampSpan|SystemTime|Instant|num_milliseconds|\.await/);
});

test("client retains one sample after original body serialization and uses its unmodified decimal text", async () => {
  const client = production(await read("runner_agent_client"));
  assert.doesNotMatch(client, /\bchrono::|\bUtc::|\bDateTime\s*</);
  assert.equal([...client.matchAll(/UtcTimestamp::now\(\)/g)].length, 1);
  const post = between(client, "async fn signed_post<", "fn url(");
  inOrder(post, [
    "self.credential.as_deref().ok_or_else", "let body = serde_json::to_vec(request)",
    "let timestamp = UtcTimestamp::now().unix_seconds().to_string();",
    'let nonce = format!("nonce-{}", Uuid::new_v4().simple());',
    "let signature = sign_runner_agent_request(", "credential,", "&self.config.agent_id,",
    '"POST",', "path,", "&timestamp,", "&nonce,", "&body,",
    ".post(self.url(path))", '.header("x-cyanrex-agent-timestamp", timestamp)',
    '.header("x-cyanrex-agent-nonce", nonce)', '.header("x-cyanrex-agent-signature", signature)',
    ".body(body)", ".send()", ".await?;", "decode_response(response).await",
  ]);
  assert.doesNotMatch(post, /TimestampSpan|SystemTime|Instant|from_unix|to_utc_string|num_milliseconds|\.timestamp\(|loop\s*\{|sleep\(/);
});

test("nonce ledger keeps verification seconds, inclusive pruning and HMAC-before-mutation order", async () => {
  const auth = production(await read("runner_agent_authenticator"));
  const verify = between(auth, "pub fn verify(", "pub fn signature_scheme(");
  assert.match(auth, /observed_nonces: HashMap<String, i64>,/);
  inOrder(verify, [
    "mac.verify_slice(&signature)", "let oldest = now - self.inner.freshness_window.as_secs() as i64;",
    ".retain(|_, observed_at| *observed_at >= oldest);",
    "if credential.observed_nonces.contains_key(request.nonce)",
    "return Err(RunnerAgentSignatureError::Replay);",
    "if credential.observed_nonces.len() >= MAX_NONCES_PER_AGENT",
    "return Err(RunnerAgentSignatureError::Invalid);",
    ".insert(request.nonce.to_string(), now);", "Ok(())",
  ]);
  assert.doesNotMatch(verify, /\.insert\(request\.nonce\.to_string\(\), timestamp\)/);
  assert.match(auth, /const MAX_CREDENTIALS: usize = 256;/);
  assert.match(auth, /const MAX_NONCES_PER_AGENT: usize = 1024;/);
  assert.match(auth, /env_u64\("CYANREX_RUNNER_AGENT_SIGNATURE_WINDOW_SECS", 60\)\.clamp\(15, 300\)/);
  assert.doesNotMatch(auth, /pub (?:async )?fn \w*(?:clock|_at)\b|clock_override|sqlx::/);
});

test("canonical HMAC format and raw timestamp input remain independent of native clocks", async () => {
  const auth = production(await read("runner_agent_authenticator"));
  const sign = between(auth, "pub fn sign_runner_agent_request(", "fn validate_signed_fields(");
  assert.match(auth, /const SIGNATURE_SCHEME: &str = "hmac-sha256-v1";/);
  inOrder(sign, ["!(32..=512).contains(&credential.len())", "timestamp,", "validate_signed_fields(&request)?;", "let canonical = canonical_request(&request);", "credential.as_bytes()", "mac.update(canonical.as_bytes());", "HEXLOWER.encode(&mac.finalize().into_bytes())"]);
  assert.doesNotMatch(sign, /UtcTimestamp|parse|trim|clock|\.await/);
  const canonical = between(auth, "fn canonical_request(", "fn env_u64(");
  assert.match(canonical, /HEXLOWER\.encode\(&Sha256::digest\(request\.body\)\)/);
  assert.match(canonical, /"CYANREX-RUNNER-V1\\n\{\}\\n\{\}\\n\{\}\\n\{\}\\n\{\}\\n\{\}",\s*request\.method, request\.path, request\.agent_id, request\.timestamp, request\.nonce, body_hash/);
  assert.doesNotMatch(canonical, /UtcTimestamp|parse|trim|clock|\.await/);
});

test("client keeps fail-closed transport and existing streamed response bound", async () => {
  const client = production(await read("runner_agent_client"));
  inOrder(between(client, "pub fn new(", "pub fn is_registered("), [
    ".redirect(Policy::none())", ".no_proxy()", ".connect_timeout(config.request_timeout)",
    ".timeout(config.request_timeout)", ".build()?;", "credential: None,",
  ]);
  assert.match(client, /const MAX_RESPONSE_BYTES: u64 = 640 \* 1024;/);
  const decode = between(client, "async fn decode_response<", "fn validate_engine_url(");
  assert.match(decode, /while let Some\(chunk\) = response\.chunk\(\)\.await\?/);
  assert.match(decode, /chunk\.len\(\) > MAX_RESPONSE_BYTES as usize - bytes\.len\(\)/);
  assert.doesNotMatch(decode, /UtcTimestamp|clock|retry|sleep\(/);
});
