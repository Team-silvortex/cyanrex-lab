import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeEditorBytes, editTextareaText, MAX_EDITOR_IMPORT_BYTES, modelLineEndings, safeEditorFilename, textareaLineEndings,
} from "../src/features/editor/document.ts";

test("touch edits preserve original line endings outside the changed span", () => {
  const original = "头\r\n第二行\rthird\n🪶";
  assert.equal(editTextareaText(original, "头\n第二行\nthird\n🪶"), original);
  assert.equal(editTextareaText(original, "头\n新\n段落\nthird\n🪶"), "头\r\n新\r\n段落\rthird\n🪶");
  assert.equal(editTextareaText(original, "头\n第二行\nthird\n😀"), "头\r\n第二行\rthird\n😀");
  assert.equal(editTextareaText("A\rB", "A\nB\nC"), "A\rB\rC");
  assert.equal(editTextareaText("A\r\nB", "AB"), "AB");
  assert.equal(editTextareaText("原文\n", "新文\n"), "新文\n");
  assert.equal(editTextareaText(original, ""), "");
});

test("editing across mixed line breaks never merges two visible lines", () => {
  const display = value => value.replace(/\r\n?/g, "\n");
  for (const [source, wanted] of [
    ["甲\r待删\n乙\r\n末尾", "甲\n\n乙\n末尾"],
    ["a\nb\rc", "a\nb\n\nc"],
    ["a\rb\nc", "a\nb!\n\nc"],
    ["🪶\r✎\n末尾", "🪶\n\n末尾"],
  ]) {
    const result = editTextareaText(source, wanted);
    assert.equal(display(result), wanted);
    assert.equal(editTextareaText(result, wanted), result);
  }
});

test("only accepted textarea edits advance the break history, including grouped undo and redo", () => {
  const original = "A\rB\nC\r\nD";
  let text = original;
  const prepare = textareaLineEndings(text);
  function edit(display, expected, action, anchor) {
    const change = prepare(text, display, action, anchor);
    assert.equal(change.text, expected);
    change.commit?.();
    text = change.text;
  }
  edit("A\nBC\nD", "A\rBC\r\nD", "deleteContentForward", 3);
  edit("A\nBCD", "A\rBCD", "deleteContentForward", 4);
  edit("A\nB\nC\nD", original, "historyUndo");
  // The parent refused this paste. It must not truncate redo or shift the line offsets.
  assert.equal(prepare(text, "A\n\nB\nC\nD", "insertFromPaste", 2).text, "A\r\rB\nC\r\nD");
  edit("A\nBCD", "A\rBCD", "historyRedo");
  edit("A\nB\nC\nD", original, "historyUndo");
  edit("A\nB\nCD", "A\rB\nCD", "deleteContentForward", 5);
  edit("A\nB\nC\nD", original, "historyUndo");
  edit("A\nB\nCD", "A\rB\nCD", "historyRedo");
});

test("touch input distinguishes adjacent breaks and retains an empty line without changing its neighbors", () => {
  const adjacent = "A\r\n\nB";
  assert.equal(textareaLineEndings(adjacent)(adjacent, "A\nB", "deleteContentForward", 1).text, "A\nB");
  assert.equal(textareaLineEndings(adjacent)(adjacent, "A\nB", "deleteContentForward", 2).text, "A\r\nB");
  const source = "A\rB\nC";
  const prepare = textareaLineEndings(source);
  const empty = prepare(source, "A\n\nC", "deleteContentBackward", 2);
  assert.equal(empty.text, "A\r\n\nC");
  empty.commit();
  assert.equal(prepare(empty.text, "A\nB\nC", "historyUndo").text, source);
});

test("pasted lines use the document style even when the replaced lines have the same count", () => {
  const source = "A\r\nB\nC\rD";
  const pasted = "A\r\nX\r\nY\r\nZ";
  assert.equal(editTextareaText(source, "A\nX\nY\nZ"), pasted);
  const prepare = textareaLineEndings(source);
  const replace = prepare(source, "A\nX\nY\nZ", "insertFromPaste", 2);
  assert.equal(replace.text, pasted);
  replace.commit();
  const undo = prepare(pasted, "A\nB\nC\nD", "historyUndo", 2);
  assert.equal(undo.text, source);
  undo.commit();
  assert.equal(prepare(source, "A\nX\nY\nZ", "historyRedo", 2).text, pasted);
});

