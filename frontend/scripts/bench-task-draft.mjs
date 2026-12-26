// Run with Node 22.23+ or 24. Measure local draft operations outside React and Monaco.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { performance } from "node:perf_hooks";

const draftUrl = new URL("../src/features/tasks/taskDraft.ts", import.meta.url);
const resolver = registerHooks({ resolve(name, context, next) {
  if (context.parentURL === draftUrl.href && name === "./taskPayloadLanguage") {
    return next(new URL("./taskPayloadLanguage.ts", draftUrl).href, context);
  }
  return next(name, context);
} });
const api = await import(draftUrl.href).finally(() => resolver.deregister());
const warmup = 10, samples = 51;

function fixture(items) {
  const payload = Array.from({ length: items }, (_, i) => ({
    ...api.createTextPayloadItem("text_" + i), text: i ? "x".repeat(256 * 1024) : "",
  }));
  const bytes = new TextEncoder().encode(JSON.stringify({ ...api.createTaskDraft(), payload }));
  return bytes;
}

function measure(encoded, operation) {
  const times = [];
  const original = api.parseTaskDraft(encoded);
  let current = original, previous = original;
  const title = operation === "title";
  const snapshot = operation === "firstSnapshot" || operation === "repeatSnapshot";
  for (let i = 0; i < warmup + samples; i++) {
    const value = String(i);
    // Freshly parsed items have no cached portable size. Exclude the import itself.
    if (operation === "firstSnapshot") current = api.parseTaskDraft(encoded);
    previous = current;
    const start = performance.now();
    if (snapshot) current = api.snapshotTaskDraft(current);
    else if (title) current = api.updateTaskTitle(current, value);
    else current = api.updatePayloadItem(current, "text_0", i + 1, { text: value });
    const elapsed = performance.now() - start;
    if (i >= warmup) times.push(elapsed);
    if (snapshot) assert.ok(current.payload.every((item, index) => item === previous.payload[index]));
    else assert.equal(title ? current.title : current.payload[0].text, value);
  }
  assert.equal(current.payload[0].revision, operation === "firstText" ? 1 + warmup + samples : 1);
  if (snapshot) assert.deepEqual(current, original);
  else assert.deepEqual(current.payload.slice(1), original.payload.slice(1));
  times.sort((a, b) => a - b);
  const percentile = p => Number(times[Math.ceil(samples * p) - 1].toFixed(4));
  return { operation, p50Ms: percentile(0.5), p95Ms: percentile(0.95),
    reusedItems: current.payload.filter((item, index) => item === previous.payload[index]).length };
}

const results = [];
for (const items of [1, 32]) {
  const encoded = fixture(items);
  for (const operation of ["title", "firstText", "firstSnapshot", "repeatSnapshot"]) {
    results.push({ items, bytes: encoded.byteLength, ...measure(encoded, operation) });
  }
}
console.log(JSON.stringify({ node: process.version, warmup, samples, results }, null, 2));
