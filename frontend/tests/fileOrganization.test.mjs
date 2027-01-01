import assert from "node:assert/strict";
import test from "node:test";
import { fileGroup, orderedItems, sameOrder } from "../src/features/files/organize.ts";
import { initialShelf, reduceShelf, shelfModified } from "../src/features/files/shelfState.ts";
import { MAX_ENTRIES, MAX_ENTRY_BYTES } from "../src/features/files/snapshot.ts";

const initialTitle = "Workshop";
const entry = (name, bytes = 3) => ({ name, bytes, note: "" });
const shelf = items => reduceShelf(initialShelf({ initialTitle }), { type: "add", initialTitle, items });
const proposal = (state, ordered) => ({
  type: "organize", expected: state.items, ordered, index: state.index, generation: state.pickerGeneration,
});

test("groups use only a final display-name extension, independent of preview support", () => {
  for (const [group, names] of Object.entries({
    document: ["Agenda.PDF", "会議.md", "Book.markdown", "Notes.mdown", "Report.docx", "Slides.pptx", "Memo.txt"],
    table: ["Budget.ODS", "Table.tsv", "Costs.xlsx", "調査.csv"],
    image: ["Photo.JPG", "Image.jpeg", "Picture.png", "Design.webp"],
    audio: ["Interview.M4A", "Music.mp3", "Recording.wav"],
    video: ["Preview.mp4", "Movie.mov", "Sample.webm"],
    archive: ["Archive.tar.GZ", "Project.zip", "Bundle.7z"],
    other: ["README", ".md", "Image.png.old", "Note.", "item.constructor", "data.bin"],
  })) for (const name of names) assert.equal(fileGroup(name), group, name);
});

test("the three stable orders keep item identities and never consult other metadata or originals", () => {
  function guarded(name, bytes) {
    return Object.freeze({
      name, bytes,
      get file() { assert.fail("file"); },
      get note() { assert.fail("note"); },
      get cover() { assert.fail("cover"); },
      get chunksSha256() { assert.fail("fingerprint"); },
    });
  }
  const items = Object.freeze([
    guarded("Z.zip", 0), guarded("K.wav", 12), guarded("A.mov", 1), guarded("Y.png", 3),
    guarded("N.csv", 9), guarded("Page10.md", 3), guarded("D", MAX_ENTRY_BYTES), guarded("Page2.txt", 9),
    guarded("B.jpg", 2), guarded("page2.txt", 1),
  ]);
  for (const [mode, positions] of Object.entries({
    type: [5, 7, 9, 4, 3, 8, 1, 2, 0, 6],
    name: [2, 8, 6, 1, 4, 7, 9, 5, 3, 0],
    size: [6, 1, 4, 7, 3, 5, 8, 2, 9, 0],
  })) {
    const ordered = orderedItems(items, mode, "en");
    assert.equal(ordered.length, items.length);
    positions.forEach((position, i) => assert.equal(ordered[i], items[position], mode));
    assert.equal(sameOrder(ordered, orderedItems(ordered, mode, "en")), true);
    assert.equal(sameOrder(ordered, items), false);
  }
  assert.throws(() => orderedItems(items, "unknown", "en"), /invalid/);
});

test("natural name order uses the requested language and exact identity distinguishes ties", () => {
  const a = entry("ñandú.txt"), b = entry("nube.txt"), twin = { ...a };
  assert.equal(sameOrder(orderedItems([a, b, twin], "name", "en"), [a, twin, b]), true);
  assert.equal(sameOrder(orderedItems([a, b, twin], "name", "es"), [b, a, twin]), true);
  assert.equal(sameOrder([a], [twin]), false);
  assert.equal(sameOrder([a], [a, twin]), false);
  assert.equal(sameOrder(new Array(2), [a, twin]), false);
});

test("empty and single lists stay unchanged; a full shelf keeps every distinct entry", () => {
  const full = Array.from({ length: MAX_ENTRIES }, (_, i) => entry("Page " + (MAX_ENTRIES - i), i));
  for (const mode of ["type", "name", "size"]) {
    for (const items of [[], [full[0]]]) {
      const start = shelf(items);
      const ordered = orderedItems(items, mode, "zh-CN");
      assert.equal(sameOrder(ordered, items), true);
      assert.equal(reduceShelf(start, proposal(start, ordered)), start);
    }
    const actual = orderedItems(full, mode, "zh-CN");
    assert.equal(sameOrder(actual, mode === "type" ? full : full.toReversed()), true);
  }
});

test("organizing and restoring each change the list once, without replacing the title or original", () => {
  const saved = { title: initialTitle, entries: [entry("Poster.png"), entry("Schedule.pdf")] };
  const start = initialShelf({ initialTitle, saved });
  const ordered = start.items.toReversed();
  const changed = reduceShelf(start, proposal(start, ordered));
  assert.equal(changed.pickerGeneration, start.pickerGeneration + 1);
  assert.equal(changed.dirty, true);
  assert.equal(shelfModified(changed, saved), true);
  assert.equal(changed.exportSelection, undefined);
  assert.equal(changed.index, 1);
  assert.equal(changed.items[1], start.items[0]);
  ordered.reverse();
  assert.equal(changed.items[0], start.items[1], "the caller cannot mutate the applied order");
  const restored = reduceShelf(changed, proposal(changed, start.items));
  assert.equal(restored.pickerGeneration, changed.pickerGeneration + 1);
  assert.equal(restored.index, 0);
  assert.equal(restored.items[0], start.items[0]);
  assert.equal(shelfModified(restored, saved), false);
  assert.equal(shelfModified(restored), true, "an unsaved shelf remains dirty");
  assert.deepEqual(start.items, saved.entries);
});