test("model edits retain separators outside each changed range, including between cursors", () => {
  const edit = (startLineNumber, endLineNumber, text) => ({ range: { startLineNumber, endLineNumber }, text });
  const editModelText = (previous, text, changes) => modelLineEndings(previous, text.includes("\r") ? "\r\n" : "\n")(
    text, { changes, isUndoing: false, isRedoing: false }, 2);
  const source = "A\rB\nC\r\nD\nE";
  assert.equal(editModelText(source, "A!\nB\nC\nD\nE?", [edit(5, 5, "?"), edit(1, 1, "!")]), "A!\rB\nC\r\nD\nE?");
  assert.equal(editModelText(source, "A\nB\nCD\nE", [edit(3, 4, "")]), "A\rB\nCD\nE");
  assert.equal(editModelText(source, "A\nX\nB\nC\nDE", [edit(4, 5, ""), edit(1, 1, "\nX")]), "A\rX\rB\nC\r\nDE");
  assert.equal(editModelText(source, "A\n\nC\nD\nE", [edit(2, 2, "")]), "A\r\n\nC\r\nD\nE");
  assert.equal(editModelText("甲\r乙", "甲!\r\n乙\r\n末", [edit(2, 2, "\r\n末"), edit(1, 1, "!")]), "甲!\r乙\r末");
  assert.equal(editModelText("one\r\ntwo", "one\r\nthree", [edit(2, 2, "three")]), "one\r\nthree");
});

test("mixed line endings follow grouped undo, redo and a new branch", () => {
  const source = "A\rB\nC\r\nD";
  const restore = modelLineEndings(source, "\n");
  const splice = (startLineNumber, endLineNumber, text) => ({
    isUndoing: false, isRedoing: false, changes: [{ range: { startLineNumber, endLineNumber }, text }],
  });
  const undo = { isUndoing: true, isRedoing: false, changes: [] };
  const redo = { isUndoing: false, isRedoing: true, changes: [] };
  assert.equal(restore("A\nBC\nD", splice(2, 3, ""), 2), "A\rBC\r\nD");
  assert.equal(restore("A\nBC\nD\nE", splice(3, 3, "\nE"), 3), "A\rBC\r\nD\rE");
  assert.equal(restore("A\nB\nC\nD", undo, 1), source);
  assert.equal(restore("A\nBC\nD\nE", redo, 3), "A\rBC\r\nD\rE");
  assert.equal(restore("A\nB\nC\nD", undo, 1), source);
  assert.equal(restore("A\nB\nCD", splice(3, 4, ""), 7), "A\rB\nCD");
  assert.equal(restore("A\nB\nC\nD", undo, 1), source);
  assert.equal(restore("A\nB\nCD", redo, 7), "A\rB\nCD");
});

test("an inconsistent model event cannot manufacture text or discard unreported breaks", () => {
  const event = { isUndoing: false, isRedoing: false, changes: [] };
  for (const value of ["A\nB\nC\nD", "A\nB"]) {
    assert.equal(modelLineEndings("A\rB\nC", "\n")(value, event, 2), null);
  }
});

test("editor imports accept bounded UTF-8 text without changing its source", () => {
  const text = "// 中文\nconst café = '☕';\r\n";
  assert.equal(decodeEditorBytes(new TextEncoder().encode(text)), text);
  assert.equal(decodeEditorBytes(new Uint8Array()), "");
  assert.equal(decodeEditorBytes(new Uint8Array(MAX_EDITOR_IMPORT_BYTES).fill(32)).length, MAX_EDITOR_IMPORT_BYTES);
});

test("editor imports reject oversized bytes before decoding", () => {
  assert.equal(MAX_EDITOR_IMPORT_BYTES, 256 * 1024);
  assert.throws(() => decodeEditorBytes(new Uint8Array(MAX_EDITOR_IMPORT_BYTES + 1)), /tooLarge/);
});

test("editor imports do not silently replace malformed UTF-8 or accept binary controls", () => {
  for (const value of [[0xc3, 0x28], [0xff], [65, 0, 66], [27, 91, 65]]) {
    assert.throws(() => decodeEditorBytes(new Uint8Array(value)), /invalidText/);
  }
  assert.equal(decodeEditorBytes(new Uint8Array([0xef, 0xbb, 0xbf, 65])), "A");
});

test("download names are basenames, not paths or injected control text", () => {
  assert.equal(safeEditorFilename("../../main.rs"), "main.rs");
  assert.equal(safeEditorFilename("C:\\tmp\\draft.py"), "draft.py");
  assert.equal(safeEditorFilename("note\n\u202e.html"), "note__.html");
  assert.equal(safeEditorFilename("draft?.json"), "draft_.json");
  assert.equal(safeEditorFilename("中文.ts"), "中文.ts");
});

test("bounded filenames never truncate a supplementary character into an invalid surrogate", () => {
  assert.equal(safeEditorFilename(`${"a".repeat(127)}😀.txt`), "a".repeat(127));
  assert.equal(safeEditorFilename(`${"a".repeat(126)}😀.txt`), `${"a".repeat(126)}😀`);
  assert.equal(safeEditorFilename("😀".repeat(65)), "😀".repeat(64));
  assert.equal(safeEditorFilename(`${"a".repeat(126)}.😀.txt`), "a".repeat(126));
});

test("empty or reserved names have a safe download fallback", () => {
  for (const value of ["", "  ", ".", "..", "CON", "nul.txt", "LPT1.json"]) {
    assert.equal(safeEditorFilename(value), "untitled.txt");
  }
  assert.ok(safeEditorFilename("a".repeat(1000)).length <= 128);
});
