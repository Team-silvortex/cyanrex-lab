import assert from "node:assert/strict";
import { taskDraft, textItem } from "./taskPayloadEditorBrowser.mjs";
import { textJobControls } from "./textJobBrowser.mjs";

async function verified(page, panel, task) {
  await page.locator('[data-testid="lese-' + panel + '-status"][data-state="verified"]').waitFor();
  const receipt = JSON.parse(await page.getByTestId("lese-" + panel + "-report").textContent());
  assert.ok(Number.isSafeInteger(receipt.effects) && receipt.effects > 0);
  assert.deepEqual(receipt, { task, status: "verified", effects: receipt.effects });
}

export async function readRevision(f, draft, text, id = draft.payload[0].id) {
  await verified(f.page, "body", "revise_text");
  const source = draft.payload.find(item => item.id === id);
  assert.ok(source);
  const updated = { ...source, text, revision: source.revision + 1 };
  await f.current(updated);
  const saved = await f.export();
  assert.deepEqual(saved, { ...draft, payload: draft.payload.map(item => item === source ? updated : item) });
  return saved;
}

const other = textItem("other", { filename: "MODEL-result.txt", text: "not part of this request" });
async function oneItem(f, sample) {
  const selected = textItem("minutes", { filename: "minutes.txt", revision: 3, text: sample.text });
  const draft = taskDraft([selected, other], "private title");
  await f.import(draft);
  return { draft, selected };
}

// Independent of the request fixture. Start with two sources in reverse order and one excluded sibling.
async function assembleReading(f, sample) {
  const room = textItem("room", { filename: "场地.txt", text: "房间编号是 ORCHID-27。", revision: 4 });
  const time = textItem("time", { filename: "时间.txt", text: "读书会在 14:30 开始。", revision: 2 });
  const original = taskDraft([room, other, time], "private title");
  await f.import(original);
  await f.current(room);
  const { page } = f;
  const field = name => page.getByTestId("lese-assembly-" + name);
  await field("panel").locator(":scope > summary").click();
  await field("source-time").check();
  await field("source-room").check();
  await field("name").fill("讨论合稿.txt");
  await field("preview").click();
  const preview = page.getByRole("dialog");
  const text = "1. 时间.txt\n读书会在 14:30 开始。\n\n2. 场地.txt\n房间编号是 ORCHID-27。";
  assert.equal(await preview.locator("pre").first().textContent(), text);
  assert.doesNotMatch(await preview.textContent(), /not part of|private title|MODEL-result/);
  await preview.getByRole("button", { name: /^确认.*用 Lese 添加合稿/ }).click();
  await verified(page, "assembly", "assemble_text");
  const output = textItem((await f.ids()).at(-1), { filename: "讨论合稿.txt", text });
  assert.ok(output.id && !original.payload.some(item => item.id === output.id));
  const withItem = item => taskDraft([...original.payload, item], original.title);
  assert.deepEqual(await f.export(), withItem(output));
  await field("edit").click();
  await f.current(output);
  await page.waitForFunction(() => window.monaco.editor.getEditors()[0].hasTextFocus());
  await page.keyboard.press("Control+End");
  const addition = "\n\n手写补充：请带纸质书。";
  // One keystroke per change makes the expected manual revision independent of batching.
  for (const character of addition) await page.keyboard.insertText(character);
  const selected = { ...output, text: text + addition, revision: output.revision + [...addition].length };
  assert.equal(selected.text, sample.text);
  await f.current(selected);
  const draft = withItem(selected);
  assert.deepEqual(await f.export(), draft);
  return { draft, selected };
}

// Only the caller supplies a result file. Browser CI injects a synthetic one, without a model or key.
export async function runTextReview(f, sample, exchange, { revise = false, assemble = false } = {}) {
  const { draft, selected } = await (assemble ? assembleReading : oneItem)(f, sample);
  const { panel, dialog: appendDialog, control, download, chooseFile } = textJobControls(f.page, sample);
  const dialog = revise ? f.page.getByRole("dialog") : appendDialog;
  const optIn = async () => {
    const checkbox = control("revise");
    assert.equal(await checkbox.isChecked(), false);
    await checkbox.check();
  };
  await panel.locator("summary").click();
  if (revise) await f.current(selected);
  const request = await download();
  if (revise) await optIn();
  await f.assertLocalOnly();
  const result = await exchange(request);
  const review = async () => {
    await chooseFile(result.path);
    await dialog.waitFor();
    if (revise) assert.equal(await dialog.getByRole("heading").innerText(), "用 Lese 修订原文");
    assert.deepEqual(await dialog.locator("pre:visible").allTextContents(), [result.text]);
    if (result.matches) assert.equal(await dialog.locator(".safety-comparison-note").isVisible(), result.expectNumberHint);
    await dialog.locator(".safety-comparison summary").click();
    assert.deepEqual(await dialog.locator("pre:visible").allTextContents(), [result.text, sample.instruction, sample.text]);
    assert.doesNotMatch(await dialog.innerText(), /not part of|private title|MODEL-result/);
  };
  const refuseOldResult = async (newJob, unchanged) => {
    assert.notEqual(newJob.id, request.id);
    if (revise) await optIn();
    await chooseFile(result.path);
    await panel.getByRole("alert").waitFor();
    assert.equal(await dialog.count(), 0);
    assert.deepEqual(await f.export(), unchanged);
  };
  await review();
  await f.page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(await f.export(), draft);
  if (!result.matches) {
    await control("clear").click();
    const field = control("instruction");
    await field.waitFor();
    assert.equal(await field.inputValue(), sample.instruction);
    assert.ok(await field.evaluate(el => document.activeElement === el && el.selectionStart === el.value.length));
    assert.equal(await control("picker").count(), 0);
    // A revised local download is never sent to the model.
    const addition = "\nKeep the requested format.";
    await f.page.keyboard.insertText(addition);
    const revised = { ...sample, instruction: sample.instruction + addition };
    assert.equal(await field.inputValue(), revised.instruction);
    await refuseOldResult(await textJobControls(f.page, revised).download(), draft);
    return null;
  }
  if (revise) await control("revise").check();
  await review();
  await dialog.getByRole("button", { name: revise ? /^确认.*用 Lese 修订原文/ : /^确认/ }).click();
  await dialog.waitFor({ state: "detached" });
  const saved = revise ? await readRevision(f, draft, result.text, selected.id) : await f.export();
  if (!revise) {
    const appended = saved.payload[draft.payload.length];
    assert.ok(appended.id && !draft.payload.some(item => item.id === appended.id));
    assert.deepEqual(saved, { ...draft, payload: [...draft.payload,
      textItem(appended.id, { filename: "model-result-2.txt", text: result.text })] });
  }

  // Same source, new request. The old reply must not be accepted a second time.
  await f.item(selected.id).click();
  const source = saved.payload.find(item => item.id === selected.id);
  assert.ok(source);
  const next = textJobControls(f.page, { ...sample, text: source.text });
  await refuseOldResult(await next.download(), saved);
  return { saved, target: revise ? source : saved.payload.at(-1) };
}
