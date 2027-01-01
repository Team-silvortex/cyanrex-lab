import test from "node:test";
import assert from "node:assert/strict";
import { withPayloadImports } from "./helpers/taskPayloadFixtures.mjs";

const { previewKind, readExcerpt, inspectImage, encodeCover, decodeCover, MAX_PREVIEW_BYTES, MAX_IMAGE_BYTES } =
  await withPayloadImports(() => import("../src/features/files/preview.ts"));
const { createOperation } = await import("../src/features/files/operation.ts");

const MiB = 1024 ** 2;
const signal = new AbortController().signal;

test("the real local file controls the preview path, not the imported label", () => {
  assert.equal(MAX_IMAGE_BYTES, 4 * MiB);
  assert.equal(MAX_PREVIEW_BYTES, 512 * 1024);
  for (const [name, size, kind] of [
    ["x.jpg", MiB * 4, "image"], ["x.PNG", MiB * 4 + 1, "none"], ["x.svg", 12, "none"],
    ["x.pdf", 123, "none"], ["x.md", 20, "text"], ["x.html", 111, "none"],
    ["notes.MARKDOWN", 33, "text"], ["notes.mdown", 64 * MiB, "text"], ["notes.mdown", 64 * MiB + 1, "none"],
    ["notes.markdown.html", 21, "none"],
    ["x.csv", 64 * MiB, "text"], ["x.txt", 64 * MiB + 1, "none"], ["x.mp4", 2 ** 34, "none"],
    ["x.jpg", undefined, "none"], ["x.jpg", 0, "none"], ["x.txt", 0.2, "none"],
  ]) assert.equal(previewKind({ name, size }), kind);
});

test("a manual text excerpt reads at most one bounded prefix and stops on a valid UTF-8 boundary", async () => {
  const limit = MAX_PREVIEW_BYTES;
  const big = Buffer.from("a".repeat(limit - 1) + "界" + "private-tail");
  const f = new File([big], "notes.md");
  let count = 0;
  const tracked = { name: f.name, size: f.size, slice(start, end) {
    count++;
    assert.deepEqual([start, end], [0, limit]);
    return f.slice(start, end);
  } };
  assert.deepEqual(await readExcerpt(tracked, signal), { text: "a".repeat(limit - 1), partial: true });
  assert.equal(count, 1);
  assert.deepEqual(await readExcerpt(new File(["<b>Hello</b>"], "notes.txt"), signal),
    { text: "<b>Hello</b>", partial: false });
  for (const data of [Buffer.from([255]), "a\0b", Buffer.from([0xe7, 0x95])]) {
    await assert.rejects(readExcerpt(new File([data], "notes.txt"), signal), { message: "preview" });
  }
  await assert.rejects(readExcerpt({ ...tracked, size: 64 * MiB + 1 }, signal), { message: "preview" });
  assert.equal(count, 1);
});

test("raster header checks bound local decoding before any canvas allocation", () => {
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
    0, 0, 2, 0, 0, 0, 0, 90, 8, 6, 0, 0, 0]);
  const jpeg = Uint8Array.from([255, 216, 255, 224, 0, 4, 0, 0, 255, 194, 0, 11, 8, 1, 0, 0, 60, 1, 1, 17, 0]);
  assert.equal(inspectImage(png), "image/png");
  assert.equal(inspectImage(jpeg), "image/jpeg");
  for (const data of [png.slice(0, 20), png.with(17, 1), png.with(18, 0), png.with(22, 35),
    png.with(18, 32).with(22, 31), jpeg.with(5, 0), jpeg.with(5, 255), jpeg.slice(0, 17),
    jpeg.with(9, 218), Buffer.from("<svg>"), new Uint8Array(0)]) {
    assert.throws(() => inspectImage(data), { message: "preview" });
  }
});

test("a cover is a small fixed pixel grid, with no URL, executable format or metadata parser on import", () => {
  const pixels = new Uint8ClampedArray(96 * 60 * 4);
  pixels.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
  const encoded = encodeCover(pixels);
  assert.equal(encoded.length, 15360);
  assert.equal(Buffer.from(encoded, "base64").subarray(0, 8).toString("hex"), "f80007e0001fffff");
  assert.deepEqual(decodeCover(encoded).slice(0, 16), pixels.slice(0, 16));
  assert.throws(() => encodeCover(pixels.slice(1)), { message: "preview" });
  assert.throws(() => decodeCover("https://example.invalid"), { message: "preview" });
});

test("one exclusive read owns the slot through cancellation, disposal and actual settlement", async () => {
  const jobs = createOperation();
  let resume;
  const changes = [];
  const pending = jobs.run(async (abort, progress) => {
    progress(1);
    await new Promise(done => { resume = done; });
    assert.equal(abort.aborted, true);
    progress(2);
    return 3;
  }, result => changes.push(result), err => changes.push(err), n => changes.push(n));
  assert.equal(jobs.busy(), true);
  jobs.cancel();
  assert.equal(jobs.busy(), true);
  assert.equal(await jobs.run(() => assert.fail("double admission"), () => {}, () => {}), false);
  resume();
  await pending;
  assert.equal(jobs.busy(), false);
  assert.deepEqual(changes, [1]);
  await jobs.run(async () => "fresh", result => changes.push(result), assert.fail);
  await jobs.run(async () => { throw new Error("private input"); }, assert.fail, code => changes.push(code));
  await jobs.run(async () => { throw new Error("budget"); }, assert.fail, code => changes.push(code));
  const stale = jobs.run(async () => "discarded", assert.fail, assert.fail);
  jobs.cancel();
  await stale;
  assert.deepEqual(changes, [1, "fresh", "read", "budget"]);
});