test("equal names and sizes keep distinct originals, manual edits and confirmed export choices", () => {
  const first = { ...entry("Notes.md"), file: new File(["one"], "one.txt") };
  const second = { ...entry("Notes.md"), file: new File(["two"], "two.txt") };
  const third = entry("Poster.png");
  const selected = reduceShelf(shelf([first, second, third]), { type: "select", index: 1 });
  const edited = { ...second, note: "Keep this copy" };
  const updated = reduceShelf(selected, { type: "edit", item: edited });
  const verified = [{ ...first, chunksSha256: "a".repeat(64) }, { ...third, chunksSha256: "b".repeat(64) }];
  const prepared = reduceShelf(updated, { type: "prepared", selected: [first, third], verified });
  const ready = proposal(prepared, [edited, verified[1], verified[0]]);
  const named = reduceShelf(prepared, { type: "rename", title: "  Revised list  " });
  const result = reduceShelf(named, ready);
  assert.equal(result.title, named.title);
  assert.equal(result.titleGeneration, named.titleGeneration);
  assert.equal(result.items[result.index], edited);
  assert.equal(result.items[0].file, second.file);
  assert.equal(result.items[2], verified[0]);
  assert.equal(result.items[2].file, first.file);
  assert.equal(result.exportSelection, prepared.exportSelection);
  assert.deepEqual(result.items.map(item => result.exportSelection.includes(item)), [false, true, true]);
});

test("an interrupted export and a subsequently empty subset never become select-all", () => {
  const items = [entry("Handout.pdf"), entry("Budget.csv"), entry("Photo.jpg")];
  const pending = reduceShelf(shelf(items), { type: "preparing", selected: [items[0]] });
  const failed = reduceShelf(pending, { type: "unreadable", item: items[0] });
  const reordered = reduceShelf(failed, proposal(failed, failed.items.toReversed()));
  assert.equal(reordered.items[reordered.index], failed.items[0]);
  assert.equal(reordered.exportSelection[0], failed.items[0]);
  const removed = reduceShelf(reordered, { type: "remove", initialTitle });
  const result = reduceShelf(removed, proposal(removed, removed.items.toReversed()));
  assert.deepEqual(result.exportSelection, []);
});

test("an invalid, unchanged or stale order has no effect, including after selecting away and back", () => {
  const entries = [entry("A"), entry("A"), entry("B")];
  const start = initialShelf({ initialTitle, saved: { title: initialTitle, entries } });
  const [a, b, c] = entries;
  const ready = proposal(start, [c, a, b]);
  for (const ordered of [
    start.items, [...entries], [c, a], [c, a, b, a], [c, a, a], [c, { ...a }, b],
    [c, , b], null, { length: 3, 0: c, 1: a, 2: b },
  ]) assert.equal(reduceShelf(start, { ...ready, ordered }), start);
  assert.equal(reduceShelf(start, { ...ready, expected: [...entries] }), start);
  assert.equal(reduceShelf(start, { ...ready, index: 1 }), start);
  const away = reduceShelf(start, { type: "select", index: 1 });
  const back = reduceShelf(away, { type: "select", index: 0 });
  assert.equal(reduceShelf(back, ready), back);
  const edited = reduceShelf(start, { type: "edit", item: { ...a, note: "New wording" } });
  assert.equal(reduceShelf(edited, ready), edited);
  const changed = reduceShelf(start, ready);
  assert.equal(reduceShelf(changed, ready), changed);
});

test("an explicit restore is scoped to one open permutation and cannot undo a later manual edit", () => {
  const before = shelf([entry("x.csv"), entry("x.md"), entry("x.jpg")]);
  const sorted = reduceShelf(before, proposal(before, orderedItems(before.items, "type", "en")));
  assert.equal(sorted.previousOrder, before.items);
  const selected = reduceShelf(sorted, { type: "select", index: 1 });
  assert.equal(selected.previousOrder, before.items);
  const restore = reduceShelf(selected, proposal(selected, selected.previousOrder));
  assert.equal(restore.previousOrder, undefined);
  assert.equal(restore.items[restore.index], selected.items[1]);
  assert.ok(sameOrder(restore.items, before.items));
  for (const change of [
    { type: "move", step: 1 }, { type: "remove", initialTitle }, { type: "edit", item: entry("now.pdf") },
    { type: "load", snapshot: { title: initialTitle, entries: before.items } }, { type: "retirePickers" },
  ]) assert.equal(reduceShelf(sorted, change).previousOrder, undefined, change.type);
});
