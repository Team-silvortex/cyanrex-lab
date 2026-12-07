import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../../${path}`, import.meta.url), "utf8");
const maximum = /\.\s*bind\s*\(\s*UtcTimestamp\s*::\s*MAX\s*\)/g;
function assertSelectBound(source, slot, label, expected) {
  const calls = [...source.matchAll(new RegExp(`select_attempts\\(\\s*${slot}\\s*\\)`, "g"))];
  assert.equal(calls.length, 1, `${label}: one shared selected-row projection`);
  const remaining = source.slice(calls[0].index + calls[0][0].length);
  const fetch = remaining.search(/\.\s*fetch_(?:one|optional|all)\s*\(/);
  assert.ok(fetch >= 0, `${label}: the selected query executes`);
  const chain = remaining.slice(0, fetch);
  const binds = [...chain.matchAll(/\.\s*bind\s*\(/g)];
  const maxima = [...chain.matchAll(maximum)];
  assert.equal(binds.length, slot, `${label}: preserve selectors and append only the safe maximum`);
  assert.equal(maxima.length, 1, `${label}: one equivalent owned maximum`);
  assert.equal(binds.findIndex(bind => bind.index === maxima[0].index) + 1, slot,
    `${label}: maximum stays after the original selector/limit parameters`);
  assert.deepEqual([...chain.matchAll(/\.bind\(([^\n]+)\)/g)].map(([, value]) => value), expected,
    `${label}: preserve every selector, owner and original limit binding`);
}
function between(source, start, end) {
  const first = source.indexOf(start), last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `retain ${start} before ${end}`);
  return source.slice(first, last);
}

test("learning SQL read chains share safe projections and propagate every selected decode failure", async () => {
  const store = await read("engine/src/services/learning_store.rs");
  assert.match(store, /mod decoding;/, "introduce the private selected-row decoding boundary");
  assert.doesNotMatch(store, /\nfn decode_attempt\(/);
  const selected = between(store, "async fn attempts_for_user_with_limit(", "pub async fn progress_for_user(");
  assertSelectBound(selected, 3, "owner plus original limit", ["&username", "limit as i64", "UtcTimestamp::MAX"]);
  assertSelectBound(selected, 2, "all selected owner rows", ["&username", "UtcTimestamp::MAX"]);
  assert.match(selected, /ORDER BY learning_attempts\.created_at DESC LIMIT \$2/);
  assert.match(selected, /ORDER BY learning_attempts\.created_at DESC/);
  assert.match(selected, /\.map\(decode_attempt\)\s*\.collect::<Result<Vec<_>, _>>\(\)/);
  const all = between(store, "async fn all_attempts(", "fn active_pool(");
  assertSelectBound(all, 1, "all selected rows", ["UtcTimestamp::MAX"]);
  assert.match(all, /ORDER BY learning_attempts\.created_at DESC/);
  assert.match(all, /\.map\(decode_attempt\)/);
  assert.match(all, /\.collect::<Result<Vec<_>, _>>\(\)/);
  assert.match(all, /\.map\(Arc::new\)/);
  const single = await read("engine/src/services/learning_store/attempt.rs");
  assertSelectBound(single, 3, "one exact owner and attempt", ["&username", "attempt_id", "UtcTimestamp::MAX"]);
  assert.match(single, /WHERE username = \$1 AND id = \$2/);
  assert.match(single, /\.and_then\(\|row\| row\.map\(decode_attempt\)\.transpose\(\)\)/);
  const progress = between(store, "pub async fn progress_for_user(", "pub async fn teacher_overview(");
  assert.match(progress, /progress_from_attempts\(\s*&self\.attempts_for_user\(username\)\.await\?/);
  const overview = between(store, "pub async fn teacher_overview(", "async fn all_attempts(");
  assert.match(overview, /let attempts = self\.all_attempts\(\)\.await\?;/);
  assert.match(overview, /Ok\(teacher_overview_from_attempts\(/);
  for (const [label, body] of [["owner", selected], ["all", all], ["single", single]]) {
    assert.doesNotMatch(body, /SELECT \*|\.filter_map\(|\.unwrap_or_default\(|\.or_else\(|disable_db\(|db_disabled|catch_unwind/, label);
    const sqlRead = between(body, "if let Some(pool) = self.active_pool()", "self.load_memory()");
    assert.match(sqlRead, /return\b/);
    assert.doesNotMatch(sqlRead, /load_memory|persist_and_publish/, `${label}: no failed SQL local fallback`);
  }
});

test("learning projection keeps both SQL time guards before fallible decoding without hiding rows", async () => {
  const decoding = await read("engine/src/services/learning_store/decoding.rs");
  assert.match(decoding, /pub\(super\) fn select_attempts\(max_parameter: u8\) -> String/);
  const sql = decoding.match(/"(SELECT[\s\S]*?)"/)?.[1];
  assert.ok(sql, "the shared helper has an explicit SELECT projection");
  assert.match(sql, /FROM learning_attempts\s*$/);
  assert.doesNotMatch(sql, /SELECT\s+\*|\bWHERE\b|\bLIMIT\b|\bORDER BY\b/);
  for (const field of ["created_at", "teacher_feedback_updated_at"]) {
    const column = `(?:learning_attempts\\.)?${field}`;
    assert.match(sql, new RegExp(`CASE WHEN isfinite\\(${column}\\) AND ${column} <= \\$\\{max_parameter\\}\\s+THEN ${column} END AS ${field}`), field);
  }
  assert.match(decoding, /fn decode_attempt\([^)]*PgRow\) -> Result<LabAttempt, String>/);
  assert.match(decoding, /"invalid learning record"/);
  assert.match(decoding, /decode_feedback\(&row\)\?/);
  for (const field of ["id", "username", "lab_id", "template_id", "source", "source_sha256", "run_success", "stage",
    "attach_expected", "attach_verified", "completed", "feedback", "created_at"])
    assert.match(decoding, new RegExp(`row\\.try_get(?:\\s*::\\s*<[^;]+?>)?\\(\\s*"${field}"\\s*\\)\\?`), field);
  assert.doesNotMatch(decoding, /\.get\s*(?:::|\()|\.ok\(\)|filter_map|unwrap_or_default|catch_unwind|disable_db|db_disabled|format!\([^)]*(?:error|err)\b/);
  assert.doesNotMatch(decoding, /\b(?:UtcTimestamp|Utc)::now\(|\bUtcTimestamp\b/);
});

test("learning feedback keeps revision zero separate from corrupt present feedback", async () => {
  const feedback = await read("engine/src/services/learning_store/feedback.rs");
  const decode = feedback.slice(feedback.indexOf("pub(super) fn decode_feedback("));
  assert.match(decode, /-> Result<Option<LabTeacherFeedback>, sqlx::Error>/);
  assert.match(decode, /let revision: i64 = row\.try_get\("teacher_feedback_revision"\)\?;/);
  const absent = decode.match(/if revision == 0\s*\{\s*return Ok\(None\);\s*\}/);
  assert.ok(absent, "zero revision remains the legitimate legacy absence");
  assert.ok(decode.indexOf("u32::try_from(revision)") > absent.index + absent[0].length);
  for (const field of ["teacher_feedback_reviewer", "teacher_feedback_comment", "teacher_feedback_updated_at"]) {
    const selected = decode.match(new RegExp(`row\\.try_get(?:\\s*::\\s*<[^;]+?>)?\\(\\s*"${field}"\\s*\\)\\?`));
    assert.ok(selected && selected.index > absent.index + absent[0].length, field);
  }
  assert.doesNotMatch(decode, /\.get\s*(?:::|\()|try_get\s*::\s*<\s*Option|\.ok\(\)|unwrap_or_default|catch_unwind/);
  assert.match(decode, /Ok\(Some\(LabTeacherFeedback\s*\{/);
  const model = await read("engine/src/models/learning.rs");
  assert.match(model, /pub struct LabAttempt\s*\{[^}]*pub created_at: UtcTimestamp/);
  assert.match(model, /pub struct LabTeacherFeedback\s*\{[^}]*pub updated_at: UtcTimestamp/);
  // The two original write samples remain separate; guarded Result reads do not sample time.
  assert.match(feedback, /updated_at: UtcTimestamp::now\(\)/);
  const store = await read("engine/src/services/learning_store.rs");
  assert.match(store, /created_at: UtcTimestamp::now\(\)/);
});
