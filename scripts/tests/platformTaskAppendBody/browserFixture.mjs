import assert from "node:assert/strict";
import { setup as bodySetup, published as bodyPublished, saved as bodySaved } from "../platformTaskBody/browserFixture.mjs";
import { entry, content, page } from "../platformTasks/data.mjs";
import { SESSION, INDEX, TASK, active, failed } from "../platformTaskBody/browserFixture.mjs";
export { waitFor, SESSION, INDEX, TASK, active, invalid, conflict, failed } from "../platformTaskBody/browserFixture.mjs";

// Original thirteen-asset HTTP MOCK and unchanged body-write allowlist. No SQL,
// real account, persisted Artifact/file, TLS or server COMMIT is established here.
export function snapshot(count = 2, status = "draft") {
  return content(entry(10, { payload_items: count, status }), Array.from({ length: count },
    (_, index) => `Original prefix ${index}\r\n保留原文 😀\r\n`));
}
export const counts = { fixtures: 0, posts: 0, puts: 0, reads: 0 };
export function standard(record, f, original = f.original) {
  if (record.path === SESSION) return f.respond(record, 200, active);
  if (record.path === INDEX) return f.respond(record, 200, page([entry(10, { payload_items: original.contents.length, status: original.task.status })]));
  if (record.method === "GET" && record.path === `${TASK}${original.task.reference.task_id}`) return f.respond(record, 200, original);
  if (record.method === "POST" && record.path === f.publication) return f.respond(record, 201, bodyPublished(record, original));
  if (record.method === "PUT" && record.path === f.replacement) return f.respond(record, 200, bodySaved(record, original));
  return f.respond(record, 404, failed);
}
export async function setup(browser, options = {}) {
  const { count = 2, status = "draft", original = snapshot(count, status), ...rest } = options;
  const f = await bodySetup(browser, { capability: "enabled", api: standard, ...rest });
  f.original = original; f.publication = `${TASK}${original.task.reference.task_id}/text-artifacts`;
  f.replacement = `${TASK}${original.task.reference.task_id}/content`;
  f.published = record => bodyPublished(record, original); f.saved = record => bodySaved(record, original);
  counts.fixtures++;
  return { ...f, async safe() {
    await f.safe();
    for (const record of f.api()) {
      assert.ok((record.method === "GET" && [SESSION, `${INDEX}?limit=20`, `${TASK}${original.task.reference.task_id}`].includes(record.url))
        || (record.method === "POST" && record.url === f.publication)
        || (record.method === "PUT" && record.url === f.replacement), "no other API target or write is permitted");
      assert.equal(record.headers["x-cyanrex-platform-request"], "1");
      assert.equal(record.headers["sec-fetch-mode"], "same-origin"); assert.equal(record.headers["sec-fetch-site"], "same-origin");
      if (record.method !== "GET") {
        assert.equal(record.headers.origin, f.origin); assert.equal(record.headers["content-type"], "application/json");
      }
    }
    assert.ok(f.records.every(record => record.method === "GET" || record.url === f.publication || record.url === f.replacement));
  }, async close() {
    counts.posts += f.posts().length; counts.puts += f.puts().length;
    counts.reads += f.api().filter(record => record.method === "GET").length; await f.close();
  } };
}
