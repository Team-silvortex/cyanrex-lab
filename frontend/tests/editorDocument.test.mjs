import assert from "node:assert/strict";
import test from "node:test";
import { decodeEditorBytes, editTextareaText, MAX_EDITOR_IMPORT_BYTES, safeEditorFilename } from "../src/features/editor/document.ts";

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
