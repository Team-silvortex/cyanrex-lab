import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = file => readFile(new URL(`../../engine/src/services/auth_service/durable_source/${file}`, import.meta.url), "utf8");

test("prepared Session expiry is owned without adding a serializable credential carrier", async () => {
  const module = await read("mod.rs");
  assert.match(module, /#\[derive\(Debug, Clone, PartialEq, Eq\)\]\s*pub struct DurableSession\s*\{[^}]*pub expires_at: UtcTimestamp/);
  assert.match(module, /pub struct DurableLogin\s*\{\s*pub token: String,\s*pub session: DurableSession,/);
  assert.doesNotMatch(module, /#\[derive\([^)]*(?:Serialize|Deserialize)[^)]*\)\]\s*pub struct Durable(?:Session|Login)/);
  assert.match(await read("login_transaction.rs"), /pub\(crate\) struct PreparedLoginWrite\s*\{[^}]*expires_at: UtcTimestamp/);
});

test("prepared Session time still comes from one fresh database query, never native or transaction-start time", async () => {
  const module = await read("mod.rs");
  const body = module.slice(module.indexOf("async fn now("), module.indexOf("fn admit_login("));
  assert.match(body, /async fn now\(connection: &mut PgConnection\) -> Result<UtcTimestamp>/);
  assert.equal([...body.matchAll(/SELECT clock_timestamp\(\) AS now/g)].length, 1);
  assert.match(body, /\.fetch_one\(connection\)\s*\.await\?\s*\.try_get\("now"\)\?/);
  assert.doesNotMatch(body, /UtcTimestamp::now|Utc::now|CURRENT_TIMESTAMP|transaction_timestamp|to_rfc3339|parse\(/);
  const login = await read("login_transaction.rs");
  assert.ok(login.includes("DurableAuthSource::now(tx).await? + TimestampSpan::hours(12)"));
  const sample = login.indexOf("let expires_at = DurableAuthSource::now(tx).await?");
  assert.ok(login.indexOf("consumed.otp_watermark != pending_otp.next()") < sample);
  assert.ok(sample < login.indexOf("INSERT INTO sessions"));
  const insert = login.slice(login.indexOf("INSERT INTO sessions"), login.indexOf(".execute(&mut **tx)", sample));
  assert.equal([...insert.matchAll(/\.bind\(/g)].length, 4);
  assert.match(insert, /\.bind\(expires_at\)\s*$/);
});

test("prepared selected Session decode preserves finite projection, MAX slot and InvalidRecord policy", async () => {
  const source = await read("session_transaction.rs");
  assert.ok(source.includes("CASE WHEN isfinite(s.expires_at) AND s.expires_at <= $2 THEN s.expires_at END AS expires_at"));
  assert.match(source, /\.bind\(digest\)\s*\.bind\(UtcTimestamp::MAX\)\s*\.fetch_optional/);
  assert.match(source, /try_get::<Option<UtcTimestamp>, _>\("expires_at"\)\s*\.map_err\(\|_\| DurableAuthError::InvalidRecord\)\?\s*\.ok_or\(DurableAuthError::InvalidRecord\)\?/);
  assert.match(source, /if expires_at <= DurableAuthSource::now\(connection\)\.await\?/);
  assert.doesNotMatch(source, /DateTime|chrono::|UtcTimestamp::now|WHERE[^";]*isfinite|DELETE FROM sessions[^;]*expires_at/);
  const finish = source.slice(source.indexOf("pub(crate) async fn finish("), source.indexOf("pub(crate) struct PreparedSessionLogout"));
  assert.ok(finish.indexOf("self.pin.verify_for(") < finish.indexOf("record(self.authority_id"));
});

test("explicit cleanup uses owned full-row times and the same guarded fixed cutoff on both SQL paths", async () => {
  const source = await read("session_cleanup.rs");
  for (const field of ["expires_at", "created_at"]) {
    assert.match(source, new RegExp(`${field}: UtcTimestamp`));
    assert.ok(source.includes(`try_get::<Option<UtcTimestamp>, _>("${field}")`));
    assert.ok(source.includes(`CASE WHEN isfinite(s.${field}) AND s.${field} <= $3 THEN s.${field} END AS ${field}`));
  }
  assert.match(source, /fn decode\(row: sqlx_postgres::PgRow, cutoff: UtcTimestamp\)/);
  assert.equal([...source.matchAll(/Self::now\(&mut tx\)/g)].length, 1);
  assert.equal([...source.matchAll(/\.bind\(UtcTimestamp::MAX\)/g)].length, 2);
  assert.match(source, /\.bind\(cutoff\)\s*\.bind\(BATCH_SIZE\)\s*\.bind\(UtcTimestamp::MAX\)/);
  assert.match(source, /\.bind\(&tokens\)\s*\.bind\(cutoff\)\s*\.bind\(UtcTimestamp::MAX\)/);
  assert.match(source, /const BATCH_SIZE: i64 = 128/);
  assert.ok(source.indexOf("SessionSourcePin::capture(self, &mut tx, true)") < source.indexOf("let cutoff = Self::now"));
  assert.ok(source.indexOf(".collect::<Result<Vec<_>>>()?") < source.indexOf("DELETE FROM sessions"));
  assert.match(source, /if actual != expected/);
  assert.match(source, /SELECT EXISTS \(SELECT 1 FROM sessions WHERE token = ANY\(\$1\)\) AS remains/);
  assert.doesNotMatch(source, /DateTime|chrono::|UtcTimestamp::now|Utc::now|tokio::spawn/);
});

test("prepared OTP clocks, supplied-time consumption and monotonic admission remain independent", async () => {
  const module = await read("mod.rs");
  const login = await read("login_transaction.rs");
  for (const source of [module, login]) assert.match(source, /otp_clock: Option<Arc<dyn Fn\(\) -> UtcTimestamp \+ Send \+ Sync>>/);
  assert.match(login, /fn now\(&self\) -> UtcTimestamp/);
  assert.match(login, /at\.elapsed\(\) < Duration::from_secs\(300\)/);
  assert.match(login, /attempts\.len\(\) >= 1024/);
  const otp = await read("otp.rs");
  assert.match(otp, /fn otp_now\(&self\) -> UtcTimestamp/);
  for (const source of [otp, login]) assert.equal([...source.matchAll(/UtcTimestamp::now\(\)/g)].length, 1);
  const consumption = await read("otp_consumption.rs");
  assert.equal([...consumption.matchAll(/at: UtcTimestamp/g)].length, 2);
  assert.match(consumption, /at\.unix_seconds\(\) < 0/);
  assert.match(consumption, /at\.unix_seconds\(\)\.div_euclid\(TOTP_STEP_SECONDS\)/);
  assert.match(consumption, /\.checked_add\(drift\)/);
  assert.doesNotMatch(otp + consumption, /chrono::|DateTime\s*<|TimestampSpan::/);
  assert.doesNotMatch(consumption, /UtcTimestamp::now|clock_timestamp|\.timestamp\(/);
});
