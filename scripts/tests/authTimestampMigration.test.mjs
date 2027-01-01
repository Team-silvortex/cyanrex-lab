import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../../engine/src/${path}`, import.meta.url), "utf8");

test("live login and Session carriers use owned time without changing their wire projections", async () => {
  const model = await read("models/auth.rs");
  for (const name of ["LoginResponse", "SessionResponse"]) {
    const body = model.match(new RegExp(`pub struct ${name}\\s*\\{([^}]+)\\}`))?.[1];
    assert.ok(body, name);
    assert.match(body, /pub expires_at: Option<UtcTimestamp>/, name);
  }
  const service = await read("services/auth_service.rs");
  for (const name of ["LoginOk", "SessionRecord"]) {
    const body = service.match(new RegExp(`pub struct ${name}\\s*\\{([^}]+)\\}`))?.[1];
    assert.ok(body, name);
    assert.match(body, /pub expires_at: UtcTimestamp/, name);
  }
  assert.match(service, /blocked_until: Option<UtcTimestamp>/);
  for (const [name, source] of [["model", model], ["service", service]])
    assert.doesNotMatch(source, /\bchrono\s*::|\bDateTime\s*</, name);
});

test("live authentication keeps all seven native sampling sites and exact expiry operators", async () => {
  const base = "services/auth_service/";
  const service = await read(`${base}service.inc.rs`);
  const sessions = await read(`${base}sessions.inc.rs`);
  const crypto = await read(`${base}crypto.inc.rs`);
  for (const [name, source, count] of [["service", service, 3], ["sessions", sessions, 2], ["crypto", crypto, 2]]) {
    assert.doesNotMatch(source, /\bchrono\s*::|\bUtc\s*::|\bDateTime\s*</, name);
    assert.equal([...source.matchAll(/UtcTimestamp::now\(\)/g)].length, count, name);
  }
  assert.match(service, /until > UtcTimestamp::now\(\)/);
  assert.match(service, /UtcTimestamp::now\(\) \+ TimestampSpan::hours\(SESSION_HOURS\)/);
  assert.match(service, /UtcTimestamp::now\(\) \+ TimestampSpan::minutes\(LOCK_MINUTES\)/);
  assert.ok(service.indexOf("if !verify_totp(") < service.indexOf("let expires_at ="));
  assert.ok(service.indexOf("let expires_at =") < service.indexOf("self.issue_verified_session("));
  assert.match(sessions, /if expires_at <= UtcTimestamp::now\(\)/);
  assert.match(sessions, /if session.expires_at > UtcTimestamp::now\(\)/);
  assert.equal([...crypto.matchAll(/UtcTimestamp::now\(\)\s*\.unix_seconds\(\)\s*\.div_euclid\(TOTP_STEP_SECONDS\)/g)].length, 2);
  // Preserve live OTP's original cast/window policy; durable OTP is intentionally separate.
  assert.match(crypto, /for drift in -1\.\.=1/);
  assert.match(crypto, /hotp_code\(&secret_bytes, counter as u64\)/);
});

test("a bad selected SQL expiry invalidates only its cache entry without fallback or a DB latch", async () => {
  const source = await read("services/auth_service/sessions.inc.rs");
  assert.ok(source.includes("SELECT token, username, expires_at FROM sessions WHERE token = $1"));
  assert.match(source, /pub async fn validate_session\(&self, token: &str\) -> Option<SessionRecord>/);
  const guard = source.match(/let Ok\(expires_at\)\s*=\s*row\.try_get::<UtcTimestamp, _>\("expires_at"\)\s*else\s*\{([^}]+)\}/)?.[1];
  assert.ok(guard, "decode failure must be an explicit local fail-closed branch");
  assert.match(guard, /self\.forget_cached_session\(token\);\s*return None;/);
  assert.doesNotMatch(guard, /disable_db|INSERT|DELETE|sessions\.write|unwrap|panic/);
  assert.doesNotMatch(source, /row\.get(?:\s*::<[^>]+>)?\("expires_at"\)/);
  assert.match(source, /Err\(error\) => self\.disable_db\(&format!\("validate session failed: \{error\}"\)\)/);
});

test("the independent durable Session keeps its original database clock and twelve-hour issuance", async () => {
  const durable = await read("services/auth_service/durable_source/mod.rs");
  assert.match(durable, /pub struct DurableSession\s*\{[^}]*pub expires_at: UtcTimestamp/);
  assert.match(durable, /async fn now\(connection: &mut PgConnection\) -> Result<UtcTimestamp>/);
  assert.ok(durable.includes('sqlx::query("SELECT clock_timestamp() AS now")'));
  const login = await read("services/auth_service/durable_source/login_transaction.rs");
  assert.ok(login.includes("DurableAuthSource::now(tx).await? + TimestampSpan::hours(12)"));
});

test("live auth CI retains all twenty-two original cases and selects all three time regressions", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const marker = "- name: Run real PostgreSQL authentication integration";
  const step = workflow.split(marker)[1]?.split("\n      - name:")[0] ?? "";
  assert.equal(workflow.split(marker).length, 2);
  assert.match(step, /CYANREX_DB_FALLBACK: "true"/);
  assert.ok(step.includes("@127.0.0.1:${{ job.services.postgres.ports[5432] }}/cyanrex_test"));
  const selected = [...step.matchAll(/services::auth_service::\w+::postgres_\w+/g)].map(match => match[0]);
  assert.equal(selected.length, 25);
  assert.equal(new Set(selected).size, 25);
  const expected = [];
  for (const [name, count] of [["postgres_tests", 4], ["postgres_mutation_tests", 8], ["postgres_boundary_tests", 10], ["postgres_timestamp_tests", 3]]) {
    const source = await read(`services/auth_service/${name}.rs`);
    const names = [...source.matchAll(/async fn (postgres_\w+)\(/g)].map(match => `services::auth_service::${name}::${match[1]}`);
    assert.equal(names.length, count, name);
    expected.push(...names);
  }
  assert.deepEqual(selected.sort(), expected.sort());
  assert.match(step, /set -euo pipefail/);
  assert.ok(step.includes('"$task_auth_pg_case" -- --ignored --list | grep -Fx "$task_auth_pg_case: test"'));
  assert.ok(step.includes('"$task_auth_pg_case" -- --ignored --exact --nocapture'));
  assert.ok(workflow.split("\n").length - Number(workflow.endsWith("\n")) <= 600);
});

test("live auth CI stops at a missing selector or failed exact run, including before the last case", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const step = workflow.split("- name: Run real PostgreSQL authentication integration")[1]?.split("\n      - name:")[0];
  assert.ok(step);
  const selected = [...step.matchAll(/services::auth_service::\w+::postgres_\w+/g)].map(match => match[0]);
  assert.equal(selected.length, 25);
  const commands = step.split("run: |")[1];
  assert.ok(commands);
  for (const mode of ["success", "list", "run"]) {
    for (const index of mode === "success" ? [0] : [0, 12, 24]) {
      // Execute the actual checked-in loop with a synthetic command, never Cargo or a database.
      const harness = `guard_mode=${mode}
guard_bad_case=${selected[index]}
cargo() {
  case " $* " in
    *" --list "*)
      printf 'VISIT %s\\n' "$task_auth_pg_case" >&2
      if [[ "$guard_mode" == list && "$task_auth_pg_case" == "$guard_bad_case" ]]; then
        printf '%s: missing\\n' "$task_auth_pg_case"
      else
        printf '%s: test\\n' "$task_auth_pg_case"
      fi
      ;;
    *" --exact "*)
      if [[ "$guard_mode" == run && "$task_auth_pg_case" == "$guard_bad_case" ]]; then return 77; fi
      ;;
    *) return 78 ;;
  esac
}
${commands}`;
      const result = spawnSync("bash", ["-c", harness], {
        cwd: new URL("../../", import.meta.url), encoding: "utf8", env: { PATH: process.env.PATH },
      });
      assert.ifError(result.error);
      const visited = [...result.stderr.matchAll(/^VISIT (.+)$/gm)].map(match => match[1]);
      assert.deepEqual(visited, mode === "success" ? selected : selected.slice(0, index + 1), `${mode}/${index}`);
      if (mode === "success") assert.equal(result.status, 0);
      else assert.notEqual(result.status, 0, `${mode}/${index} must fail CI`);
    }
  }
});
