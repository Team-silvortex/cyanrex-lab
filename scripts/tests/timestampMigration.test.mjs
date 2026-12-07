import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

const assertBoundChain = (remaining, slot, bound, label) => {
  const fetch = remaining.search(/\.\s*(?:fetch_(?:one|optional|all)|execute)\s*\(/);
  assert.ok(fetch >= 0, `${label}: the guarded SELECT must execute`);
  const chain = remaining.slice(0, fetch);
  const binds = [...chain.matchAll(/\.\s*bind\s*\(/g)];
  assert.equal(binds.length, slot, `${label}: preserve the original parameter count`);
  const maximum = [...chain.matchAll(new RegExp(`\\.\\s*bind\\s*\\(\\s*${bound}\\s*\\)`, "g"))];
  assert.equal(maximum.length, 1, `${label}: use the expected maximum type exactly once`);
  assert.equal(binds.findIndex(bind => bind.index === maximum[0].index) + 1, slot,
    `${label}: the safe maximum must stay in its original parameter slot`);
};

// Check each query's actual bind chain, not merely a MAX token elsewhere in its file.
// Whitespace and unrelated statements do not define the original PostgreSQL parameter slot.
const assertBoundSelect = (body, selector, slot, bound, label) => {
  const selected = [...body.matchAll(new RegExp(`\\b${selector}\\s*\\(\\s*${slot}\\s*\\)`, "g"))];
  assert.equal(selected.length, 1, `${label}: exactly one guarded SELECT`);
  const call = selected[0];
  assertBoundChain(body.slice(call.index + call[0].length), slot, bound, label);
};
const ownedMax = "UtcTimestamp\\s*::\\s*MAX";

// Wiring guards, complemented by the real old-format corpus in timestamp_compatibility_tdd.
test("release archive and metadata consume the owned timestamp parsers without a legacy parser", async () => {
  for (const [path, parser] of [
    ["release_archive.rs", "parse_archive_utc"],
    ["release_metadata.rs", "parse_release_utc"],
  ]) {
    const source = await read(`engine/src/bin/cyanrex-release/${path}`);
    assert.ok(source.includes(`UtcTimestamp::${parser}`), `${path} must use the owned parser`);
    assert.doesNotMatch(source, /\bchrono\s*::|\bNaiveDateTime\b|\bDateTime\s*</);
  }
});

test("release evidence keeps its canonical lexical gate before the owned RFC3339 parser", async () => {
  const source = await read("engine/src/bin/cyanrex-release/evidence.rs");
  const body = source.slice(source.indexOf("fn timestamp("), source.indexOf("fn nonempty("));
  assert.ok(body.includes("UtcTimestamp::parse_rfc3339"));
  assert.ok(body.indexOf("if !shape_ok") < body.indexOf("UtcTimestamp::parse_rfc3339"));
  for (const shape of ["bytes[10] == b'T'", "bytes[bytes.len() - 1] == b'Z'", "is_ascii_digit"])
    assert.ok(body.includes(shape), shape);
  assert.doesNotMatch(body, /\bDateTime::parse_from_rfc3339|\bchrono\s*::/);
});

test("all release sources use owned time including the evidence generation clock", async () => {
  const directory = new URL("../../engine/src/bin/cyanrex-release/", import.meta.url);
  const files = (await readdir(directory)).filter(path => path.endsWith(".rs"));
  assert.ok(files.length > 0, "the real release source directory must not be empty");
  for (const path of files) {
    const source = await readFile(new URL(path, directory), "utf8");
    assert.doesNotMatch(source, /\bchrono\s*::|\bUtc\s*::|\bSecondsFormat\b/, path);
  }
  const evidence = await readFile(new URL("evidence.rs", directory), "utf8");
  assert.ok(evidence.includes("UtcTimestamp::now().to_rfc3339_millis_utc()"));
});

test("owned time values parsers arithmetic and SQL codec never fall back to Chrono", async () => {
  for (const path of [
    "timestamp.rs", "timestamp/parsing.rs", "timestamp/span.rs",
    "timestamp/arithmetic.rs", "timestamp/postgres.rs", "timestamp/clock.rs", "timestamp/formatting.rs",
  ]) {
    assert.doesNotMatch(await read(`engine/src/${path}`), /\bchrono\s*::/, path);
  }
});

test("persisted UserScript fields and its save clock consume the owned timestamp", async () => {
  const model = await read("engine/src/models/script.rs");
  for (const field of ["created_at", "updated_at"])
    assert.match(model, new RegExp(`pub ${field}: UtcTimestamp`), field);
  assert.doesNotMatch(model, /\bchrono\s*::|\bDateTime\s*</);
  const store = await read("engine/src/services/script_store.rs");
  assert.ok(store.includes("UtcTimestamp::now()"));
  assert.doesNotMatch(store, /\bchrono\s*::|\bUtc\s*::/);
});

test("immutable Artifact JSON metadata and both publication clocks use owned timestamps", async () => {
  const model = await read("engine/src/models/collaboration/artifact.rs");
  assert.match(model, /pub created_at: UtcTimestamp/);
  assert.doesNotMatch(model, /\bchrono\s*::|\bDateTime\s*</);
  const commands = await read("engine/src/services/artifact_store/commands.rs");
  assert.equal([...commands.matchAll(/created_at: UtcTimestamp::now\(\)/g)].length, 2);
  assert.doesNotMatch(commands, /\bchrono\s*::|\bUtc\s*::/);
});

test("Review JSON metadata and its create and amendment clocks use owned timestamps", async () => {
  const model = await read("engine/src/models/collaboration/review.rs");
  assert.match(model, /pub created_at: UtcTimestamp/);
  assert.doesNotMatch(model, /\bchrono\s*::|\bDateTime\s*</);
  const commands = await read("engine/src/services/review_store/commands.rs");
  assert.ok(commands.includes("created_at: UtcTimestamp::now()"));
  assert.ok(commands.includes("record.created_at = UtcTimestamp::now()"));
  assert.doesNotMatch(commands, /\bchrono\s*::|\bUtc\s*::/);
});

test("Task snapshots content indexes and exact expected DTOs share owned JSON times", async () => {
  const model = await read("engine/src/models/collaboration/work.rs");
  for (const field of ["created_at", "updated_at"])
    assert.match(model, new RegExp(`pub ${field}: UtcTimestamp`), field);
  const clockFiles = ["commands.rs", "replace.rs", "content_create.rs", "content_replace.rs", "content_commands.rs"];
  let samples = 0;
  for (const path of [...clockFiles, "content.rs", "content_index.rs"]) {
    const source = await read(`engine/src/services/task_store/${path}`);
    assert.doesNotMatch(source, /\bchrono\s*::|\bUtc\s*::|\bDateTime\s*</, path);
    samples += [...source.matchAll(/UtcTimestamp::now\(\)/g)].length;
  }
  assert.equal(samples, 6, "preserve the six existing Task clock sampling points");
  for (const path of ["task_index/contract.rs", "task_text_artifact_publish/contract.rs"]) {
    const source = await read(`engine/src/platform_http/${path}`);
    assert.match(source, /updated_at: UtcTimestamp/, path);
    assert.doesNotMatch(source, /\bchrono\s*::|\bDateTime\s*</, path);
  }
  const expected = await read("engine/src/platform_http/task_text_artifact_publish/contract.rs");
  assert.match(expected, /created_at: UtcTimestamp/);
  assert.match(expected, /task: MapOnly<Task>/);
  assert.doesNotMatch(model, /\bchrono\s*::|\bDateTime\s*</);
});

test("prepared event times use owned values without inventing a recording clock", async () => {
  const model = await read("engine/src/models/collaboration/event.rs");
  assert.match(model, /pub occurred_at: Option<UtcTimestamp>/);
  assert.match(model, /pub recorded_at: UtcTimestamp/);
  assert.match(model, /#\[serde\(deny_unknown_fields\)\]/);
  assert.doesNotMatch(model, /\bchrono\s*::|\bDateTime\s*<|\bUtcTimestamp::now\(/);
  assert.doesNotMatch(model, /#\[serde\([^\]]*default/);
});

test("policy audit recorded time uses the owned codec behind the unchanged safe SQL projection", async () => {
  const source = await read("engine/src/services/collaboration_identity_store/policy_audit.rs");
  assert.match(source, /pub recorded_at: UtcTimestamp/);
  assert.match(source, /try_get::<Option<UtcTimestamp>, _>\("recorded_at"\)/);
  assert.doesNotMatch(source, /try_get::<Option<DateTime<Utc>>, _>\("recorded_at"\)/);
  assert.ok(source.includes("CASE WHEN isfinite(recorded_at) AND recorded_at <= ${max_parameter} THEN recorded_at END AS recorded_at"));
  assert.match(source, /\.ok_or\(IdentityStoreError::InvalidRecord\)\?/);
  assert.doesNotMatch(source, /\b(?:UtcTimestamp|Utc)::now\(/);

  for (const [slot, label] of [[4, "policy head"], [2, "policy append readback"], [6, "policy history"]])
    assertBoundSelect(source, "audit_select", slot, ownedMax, label);
  const command = await read("engine/src/services/collaboration_identity_store/policy_command.rs");
  assertBoundSelect(command, "policy_audit::audit_select", 3, ownedMax, "policy replay");
  const schema = await read("engine/src/services/collaboration_identity_store/policy_audit_schema.rs");
  assertBoundSelect(schema, "policy_audit::audit_select", 1, ownedMax, "policy schema probe");
  const history = await read("engine/src/services/collaboration_identity_store/reconciliation/history.rs");
  assertBoundSelect(history, "policy_audit::audit_select", 2, ownedMax, "policy reconciliation");
  assertBoundSelect(history, "identity_audit::identity_audit_select", 2, ownedMax, "identity reconciliation");
});

test("identity audit recorded time and nullable retirement use owned SQL values", async () => {
  const entry = await read("engine/src/services/collaboration_identity_store/identity_audit_entry.rs");
  assert.match(entry, /pub recorded_at: UtcTimestamp/);
  assert.match(entry, /try_get::<Option<UtcTimestamp>, _>\("recorded_at"\)/);
  assert.doesNotMatch(entry, /try_get::<Option<DateTime<Utc>>, _>\("recorded_at"\)/);
  assert.match(entry, /\.ok_or\(IdentityStoreError::InvalidRecord\)\?/);
  assert.match(entry, /pub before: Option<StoredLegacyIdentity>/);
  assert.match(entry, /pub after: StoredLegacyIdentity/);
  const audit = await read("engine/src/services/collaboration_identity_store/identity_audit.rs");
  assert.match(audit, /CASE WHEN isfinite\(recorded_at\) AND recorded_at <= \$\{max_parameter\}\s+THEN recorded_at END AS recorded_at/);
  assert.doesNotMatch(audit + entry, /\b(?:UtcTimestamp|Utc)::now\(/);
  for (const [slot, label] of [[5, "identity head"], [2, "identity append readback"], [6, "identity history"]])
    assertBoundSelect(audit, "identity_audit_select", slot, ownedMax, label);
  const command = await read("engine/src/services/collaboration_identity_store/identity_command.rs");
  assertBoundSelect(command, "identity_audit::identity_audit_select", 3, ownedMax, "identity replay");
  const schema = await read("engine/src/services/collaboration_identity_store/identity_audit_schema.rs");
  assertBoundSelect(schema, "identity_audit::identity_audit_select", 1, ownedMax, "identity schema probe");
  const history = await read("engine/src/services/collaboration_identity_store/reconciliation/history.rs");
  assertBoundSelect(history, "identity_audit::identity_audit_select", 2, ownedMax, "identity reconciliation");
  const model = await read("engine/src/services/collaboration_identity_store/mod.rs");
  assert.match(model, /pub retired_at: Option<UtcTimestamp>/);
});

test("nullable retirement keeps guarded SQL slots and its one database statement clock", async () => {
  const model = await read("engine/src/services/collaboration_identity_store/mod.rs");
  assert.match(model, /pub retired_at: Option<UtcTimestamp>/);
  assert.match(model, /#\[serde\(deny_unknown_fields\)\]\s+pub struct StoredLegacyIdentity/);
  const accounts = await read("engine/src/services/collaboration_identity_store/accounts.rs");
  assert.match(accounts, /try_get::<Option<UtcTimestamp>, _>\("retired_at"\)/);
  assert.match(accounts, /if !row\.try_get::<bool, _>\("valid_retired_at"\)\?\s*\{\s*return Err\(IdentityStoreError::InvalidRecord\)/);
  for (const [path, source, slot] of [
    ["identity lookup", accounts, 4],
    ["identity reconciliation", await read("engine/src/services/collaboration_identity_store/reconciliation/records.rs"), 2],
  ]) {
    const finite = `isfinite\\(i\\.retired_at\\) AND i\\.retired_at <= \\$${slot}`;
    const projection = new RegExp(`i\\.retired_at IS NULL OR \\(${finite}\\) AS valid_retired_at,\\s*CASE WHEN ${finite} THEN i\\.retired_at END AS retired_at`, "g");
    const matches = [...source.matchAll(projection)];
    assert.equal(matches.length, 1, `${path}: nullable projection and independent validity bit`);
    const match = matches[0];
    assertBoundChain(source.slice(match.index + match[0].length), slot, ownedMax, path);
  }
  const records = await read("engine/src/services/collaboration_identity_store/reconciliation/records.rs");
  assert.match(records, /StoredLegacyIdentity::decode\(&row\)\.map_err\(\|_\| Error::InvalidIdentity\)\?/);
  const write = await read("engine/src/services/collaboration_identity_store/identity_write.rs");
  const retirementStart = write.indexOf("async fn retire_identity_record");
  assert.ok(retirementStart >= 0, "the existing retirement writer must remain present");
  const retire = write.slice(retirementStart);
  assert.match(retire, /let at: UtcTimestamp = sqlx::query\("SELECT statement_timestamp\(\) AS at"\)/);
  assert.equal([...write.matchAll(/SELECT statement_timestamp\(\) AS at/g)].length, 1);
  assert.doesNotMatch(write, /\b(?:UtcTimestamp|Utc)::now\(|\bDateTime\s*<|\bchrono\s*::/);
  const sample = retire.indexOf("SELECT statement_timestamp() AS at");
  const principalCheck = retire.indexOf("if before.binding.principal_id != expected_principal");
  const repeatCheck = retire.indexOf("if before.retired_at.is_some()");
  assert.ok(principalCheck >= 0 && repeatCheck > principalCheck && repeatCheck < sample,
    "exact principal and already-retired checks must precede the one statement clock");
  assert.match(retire, /AND principal_id = \$4 AND retired_at IS NULL/);
  assert.match(retire, /\.as_ref\(\)\s*!= Some\(&expected\)/);
});

test("read-only reconciliation keeps its one observation separate from the fresh Session database clock", async () => {
  const base = "engine/src/services/auth_service/durable_source/";
  const model = await read(`${base}reconciliation/mod.rs`);
  const schema = await read(`${base}reconciliation/schema.rs`);
  const source = await read(`${base}reconciliation/source.rs`);
  assert.match(model, /pub observed_at: UtcTimestamp/);
  assert.match(schema, /\) -> CheckResult<UtcTimestamp>/);
  assert.match(source, /observed_at: UtcTimestamp/);
  for (const [label, body] of [["report", model], ["schema", schema], ["source", source]])
    assert.doesNotMatch(body, /\bchrono\s*::|\bDateTime\s*<|\b(?:UtcTimestamp|Utc)::now\(/, label);
  assert.equal([...(model + schema + source).matchAll(/clock_timestamp\s*\(\s*\)/g)].length, 1);
  assert.match(schema, /clock_timestamp\(\) AS observed_at/);
  assert.ok(schema.includes("current_schemas(false)=ARRAY[current_schema()]::name[] AND pg_my_temp_schema()=0 AS valid"));
  const namespace = schema.indexOf('if !row.try_get::<bool, _>("valid")?');
  const observation = schema.indexOf('let observed_at = row.try_get("observed_at")?');
  const verifiedColumns = schema.indexOf("columns::verify(connection).await?");
  assert.ok(namespace >= 0 && namespace < observation && observation < verifiedColumns,
    "namespace rejection precedes the original observation decode and schema verification");
  const stages = [
    'sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")',
    "schema::verify(&mut tx, scope).await?",
    "source::read(&mut tx, scope.authority_id, observed_at).await?",
    "Registry::reconcile_snapshot(&mut tx, scope).await?",
    "tx.commit().await?",
  ].map(stage => model.indexOf(stage));
  assert.ok(stages.every((position, index) => position >= 0 && (index === 0 || position > stages[index - 1])),
    "preserve read-only setup, verified observation, source, registry and commit order");
  const projection = "CASE WHEN isfinite(expires_at) AND expires_at <= $1 THEN expires_at <= $2 END AS expired";
  const projections = [...source.matchAll(new RegExp(projection.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))];
  assert.equal(projections.length, 1);
  const remaining = source.slice(projections[0].index + projection.length);
  const fetch = remaining.search(/\.\s*fetch_all\s*\(/);
  assert.ok(fetch >= 0);
  const binds = remaining.slice(0, fetch);
  assert.equal([...binds.matchAll(/\.\s*bind\s*\(/g)].length, 2);
  assert.match(binds, new RegExp(`\\.\\s*bind\\s*\\(\\s*${ownedMax}\\s*\\)\\s*\\.\\s*bind\\s*\\(\\s*observed_at\\s*\\)\\s*$`),
    "keep MAX in original slot 1 and the one observed cutoff in original slot 2");
  assert.match(source, /try_get::<Option<bool>, _>\("expired"\)\?\s*\.ok_or\(ReconciliationError::InvalidSource\)\?/);
  assert.doesNotMatch(source, /try_get[^;]*\("expires_at"\)/);
  const auth = await read(`${base}mod.rs`);
  assert.match(auth, /pub struct DurableSession\s*\{[^}]*pub expires_at: UtcTimestamp/);
  assert.match(auth, /async fn now\(connection: &mut PgConnection\) -> Result<UtcTimestamp>/);
  assert.ok(auth.includes('sqlx::query("SELECT clock_timestamp() AS now")'));
});

test("environment report keeps its five output fields and one final native observation clock", async () => {
  const model = await read("engine/src/models/environment.rs");
  const report = model.match(/#\[derive\(([^)]*)\)\]\s*pub struct EnvironmentReport\s*\{([^}]*)\}/);
  assert.ok(report, "retain the existing plain public report");
  assert.deepEqual(report[1].split(",").map(value => value.trim()), ["Debug", "Clone", "Serialize"],
    "the report remains Serialize-only, not a new input or whole-report Eq contract");
  const fields = [...report[2].matchAll(/pub\s+(\w+)\s*:\s*([^,\n]+),/g)]
    .map(([, name, type]) => [name, type.replace(/\s/g, "")]);
  assert.deepEqual(fields, [
    ["overall_ok", "bool"], ["generated_at", "UtcTimestamp"], ["runtime_mode", "RuntimeMode"],
    ["runtime_guidance", "String"], ["checks", "Vec<EnvironmentCheckItem>"],
  ]);

  const checker = await read("engine/src/services/environment_checker.rs");
  const start = checker.indexOf("pub async fn inspect(&self) -> EnvironmentReport");
  const end = checker.indexOf("async fn detect_runtime_mode(", start);
  assert.ok(start >= 0 && end > start, "preserve inspect's direct report return type");
  const inspect = checker.slice(start, end);
  const probes = [
    "let runtime_mode = Self::detect_runtime_mode().await;",
    'let clang = Self::check_command("clang", &["--version"], "clang").await;',
    'let bpftool = Self::check_command("bpftool", &["version"], "bpftool").await;',
    'let kernel = Self::check_command("uname", &["-r"], "kernel").await;',
    'let btf = Self::check_path("kernel_btf", "/sys/kernel/btf/vmlinux").await;',
    'let bpffs = Self::check_path("bpffs", "/sys/fs/bpf").await;',
    "let bpffs_mount = Self::check_bpffs_mount().await;",
    "let btf_dump = Self::check_btf_dump().await;",
    "let autoattach = Self::check_bpftool_autoattach().await;",
    "let link_show = Self::check_bpftool_link_show().await;",
    "let runtime = Self::check_runtime_context().await;",
    "let memlock = Self::check_memlock().await;",
    "let checks = vec![",
    "let overall_ok = checks.iter().all(|check| check.ok);",
    "generated_at: UtcTimestamp::now()",
  ].map(value => inspect.indexOf(value));
  assert.ok(probes.every((position, index) => position >= 0 && (index === 0 || position > probes[index - 1])),
    "all existing probes, ordered checks and overall_ok precede the one observation sample");
  const checks = inspect.match(/let checks = vec!\[([^\]]*)\]/);
  assert.ok(checks);
  assert.deepEqual(checks[1].split(",").map(value => value.trim()).filter(Boolean), [
    "clang", "bpftool", "kernel", "runtime", "btf", "btf_dump", "bpffs", "bpffs_mount",
    "autoattach", "link_show", "memlock",
  ]);
  assert.equal([...checker.matchAll(/UtcTimestamp\s*::\s*now\s*\(/g)].length, 1);
  assert.match(inspect, /EnvironmentReport\s*\{\s*overall_ok,\s*generated_at: UtcTimestamp::now\(\),\s*runtime_mode,\s*runtime_guidance: runtime_guidance\(runtime_mode\)\.to_string\(\),\s*checks,\s*\}/);
  for (const [label, source] of [["environment model", model], ["environment checker", checker]])
    assert.doesNotMatch(source, /\bchrono\s*::|\bUtc\s*::|\bDateTime\s*</, label);

  const route = await read("engine/src/routes/helper.rs");
  assert.match(route, /pub async fn environment_report\(State\(state\): State<Arc<AppState>>\) -> Json<EnvironmentReport>\s*\{\s*Json\(state\.environment_checker\.inspect\(\)\.await\)\s*\}/);
});

test("teacher learning overview keeps its four output fields and final post-sort native clock", async () => {
  const model = await read("engine/src/models/learning.rs");
  const report = model.match(/#\[derive\(([^)]*)\)\]\s*pub struct TeacherLearningOverview\s*\{([^}]*)\}/);
  assert.ok(report, "retain the existing public overview carrier");
  assert.deepEqual(report[1].split(",").map(value => value.trim()), ["Debug", "Clone", "Serialize"],
    "this is not a report input or whole-report Eq contract");
  assert.deepEqual([...report[2].matchAll(/pub\s+(\w+)\s*:\s*([^,\n]+),/g)]
    .map(([, name, type]) => [name, type.replace(/\s/g, "")]), [
    ["generated_at", "UtcTimestamp"], ["total_labs", "u32"], ["active_students", "u32"],
    ["students", "Vec<StudentLearningOverview>"],
  ]);

  // Keep the existing report boundary independently pinned from its derived nested fields.
  const queries = await read("engine/src/services/learning_store/queries.rs");
  const aggregate = queries.match(/pub\(super\) fn teacher_overview_from_attempts<'a>\([\s\S]*?\n\}/)?.[0];
  assert.ok(aggregate, "preserve the existing aggregate entry");
  assert.match(aggregate, /attempts: impl IntoIterator<Item = &'a LabAttempt>,\s*\) -> TeacherLearningOverview/);
  const sort = aggregate.match(/students\.sort_by\(\|a, b\| \{\s*b\.last_activity_at\s*\.cmp\(&a\.last_activity_at\)\s*\.then_with\(\|\| a\.username\.cmp\(&b\.username\)\)\s*\}\);/);
  assert.ok(sort, "preserve descending activity and username tie-break order");
  const samples = [...aggregate.matchAll(/UtcTimestamp\s*::\s*now\s*\(/g)];
  assert.equal(samples.length, 1);
  assert.ok(sort.index > aggregate.indexOf("for attempt in attempts")
    && samples[0].index > sort.index + sort[0].length,
    "the original grouping and complete student sort precede the single report clock");
  assert.match(aggregate, /TeacherLearningOverview\s*\{\s*generated_at: UtcTimestamp::now\(\),\s*total_labs,\s*active_students: students\.len\(\) as u32,\s*students,\s*\}\s*\}$/);
  assert.doesNotMatch(aggregate, /\bUtc\s*::\s*now\s*\(/);

  const store = await read("engine/src/services/learning_store.rs");
  const readStart = store.indexOf("pub async fn teacher_overview(&self) -> Result<TeacherLearningOverview, String>");
  const readEnd = store.indexOf("async fn all_attempts(", readStart);
  assert.ok(readStart >= 0 && readEnd > readStart);
  assert.match(store.slice(readStart, readEnd), /let attempts = self\.all_attempts\(\)\.await\?;\s*Ok\(teacher_overview_from_attempts\(\s*attempts\.iter\(\)\.map\(Arc::as_ref\),\s*\)\)/,
    "load failure still precedes aggregation rather than producing an empty or fallback report");

  const routes = await read("engine/src/routes/learning.rs");
  const routeStart = routes.indexOf("pub async fn teacher_overview(");
  const routeEnd = routes.indexOf("pub async fn teacher_attempts(", routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart);
  const route = routes.slice(routeStart, routeEnd);
  assert.match(route, /overview\.students\.retain\(\|student\| \{\s*matches!\(\s*state\.auth_service\.role_for_username\(&student\.username\),\s*AuthRole::Student\s*\)/);
  const stages = [
    ".teacher_overview()", ".await", ".map(|mut overview|", "overview.students.retain(",
    "overview.active_students = overview.students.len() as u32;", "learning_read_response(overview)",
  ].map(value => route.indexOf(value));
  assert.ok(stages.every((position, index) => position >= 0 && (index === 0 || position > stages[index - 1])),
    "store aggregation precedes student-role filtering, filtered count and the existing response");
});

test("teacher feedback owns only its updated time at the original validation-before-storage sample", async () => {
  const model = await read("engine/src/models/learning.rs");
  const record = model.match(/#\[derive\(([^)]*)\)\]\s*pub struct LabTeacherFeedback\s*\{([^}]*)\}/);
  assert.ok(record, "preserve the existing feedback carrier");
  assert.deepEqual(record[1].split(",").map(value => value.trim()), ["Debug", "Clone", "Serialize", "Deserialize"]);
  assert.deepEqual([...record[2].matchAll(/pub\s+(\w+)\s*:\s*([^,\n]+),/g)]
    .map(([, name, type]) => [name, type.replace(/\s/g, "")]), [
    ["reviewer", "String"], ["comment", "String"], ["revision", "u32"], ["updated_at", "UtcTimestamp"],
  ]);
  assert.match(model, /pub struct LabAttempt\s*\{[^}]*#\[serde\(default\)\]\s*pub teacher_feedback: Option<LabTeacherFeedback>,\s*pub created_at: UtcTimestamp/);
  for (const field of ["last_attempt_at", "completed_at"])
    assert.match(model, new RegExp(`pub struct LabProgress\\s*\\{[^}]*pub ${field}: Option<UtcTimestamp>`, "s"), field);
  assert.match(model, /pub struct StudentLearningOverview\s*\{[^}]*pub last_activity_at: Option<UtcTimestamp>/);

  const source = await read("engine/src/services/learning_store/feedback.rs");
  const save = source.slice(source.indexOf("pub async fn save_teacher_feedback("), source.indexOf("pub(super) fn decode_feedback("));
  const samples = [...save.matchAll(/UtcTimestamp\s*::\s*now\s*\(/g)];
  assert.equal(samples.length, 1, "replace the existing feedback sample, do not add another clock");
  const stages = [
    "if sanitize_username(&request.username).is_none()", "let comment = request.comment.trim();",
    ".checked_add(1)", "updated_at: UtcTimestamp::now()", "if let Some(pool) = self.active_pool()",
    "self.ensure_schema()", '"UPDATE learning_attempts SET teacher_feedback_reviewer = $1,',
    "self.load_memory().await", "self.persist_lock.clone().lock_owned().await",
  ].map(value => save.indexOf(value));
  assert.ok(stages.every((position, index) => position >= 0 && (index === 0 || position > stages[index - 1])),
    "input and checked revision precede the original sample, schema, SQL and local lock");
  assert.doesNotMatch(source, /\bchrono\s*::|\bDateTime\s*<|\bUtc\s*::/);
  const query = save.match(/"UPDATE learning_attempts[\s\S]*?RETURNING id"/)?.[0];
  assert.equal(query?.replace(/\s+/g, " "), '"UPDATE learning_attempts SET teacher_feedback_reviewer = $1, teacher_feedback_comment = $2, teacher_feedback_revision = $3, teacher_feedback_updated_at = $4 WHERE id = $5 AND username = $6 AND teacher_feedback_revision = $7 RETURNING id"');
  const chain = save.slice(save.indexOf(query) + query.length, save.indexOf(".fetch_optional(pool)"));
  assert.deepEqual([...chain.matchAll(/\.bind\(([^\n]+)\)/g)].map(([, bind]) => bind), [
    "&feedback.reviewer", "&feedback.comment", "i64::from(feedback.revision)", "feedback.updated_at",
    "&request.attempt_id", "&request.username", "i64::from(request.expected_revision)",
  ], "only parameter four gains the model's owned timestamp type; all seven bindings stay pinned");
  assert.match(save, /if saved\.is_some\(\)\s*\{\s*return Ok\(feedback\);/);
  assert.match(save, /return Err\(if exists\.is_some\(\) \{ Conflict \} else \{ NotFound \}\);/);
  assert.match(save, /if revision != request\.expected_revision\s*\{\s*return Err\(Conflict\);/);
  assert.match(save, /Some\(feedback\.clone\(\)\)/);
  const store = await read("engine/src/services/learning_store.rs");
  assert.match(store, /created_at: UtcTimestamp::now\(\)/, "the original attempt write clock stays separate");
});

test("learning attempts and derived activity own time without moving clocks or changing insert bindings", async () => {
  const store = await read("engine/src/services/learning_store.rs");
  const record = store.slice(store.indexOf("pub async fn record_run("), store.indexOf("pub async fn attempts_for_user("));
  assert.equal([...record.matchAll(/UtcTimestamp\s*::\s*now\s*\(/g)].length, 1);
  const stages = [
    "let username = sanitize_username(username)", "find_lab(outcome.lab_id)", "let assessment = assess_lab_run(",
    "let attempt = LabAttempt", "source_sha256:", "created_at: UtcTimestamp::now()",
    "if let Some(pool) = self.active_pool()", "self.ensure_schema()", '"INSERT INTO learning_attempts',
    "self.load_memory().await?;", "self.persist_lock.clone().lock_owned().await",
  ].map(value => record.indexOf(value));
  assert.ok(stages.every((position, index) => position >= 0 && (index === 0 || position > stages[index - 1])));
  const insert = record.slice(record.indexOf('"INSERT INTO learning_attempts'), record.indexOf(".execute(pool)"));
  assert.match(insert, /VALUES \(\$1, \$2, \$3, \$4, \$5, \$6, \$7, \$8, \$9, \$10, \$11, \$12, \$13\)/);
  assert.deepEqual([...insert.matchAll(/\.bind\(([^\n]+)\)/g)].map(([, value]) => value), [
    "&attempt.id", "&attempt.username", "&attempt.lab_id", "&attempt.template_id", "&attempt.source",
    "&attempt.source_sha256", "attempt.run_success", "&attempt.stage", "attempt.attach_expected",
    "attempt.attach_verified", "attempt.completed", "feedback", "attempt.created_at",
  ]);
  assert.match(record, /Ok\(_\) => return Ok\(attempt\)/, "SQL success returns the unquantized native sample");
  assert.match(record, /Err\(error\) => self\.disable_db\(/, "preserve the original write policy, not a new fallback");
  const queries = await read("engine/src/services/learning_store/queries.rs");
  assert.match(queries, /completed_at: Option<UtcTimestamp>/);
  assert.match(queries, /last_activity_at: Option<UtcTimestamp>/);
  assert.match(queries, /\|latest\| attempt\.created_at > latest\.created_at/);
  assert.match(queries, /\|time\| time\.min\(attempt\.created_at\)/);
  assert.match(queries, /\|time\| time\.max\(attempt\.created_at\)/);
  assert.match(queries, /last_attempt_at: self\.latest\.map\(\|row\| row\.created_at\)/);
  assert.equal([...queries.matchAll(/UtcTimestamp\s*::\s*now\s*\(/g)].length, 1,
    "the report's existing post-sort clock is not a projection clock");
  assert.doesNotMatch(queries, /unix_seconds|timestamp_micros|signed_duration_since|to_utc_string|to_rfc3339/);
  for (const [label, source] of [
    ["model", await read("engine/src/models/learning.rs")], ["queries", queries],
    ["store", store.split("#[cfg(test)]\nmod tests")[0]],
    ["single read", await read("engine/src/services/learning_store/attempt.rs")],
  ]) assert.doesNotMatch(source, /\bchrono\s*::|\bDateTime\s*<|\bUtc\s*::/, label);
});
