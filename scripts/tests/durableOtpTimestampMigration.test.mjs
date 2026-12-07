import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = file => readFile(new URL(`../../engine/src/services/auth_service/durable_source/${file}`, import.meta.url), "utf8");
const production = source => source.split("#[cfg(test)]\n#[path =")[0];

test("prepared OTP accepts owned values and private test clocks, not a Chrono bridge", async () => {
  for (const file of ["mod.rs", "login_transaction.rs", "otp.rs", "otp_consumption.rs"]) {
    assert.doesNotMatch(production(await read(file)), /\bchrono::|\bDateTime\s*<|\bUtc::/, file);
  }
  for (const file of ["mod.rs", "login_transaction.rs"]) {
    assert.match(await read(file), /#\[cfg\(test\)\]\s+otp_clock: Option<Arc<dyn Fn\(\) -> UtcTimestamp \+ Send \+ Sync>>/);
  }
  assert.match(await read("otp.rs"), /fn verify_at\(secret: &str, otp: &str, at: UtcTimestamp\)/);
  const consumption = await read("otp_consumption.rs");
  assert.equal([...consumption.matchAll(/at: UtcTimestamp/g)].length, 2);
});

test("OTP native definitions stay two while the Session clock stays freshly database-owned", async () => {
  const login = production(await read("login_transaction.rs"));
  const otp = production(await read("otp.rs"));
  assert.match(login, /fn now\(&self\) -> UtcTimestamp/);
  assert.match(otp, /fn otp_now\(&self\) -> UtcTimestamp/);
  for (const source of [login, otp]) {
    assert.equal([...source.matchAll(/UtcTimestamp::now\(\)/g)].length, 1);
    assert.match(source, /#\[cfg\(test\)\]\s*if let Some\(clock\) = &self\.otp_clock\s*\{\s*return clock\(\);/);
  }
  const module = await read("mod.rs");
  const database = module.slice(module.indexOf("async fn now("), module.indexOf("fn admit_login("));
  assert.match(database, /SELECT clock_timestamp\(\) AS now/);
  assert.doesNotMatch(database, /UtcTimestamp::now|SystemTime/);
  assert.ok(login.includes("DurableAuthSource::now(tx).await? + TimestampSpan::hours(12)"));
});

test("OTP reads floor seconds before drift casting and never flattens raw leap fractions", async () => {
  const otp = production(await read("otp.rs"));
  const consumption = production(await read("otp_consumption.rs"));
  for (const source of [otp, consumption]) {
    assert.match(source, /at\.unix_seconds\(\) < 0/);
    assert.match(source, /at\.unix_seconds\(\)\.div_euclid\(TOTP_STEP_SECONDS\)/);
    assert.match(source, /for drift in -1\.\.=1/);
    assert.doesNotMatch(source, /timestamp_nanos|timestamp_millis|subsec_nanoseconds|parse_wire|parse_rfc3339|to_utc_string|TimestampSpan/);
  }
  assert.match(otp, /counter >= 0 && hotp_code\(&secret_bytes, counter as u64\)/);
  assert.match(consumption, /\.checked_add\(drift\)/);
  assert.match(consumption, /secret\.len\(\) > 128 \|\| otp\.len\(\) > 64 \|\| at\.unix_seconds\(\) < 0/);
  assert.ok(consumption.indexOf("if counter < 0 || hotp_code(") < consumption.indexOf("if counter <= watermark.0"));
  assert.match(consumption, /prepare\(secret, otp, at, self\.previous\)\?/);
  assert.match(consumption, /current\.next != self\.next \|\| current\.binding != self\.binding/);
});

test("login keeps missing-account and wrong-password short circuits before three fresh OTP samples", async () => {
  const login = production(await read("login_transaction.rs"));
  const absent = login.indexOf("self.verified.ok_or(DurableAuthError::InvalidCredentials)?");
  const first = login.indexOf("!password_matches || !otp::verify_at(");
  const password = login.indexOf("verify_password(password, salt, hash).await?");
  assert.ok(password >= 0 && absent > password && first > absent);
  assert.equal([...login.matchAll(/context\.now\(\)/g)].length, 3);
  assert.match(login, /self\.pending_otp\s*\.recheck\(&current\.user\.totp_secret, otp, context\.now\(\)\)\?;\s*tx\.commit\(\)\.await\?/);
  const rotation = await read("credentials.rs");
  for (const call of ["verify_current_totp", "prepare_otp_consumption", "recheck_otp_consumption"]) {
    assert.equal([...rotation.matchAll(new RegExp(`self\\.${call}\\(`, "g"))].length, 1, call);
  }
  assert.match(login, /at\.elapsed\(\) < Duration::from_secs\(300\)/);
  assert.match(login, /attempts\.len\(\) >= 1024/);
  assert.match(login, /if \*count >= 5/);
});
