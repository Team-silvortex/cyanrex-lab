import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { deliveryLabels } from "../../engine/src/bin/cyanrex-platform/session_ui/delivery.js";
import { allocations, artifactResponse, baseline, clone, item, reference, taskResponse, uuid }
  from "../../frontend/tests/helpers/taskContentSaveFixtures.mjs";
import { encodeTextHandoff } from "../../engine/src/bin/cyanrex-platform/session_ui/task-save/taskTextHandoff.js";
import { prepareDelivery, readCheck, compareReceipt, fingerprint, readCopy, sameTarget }
  from "../../engine/src/bin/cyanrex-platform/session_ui/delivery-contract.js";
import { platformRequest } from "../../engine/src/bin/cyanrex-platform/session_ui/request.js";

const origin = "https://127.0.0.1:45123";
const slot = allocations(1)[0];
const file = raw => new Blob([raw]);
const selected = item({ text: "Only this\r\n笔记 🐲\n", filename: "交付.txt" });
function target(texts = []) {
  const payload = texts.map((text, i) => ({ kind: "text", filename: "old.txt", language: "plaintext",
    artifact: reference({ artifact_id: uuid(300 + i), revision_id: uuid(700 + i) }, text) }));
  return { schema_version: 1, ...baseline(payload), contents: payload.map((p, i) => ({ artifact: p.artifact, text: texts[i] })) };
}
const prepare = async (snapshot, allocation = slot) =>
  prepareDelivery(snapshot, await readCopy(file(await encodeTextHandoff(3, selected))), allocation, origin, 12);
const receipt = (task, hash) => ({ schema_version: 1, reference: task.reference, owner: task.owner, revision: 6, fingerprint: hash });

test("delivery fingerprints match Rust's ordered UTF-8 receipt including inert Unicode names and both fresh identifiers", async () => {
  const id = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
  const task = { reference: { workspace: { authority_id: id(1), workspace_id: id(2) }, task_id: id(5) },
    owner: { principal_id: id(6) }, title: "Document" };
  const payload = [{ filename: "old.txt", language: "plaintext", artifact: { artifact_id: id(3), revision_id: id(4), sha256: "a".repeat(64) } },
    { filename: "笔记 🐲.md", language: "markdown", artifact: { artifact_id: id(7), revision_id: id(8), sha256: "b".repeat(64) } }];
  assert.equal(await fingerprint(task, 2, payload), "6417cdaed4cd6d4e3f7ea87c9cf9ce1d6c0cfeb274c9cd743c088e7d0c93f6b2");
});

test("empty and populated drafts publish one tail once and match a receipt even after a later edit", async () => {
  for (const texts of [[], ["old\r\n", "🐲"]]) {
    const snapshot = target(texts), review = await prepare(snapshot);
    const { plan, guard, check } = review;
    assert.equal(review.copy.revision, 3);
    assert.equal(await sameTarget(JSON.stringify(snapshot), snapshot), true);
    const first = plan.next(guard);
    assert.equal(first.kind, "publish");
    assert.equal(first.body.text, selected.text);
    assert.deepEqual(first.body.expected, { task: snapshot.task, manifest: snapshot.manifest });
    assert.throws(() => plan.next(guard));
    assert.ok(plan.confirm(first, artifactResponse({ body: { ...first.body, title: snapshot.task.title } }), guard));
    const second = plan.next(guard);
    assert.equal(second.kind, "replace");
    assert.deepEqual(second.body.manifest.payload.slice(0, -1), snapshot.manifest.payload);
    assert.equal(second.body.manifest.title, snapshot.task.title);
    const reply = taskResponse(second, snapshot);
    assert.ok(plan.confirm(second, reply, guard));
    assert.equal(plan.next(guard), null);
    const later = clone(snapshot);
    later.task.revision = 9;
    assert.equal(await sameTarget(JSON.stringify(later), snapshot), false);
    const saved = await readCheck(file(check), later.task, origin);
    assert.equal(saved.revision, reply.task.revision);
    assert.equal(saved.fingerprint, await fingerprint(reply.task, 6, reply.manifest.payload));
    const evidence = receipt(snapshot.task, saved.fingerprint);
    assert.equal(compareReceipt(JSON.stringify(evidence), saved), "matched");
    for (const fingerprint of [null, "f".repeat(64)]) {
      assert.equal(compareReceipt(JSON.stringify({ ...evidence, fingerprint }), saved), "conflict");
    }
    for (const value of [snapshot.task.title, "old.txt", "Only this", "交付", slot.artifact_id, slot.revision_id, "cookie", "password"]) {
      assert.ok(!check.includes(value));
    }
    const different = await prepare(snapshot, allocations(2)[1]);
    assert.equal(compareReceipt(JSON.stringify(evidence), await readCheck(file(different.check), snapshot.task, origin)), "conflict");
  }
});

