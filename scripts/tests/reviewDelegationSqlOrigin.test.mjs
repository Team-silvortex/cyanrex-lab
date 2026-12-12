import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const code = source => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
const path = "engine/src/services/review_delegation_store/";

async function ignoredCases(file, prefix = "") {
  const source = await read(file);
  const cases = [...source.matchAll(/#\[ignore[^\n]*\][\s\S]*?async fn (postgres_\w+)\(/g)].map(match => `${prefix}${match[1]}`);
  const directory = file.slice(0, file.lastIndexOf("/") + 1);
  for (const match of source.matchAll(/#\[path = "([^"]+\.rs)"\]\s*mod\s+(\w+)\s*;/g))
    cases.push(...await ignoredCases(directory + match[1], `${prefix}${match[2]}::`));
  return cases;
}

test("SQL origins are opaque trusted declarations, not request-selected authority or bytes", async () => {
  const declarations = code(await read(path + "sql_origin/mod.rs"));
  for (const name of ["ReviewSqlDatabaseOrigin", "ReviewTaskSqlOrigin", "ReviewArtifactSqlOrigin", "ReviewDelegationSqlOrigins"]) {
    assert.match(declarations, new RegExp(`pub struct ${name} \\{`));
    const fields = declarations.match(new RegExp(`pub struct ${name} \\{([^}]+)\\}`))[1];
    assert.doesNotMatch(fields, /\bpub\b/);
  }
  assert.doesNotMatch(declarations, /derive\([^)]*(?:Debug|Serialize|Deserialize)|pub fn (?:from_json|canonical|verify|discover|capture)\b/);
  assert.match(declarations, /matches!\(version, 2 \| 3\)/);
  assert.match(declarations, /has_targets && self\.artifacts\.is_none\(\)/);
  const sources = declarations + code(await read(path + "sql_origin/verification.rs"));
  assert.doesNotMatch(sources, /FileGrant|ArtifactStore::open|read_in_transaction|begin_private_work|require_private_subject|std::(?:fs|net|env)|reqwest|\.begin\(|\.acquire\(|\.commit\(/);
  for (const file of ["engine/src/state.rs", "engine/src/application.rs", "engine/src/services/auth_service/durable_source/review_commands.rs", "engine/openapi/openapi.json"])
    assert.doesNotMatch(code(await read(file)), /new_with_sql_origins|ReviewDelegationSqlOrigins|ReviewSqlDatabaseOrigin/, file);
});

test("SQL origin verifier retains physical identities and parse-only locks before marker reads", async () => {
  const verifier = code(await read(path + "sql_origin/verification.rs"));
  for (const token of ["pg_control_system()", "database_oid", "database_owner_oid", "namespace_owner_oid", "relation_owner_oids", "AccessShareLock", "relforcerowsecurity", "pg_inherits", "columns_valid", "key_valid", "LIMIT 2", "tableoid", "original_path"])
    assert.ok(verifier.includes(token), token);
  assert.match(verifier, /PREPARE \{PLAN\} AS SELECT 1 FROM \{relations\}; DEALLOCATE \{PLAN\}/);
  assert.match(verifier, /FROM ONLY \{\} LIMIT 2/);
  const locks = verifier.indexOf("Executor::execute");
  const relations = verifier.indexOf("self.verify_relations(tx, resource, true).await?", locks);
  const shape = verifier.indexOf("verify_marker_shape(tx, resource).await?", relations);
  const marker = verifier.indexOf("read_marker(tx, resource, scope).await?", shape);
  assert.ok(locks >= 0 && locks < relations && relations < shape && shape < marker);
  assert.doesNotMatch(verifier, /set_config\(|SET (?:LOCAL |SESSION )?(?:search_path|row_security|ROLE)|GRANT\b|CREATE\b|ALTER\b|DELETE\b|INSERT\b|UPDATE\b|\.execute\([^)]*SELECT/i);
});

test("fresh SQL-bound ledgers freeze a separate format without making revocation depend on resources", async () => {
  const installation = code(await read(path + "installation.rs"));
  assert.match(installation, /0023_collaboration_review_delegations\.sql/);
  assert.match(installation, /0024_collaboration_review_delegation_sql_origins\.sql/);
  assert.match(installation, /if occupied\s*\{\s*return Err\(ReviewDelegationStoreError::NamespaceNotEmpty\)/);
  assert.ok([...installation.matchAll(/verify_sql_origins/g)].length >= 2);
  const schema = code(await read(path + "schema.rs"));
  assert.match(schema, /origins\.verify_database\(tx\)\.await\?/);
  assert.match(schema, /sql_origin_payload/);
  assert.match(schema, /ReviewDelegationSqlOrigins::canonical/);
  const migration = await read("engine/migrations/0024_collaboration_review_delegation_sql_origins.sql");
  assert.match(migration, /version\s+INTEGER\s+NOT NULL\s+CHECK\s*\(version = 2\)/);
  assert.match(migration, /sql_origin_payload\s+BYTEA\s+NOT NULL/);
  assert.doesNotMatch(migration, /\bALTER\b|\bDROP\b/i);
  const commands = code(await read(path + "commands.rs"));
  assert.doesNotMatch(commands.slice(commands.indexOf("pub async fn revoke")), /verify_sql_origins/);
  const mutation = code(await read(path + "mutation.rs"));
  assert.ok([...mutation.matchAll(/verify_sql_origins/g)].length >= 2);
});

test("SQL origin runner selects every opt-in case exactly and remains wired beside existing ledger checks", async () => {
  const cases = await ignoredCases("engine/tests/review_delegation_sql_origin_tdd.rs");
  assert.equal(cases.length, 17);
  const runner = await read("scripts/test-review-delegation-sql-origin.sh");
  const selected = [...runner.matchAll(/\b[\w:]+::postgres_\w+/g)].map(match => match[0]);
  assert.equal(new Set(selected).size, selected.length);
  assert.deepEqual(selected.sort(), cases.sort());
  for (const pattern of [/set -euo pipefail/, /CYANREX_TEST_DATABASE_URL:\?/, /--locked --test review_delegation_sql_origin_tdd/, /--ignored --list/, /grep -Fx/, /--ignored --exact --nocapture/])
    assert.match(runner, pattern);
  assert.doesNotMatch(runner, /\bDATABASE_URL\b|--include-ignored|--skip|\|\|\s*(?:true|:)\b|retry/);
  const ci = await read(".github/workflows/ci.yml");
  assert.match(ci, /run: bash scripts\/test-prepared-resource-sql\.sh && bash scripts\/test-review-delegation-store\.sh && bash scripts\/test-review-delegation-sql-origin\.sh/);
  for (const file of ["scripts/README.md", "scripts/README.zh-CN.md"])
    assert.ok((await read(file)).includes("test-review-delegation-sql-origin.sh"), file);
});

test("SQL origin runner rejects absent disposable selection and arguments without exposing private values", () => {
  const env = { ...process.env, DATABASE_URL: "postgres://PRIVATE_APPLICATION_DO_NOT_USE" };
  delete env.CYANREX_TEST_DATABASE_URL;
  const script = new URL("scripts/test-review-delegation-sql-origin.sh", root).pathname;
  const missing = spawnSync("bash", [script], { env, encoding: "utf8", timeout: 5000 });
  assert.equal(missing.error, undefined);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /CYANREX_TEST_DATABASE_URL/);
  assert.doesNotMatch(missing.stdout + missing.stderr, /PRIVATE_APPLICATION_DO_NOT_USE/);
  const args = spawnSync("bash", [script, "PRIVATE_ARGUMENT_DO_NOT_PRINT"], { env: { ...env, CYANREX_TEST_DATABASE_URL: "postgres://PRIVATE_DISPOSABLE_DO_NOT_USE" }, encoding: "utf8", timeout: 5000 });
  assert.equal(args.error, undefined);
  assert.equal(args.status, 2);
  assert.match(args.stderr, /Usage:/);
  assert.doesNotMatch(args.stdout + args.stderr, /PRIVATE_(?:APPLICATION|ARGUMENT|DISPOSABLE)/);
});
