import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = file => readFile(new URL(`../../${file}`, import.meta.url), "utf8");

test("Classroom invitation time is an owned output-only carrier, not a new input contract", async () => {
  const model = await read("engine/src/models/classroom.rs");
  assert.match(model, /#\[derive\(Clone, Serialize\)\]\s*pub struct ClassroomInvitationView\s*\{[^}]*pub expires_at: UtcTimestamp/);
  assert.doesNotMatch(model, /chrono::|DateTime\s*</);
  assert.match(model, /#\[serde\(flatten\)\]\s*pub invitation: ClassroomInvitationView/);
  assert.match(model, /pub invitations: Vec<ClassroomInvitationView>/);
});

test("Classroom keeps its three original native samples and exact ten-minute lifetime", async () => {
  const source = await read("engine/src/services/classroom.rs");
  const production = source.slice(0, source.indexOf("#[cfg(test)]"));
  assert.equal([...production.matchAll(/UtcTimestamp::now\(\)/g)].length, 3);
  assert.match(production, /pub const INVITATION_TTL_SECONDS: i64 = 600;/);
  assert.match(production, /expires_at: now \+ TimestampSpan::seconds\(INVITATION_TTL_SECONDS\)/);
  const issue = production.slice(production.indexOf("pub fn issue("), production.indexOf("pub fn inventory("));
  assert.ok(issue.indexOf(".lock()") < issue.indexOf("let now = UtcTimestamp::now()"));
  assert.match(issue, /retain\(\|_, invitation\| invitation\.expires_at > now\)/);
  assert.equal([...production.matchAll(/retain\(\|_, invitation\| invitation\.expires_at > UtcTimestamp::now\(\)\)/g)].length, 2,
    "inventory and redeem retain the original per-entry native sample, not a hoisted clock");
  assert.doesNotMatch(production, /chrono::|DateTime\s*<|std::env::set_var|SystemTime|tokio::time/);
});

test("Classroom migration preserves capacity, tie sorting and consume-before-registration boundary", async () => {
  const source = await read("engine/src/services/classroom.rs");
  assert.match(source, /const MAX_INVITATIONS: usize = 256;/);
  assert.match(source, /\.cmp\(&b\.expires_at\)\s*\.then\(a\.invite_id\.cmp\(&b\.invite_id\)\)/);
  assert.match(source, /HashMap<\[u8; 32\], ClassroomInvitationView>/);
  assert.match(source, /invitations\.remove\(&hash\);\s*Ok\(username\)/);
  const routes = await read("engine/src/routes/classroom.rs");
  assert.ok(routes.indexOf(".redeem(") < routes.indexOf(".register("));
  const ci = await read(".github/workflows/ci.yml");
  assert.ok(ci.includes("postgres_cancelled_classroom_join_never_reopens_its_consumed_invitation"));
});
