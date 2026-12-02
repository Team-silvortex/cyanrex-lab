import { setup as bodySetup, published as bodyPublished, saved as bodySaved } from "../platformTaskBody/browserFixture.mjs";
import { entry, content, page } from "../platformTasks/data.mjs";
export { waitFor, SESSION, LOGOUT, INDEX, TASK, active, invalid, conflict, failed } from "../platformTaskBody/browserFixture.mjs";
import { SESSION, INDEX, TASK, active, failed } from "../platformTaskBody/browserFixture.mjs";

// Reuse the unchanged thirteen-asset body mock and its original write allowlist.
// Every API reply is synthetic: no SQL, server COMMIT, TLS, account or real Artifact runs.
export const original = content(entry(10, { payload_items: 0 }), []);
export const publication = `${TASK}${original.task.reference.task_id}/text-artifacts`;
export const replacement = `${TASK}${original.task.reference.task_id}/content`;
export const published = record => bodyPublished(record, original);
export const saved = record => bodySaved(record, original);
export const counts = { fixtures: 0, posts: 0, puts: 0, reads: 0 };
export function standard(record, f) {
  if (record.path === SESSION) return f.respond(record, 200, active);
  if (record.path === INDEX) return f.respond(record, 200, page([entry(10, { payload_items: 0 })]));
  if (record.method === "GET" && record.path === `${TASK}${original.task.reference.task_id}`)
    return f.respond(record, 200, original);
  if (record.method === "POST" && record.path === publication) return f.respond(record, 201, published(record));
  if (record.method === "PUT" && record.path === replacement) return f.respond(record, 200, saved(record));
  return f.respond(record, 404, failed);
}
export async function setup(browser, options = {}) {
  const f = await bodySetup(browser, { capability: "enabled", ...options });
  counts.fixtures++;
  return { ...f, async safe() {
    await f.safe();
    for (const record of f.api()) {
      assert.ok((record.method === "GET" && ((record.path === SESSION && record.url === SESSION)
        || (record.path === INDEX && record.url === `${INDEX}?limit=20`)
        || record.url === `${TASK}${original.task.reference.task_id}`))
        || (record.method === "POST" && record.url === publication)
        || (record.method === "PUT" && record.url === replacement), "first-body profile has no other API capability");
      assert.equal(record.headers["x-cyanrex-platform-request"], "1");
      assert.equal(record.headers["sec-fetch-mode"], "same-origin"); assert.equal(record.headers["sec-fetch-site"], "same-origin");
      if (record.method !== "GET") {
        assert.equal(record.headers.origin, f.origin); assert.equal(record.headers["content-type"], "application/json");
      }
    }
    assert.ok(f.records.every(record => record.method === "GET" || record.url === publication || record.url === replacement));
  }, async close() {
    counts.posts += f.posts().length; counts.puts += f.puts().length;
    counts.reads += f.api().filter(record => record.method === "GET").length;
    await f.close();
  } };
}
import assert from "node:assert/strict";
