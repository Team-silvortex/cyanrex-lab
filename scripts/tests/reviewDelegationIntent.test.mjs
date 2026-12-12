import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("delegation remains an inert model without clock, storage or authority dispatch", async () => {
  const model = await read("engine/src/models/collaboration/review_delegation.rs");
  assert.match(model, /pub struct TaskReviewDelegationIntent/);
  for (const field of ["schema_version", "task", "task_revision", "owner", "reviewer", "targets", "policy", "validity"])
    assert.doesNotMatch(model, new RegExp(`pub\\s+${field}\\s*:`), field);
  assert.doesNotMatch(model, /chrono::|sqlx|reqwest|tokio::|std::(?:fs|net)|UtcTimestamp::now|SystemTime|Uuid::new/);
  assert.doesNotMatch(model, /serde_json::Value|from_value|pub\s+(?:async\s+)?fn\s+(?:issue|revoke|authorize|accept|read|write)\b/);
  assert.match(model, /bytes\.len\(\) > MAX_REVIEW_DELEGATION_JSON_BYTES/);
  assert.match(model, /next_element_seed\(RejectExtra\)/);
});

test("existing private Review and Task acceptance boundaries remain unchanged", async () => {
  const commands = await read("engine/src/services/auth_service/durable_source/review_commands.rs");
  assert.match(commands, /\.read_in_transaction\(tx, reference, owner\)/);
  assert.match(commands, /let owner = context\.owner;/);
  assert.doesNotMatch(commands, /TaskReviewDelegationIntent|ReviewParticipantRef/);
  const work = await read("engine/src/models/collaboration/work.rs");
  assert.doesNotMatch(work, /\bAccepted\b|\bCompleted\b|ReviewDelegation/);
});

test("both delegation guides are navigable and declare no active sharing or acceptance", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const guide = await read(`docs/${locale}/review-delegation-intent.md`);
    const index = await read(`docs/${locale}/reference-index.md`);
    const network = await read(`docs/${locale}/current-capability-network.md`);
    assert.match(index, /\(review-delegation-intent\.md\)/);
    assert.match(network, /\(review-delegation-intent\.md\)/);
    for (const text of ["/issues/6", "TaskReviewDelegationIntent", "describes_task_snapshot", "WK07", "WK08"])
      assert.ok(guide.includes(text), `${locale}: ${text}`);
    assert.match(guide, /not an issued grant|不是已签发授权/);
    assert.match(guide, /PostgreSQL/);
  }
});