test("check files carry no authority and never set the route or accept changed identities", async () => {
  const snapshot = target(), { check } = await prepare(snapshot);
  for (const change of [t => { t.owner.principal_id = uuid(8); }, t => { t.reference.task_id = uuid(9); },
    t => { t.reference.workspace.workspace_id = uuid(10); }, t => { t.reference.workspace.authority_id = uuid(11); }]) {
    const task = clone(snapshot.task); change(task);
    await assert.rejects(readCheck(file(check), task, origin));
  }
  await assert.rejects(readCheck(file(check), snapshot.task, origin + "0"));
  for (const raw of [check + "\n", check.replace('"revision":6', '"revision":7'), "\uFEFF" + check,
    check.replace("{", '{"url":"https://example.invalid",'), new Uint8Array([255]), "{}"]) {
    await assert.rejects(readCheck(file(raw), snapshot.task, origin));
  }
  const saved = await readCheck(file(check), snapshot.task, origin);
  const valid = receipt(snapshot.task, saved.fingerprint);
  for (const fields of [{ owner: {} }, { revision: 7 }, { reference: { ...valid.reference, task_id: uuid(99) } },
    { fingerprint: "" }, { fingerprint: "f".repeat(65) }, { extra: "secret" }, { schema_version: 2 }]) {
    assert.throws(() => compareReceipt(JSON.stringify({ ...valid, ...fields }), saved));
  }
  assert.throws(() => compareReceipt(JSON.stringify(valid).replace("{", '{"revision":6,'), saved));
});

test("delivery limits file reads and refuses malformed text or exhausted targets before any write", async () => {
  const snapshot = target();
  const large = { size: 2 * 1024 * 1024 + 1, arrayBuffer() { assert.fail("must check before reading"); } };
  await assert.rejects(readCopy(large));
  await assert.rejects(readCheck(large, snapshot.task, origin));
  await assert.rejects(readCopy(file(new Uint8Array([255]))));
  await assert.rejects(readCopy(file(JSON.stringify(snapshot))));
  await assert.rejects(prepare(target(Array(32).fill("note"))));
  snapshot.task.revision = Number.MAX_SAFE_INTEGER;
  await assert.rejects(prepare(snapshot));
  snapshot.task.revision = 3; snapshot.task.status = "ready";
  await assert.rejects(prepare(snapshot));
});

test("the receipt path accepts only bodyless GETs for positive canonical successor revisions", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    calls.push([path, init.method]);
    return new Response("{}", { headers: { "content-type": "application/json" } });
  });
  const root = "/platform/v1/tasks/" + uuid(3) + "/delivery-receipts/";
  await platformRequest(root + "2", "GET");
  for (const value of ["1", "0", "-1", "2?copy", "2/", "02", "2.0", "2\n", "%32", "9007199254740992"]) {
    await assert.rejects(platformRequest(root + value, "GET"));
  }
  await assert.rejects(platformRequest(root + "2", "GET", { body: "{}" }));
  await assert.rejects(platformRequest(root + "2", "POST", { body: "{}" }));
  assert.deepEqual(calls, [[root + "2", "GET"]]);
});

test("the lazy delivery dialog and all receipt outcomes have complete localized labels", async () => {
  const html = await readFile(new URL("../../engine/src/bin/cyanrex-platform/session_ui/index.html", import.meta.url), "utf8");
  const keys = [...html.matchAll(/data-delivery-label="(\w+)"/g)].map(match => match[1]);
  assert.ok(keys.includes("deliverySend") && keys.includes("deliveryNote"));
  const locales = ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"];
  assert.deepEqual(Object.keys(deliveryLabels), locales);
  for (const name of [...keys, "deliveryMatched", "deliverySaved", "deliveryOther", "deliveryUnknown", "deliveryInvalid"])
    assert.ok(deliveryLabels.en[name]?.trim(), name);
  for (const locale of locales) {
    const translated = deliveryLabels[locale];
    assert.deepEqual(Object.keys(translated), Object.keys(deliveryLabels.en));
    for (const [key, english] of Object.entries(deliveryLabels.en)) {
      assert.ok(translated[key]?.trim(), key);
      assert.deepEqual(translated[key].match(/\{\w+\}/g), english.match(/\{\w+\}/g), key);
    }
  }
});
