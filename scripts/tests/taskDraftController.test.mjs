import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../../${path}`, import.meta.url), "utf8");
const codeOnly = source => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
const compact = source => source.replace(/\s+/g, "");
const viewPath = "frontend/src/features/tasks/TaskDraftWorkspace.tsx";
const controllerPath = "frontend/src/features/tasks/useTaskDraftController.ts";
const operations = ["changeTitle", "addText", "changeItem", "removeText", "reset", "importDraft", "importFiles", "importPayload", "exportDraft", "downloadFor", "selectItem"];

function section(source, start, end) {
  const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `missing bounded source section: ${start} → ${end}`);
  return source.slice(from, to);
}

// Structural ownership checks complement the existing actual browser regressions. They
// do not establish persistence, server authorization, or runtime isolation.
test("Task draft view owns only rendering and mounted DOM handles, not mutable draft authority", async () => {
  const view = codeOnly(await read(viewPath));
  assert.match(view, /import\s*\{\s*useTaskDraftController\s*\}\s*from\s*["']\.\/useTaskDraftController["']/);
  assert.match(view, /useTaskDraftController\s*\(\s*t\s*\)/);
  const handles = { upload: "HTMLInputElement", textFiles: "HTMLInputElement", titleField: "HTMLInputElement",
    feedback: "HTMLParagraphElement", addButton: "HTMLButtonElement", payloadList: "HTMLUListElement", bodyPanel: "HTMLDetailsElement",
    reviewPanel: "HTMLDetailsElement", assemblyPanel: "HTMLDetailsElement" };
  assert.equal([...view.matchAll(/\buseRef\s*</g)].length, Object.keys(handles).length);
  for (const [name, type] of Object.entries(handles)) assert.match(view, new RegExp(`const\\s+${name}\\s*=\\s*useRef<${type}>\\(null\\)`));
  assert.match(view, /<p\b[^>]*\bref=\{feedback\}/);
  assert.ok(compact(view).includes("useTextEdit(titleField,changeTitle,feedback,generation,draft.title)"));
  assert.doesNotMatch(view, /\bfeedback\s*\.\s*current\s*=(?!=)/);
  assert.doesNotMatch(view, /\b(?:useState|useEffect|useConfirmedAction|useDraftWarning|draftRef|revision|generationRef|selectedRef|mounted|safety|choose|commit|checkReviewed|setDraft|setDirty|setNotice|setSelectedId|setGeneration)\b/);
  assert.doesNotMatch(view, /\b(?:updateTaskTitle|createTaskDraft|createTextPayloadItem|addPayloadItem|updatePayloadItem|removePayloadItem|parseTaskDraft|serializeTaskDraft|preflightTextFiles|importTextFiles)\b/);
  assert.match(view, /MAX_TASK_PAYLOAD_ITEMS[\s\S]*?from\s*["']\.\/taskDraft["']/);
  assert.match(view, /onClick=\{\(\)\s*=>\s*selectItem\(item\.id\)\}/);
  assert.match(view, /onChange=\{\(expected,\s*patch\)\s*=>\s*changeItem\(selected\.id,\s*generation,\s*expected,\s*patch\)\}/);
  assert.ok(view.includes("{dialog}") && view.includes("disabled={busy}"));
});

test("private controller owns revisions and replacement generations with refs updated before renders", async () => {
  const controller = codeOnly(await read(controllerPath));
  assert.match(controller, /export\s+function\s+useTaskDraftController\s*\(/);
  assert.match(controller, /vars\?\s*:\s*Record\s*<\s*string\s*,\s*string\s*\|\s*number\s*>/);
  for (const name of ["draftRef", "revision", "generationRef", "selectedRef", "mounted"]) assert.match(controller, new RegExp(`const\\s+${name}\\s*=\\s*useRef\\b`));
  assert.match(controller, /useDraftWarning\(dirty,\s*t\("taskDraft\.leaveConfirm"\)\)/);
  assert.ok(compact(controller).includes("return()=>{mounted.current=false;revision.current++;}"));
  const commit = compact(section(controller, "const commit =", "const checkReviewed ="));
  const draft = commit.indexOf("draftRef.current=next;"), revision = commit.indexOf("revision.current++;");
  const generation = commit.indexOf("generationRef.current++;");
  const rendered = commit.indexOf("setDraft(next)");
  assert.ok(draft >= 0 && draft < revision && revision < generation && generation < rendered);
  assert.ok(commit.includes("setGeneration(generationRef.current)"));
  assert.ok(commit.includes("choose(next.payload[0]?.id??null)"));
  assert.ok(commit.includes("setDirty(!empty)") && commit.includes('setNotice("")'));
  const reviewed = section(controller, "const checkReviewed =", "const changeTitle =");
  for (const check of ["!mounted.current", "signal.aborted", "revision.current !== expected"]) assert.ok(reviewed.includes(check), check);
  const changed = section(controller, "const changeItem =", "const removeText =");
  for (const check of ["!mounted.current", "safety.isBusy()", "generationRef.current !== ownerGeneration", "selectedRef.current !== id", "updatePayloadItem(draftRef.current, id, expectedRevision, patch)", "throw new Error(key)"]) assert.ok(changed.includes(check), check);
});

test("controller keeps reviewed confirmations and atomic async imports without giving the view continuation ownership", async () => {
  const controller = codeOnly(await read(controllerPath));
  for (const [name, next] of [["removeText", "reset"], ["reset", "importDraft"], ["importDraft", "importFiles"], ["importFiles", "exportDraft"]]) {
    const flow = section(controller, `const ${name} =`, `const ${next} =`);
    assert.ok(flow.includes("!mounted.current") && flow.includes("safety.isBusy()"), name);
    const revision = flow.indexOf("revision.current"), request = flow.indexOf("safety.request");
    const reviewed = flow.indexOf("checkReviewed(expected, signal)");
    assert.ok(revision >= 0 && revision < request && request < reviewed, name);
  }
  const draft = section(controller, "const importDraft =", "const importFiles =");
  assert.equal([...draft.matchAll(/checkReviewed\(expected, signal\)/g)].length, 3);
  assert.ok(draft.indexOf("safety.request") < draft.indexOf("await file.arrayBuffer()"));
  assert.ok(draft.indexOf("parseTaskDraft(bytes)") < draft.lastIndexOf("checkReviewed(expected, signal)"));
  assert.ok(draft.lastIndexOf("checkReviewed(expected, signal)") < draft.indexOf("commit(next, true)"));
  const files = section(controller, "const importFiles =", "const exportDraft =");
  assert.ok(files.includes("Object.freeze([...selection])"));
  assert.ok(files.indexOf("preflightTextFiles") < files.indexOf("safety.request"));
  assert.ok(files.indexOf("safety.request") < files.indexOf("await importTextFiles"));
  assert.equal([...files.matchAll(/commit\(next\)/g)].length, 1);
  assert.ok(files.lastIndexOf("checkReviewed(expected, signal)") < files.indexOf("commit(next)"));
  assert.doesNotMatch(files, /commit\([^\n]*true|setDraft\(/);
});

test("the standalone browser build ships the exact embedded plugin catalog", async () => {
  const source = await read("engine/src/domain_packs/task-payload-catalog.json");
  const browser = await read("frontend/src/features/tasks/task-payload-catalog.json");
  assert.equal(browser, source, "refresh the browser catalog from task_payload --list-json");
});

test("converted contents require one reviewed replacement after local preparation", async () => {
  const importer = section(codeOnly(await read(controllerPath)), "const importPayload =", "const reviewRevision =");
  const steps = ["revision.current", "await readPayloadFile", "revision.current !== expected",
    "prepareTaskPayload(", "safety.request(", "checkReviewed(expected, signal)", "commit(next, true)"];
  let position = -1;
  for (const step of steps) {
    const found = importer.indexOf(step, position + 1);
    assert.ok(found > position, step);
    position = found;
  }
  assert.equal([...importer.matchAll(/\bcommit\(/g)].length, 1);
  for (const file of ["TaskDraftActions.tsx", "TaskPayloadCatalog.tsx", "taskPayloadAdapters.ts", "readPayloadFile.ts",
    "payloadJson.ts", "taskTextPlugin.ts", "taskPluginAccess.ts", "taskPluginReview.ts", "useTaskPlugins.ts"]) {
    const content = codeOnly(await read("frontend/src/features/tasks/" + file));
    assert.doesNotMatch(content, /\b(?:fetch|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|eval|WebAssembly|dangerouslySetInnerHTML|Function|Worker)\b|\bimport\s*\(/);
  }
});

test("only the host verifies local grants before reading and again at the reviewed replacement", async () => {
  const controller = codeOnly(await read(controllerPath));
  const flow = section(controller, "const importPayload =", "const reviewRevision =");
  const steps = ["permit(entry)", "entry && !grant", "await readPayloadFile", "grant?.aborted",
    "prepareTextPluginDraft(", '!permit(entry, "replace")', "safety.inspect(", "return;", "safety.request(",
    "checkReviewed(expected, signal)", 'permit(entry, "replace") !== grant', "commit(next, true)"];
  let last = -1;
  for (const step of steps) {
    const index = flow.indexOf(step, last + 1);
    assert.ok(index > last, step);
    last = index;
  }
  assert.match(section(controller, "const commit =", "const checkReviewed ="), /if \(replace\) \{[^}]*resetPlugins\(\)/);
  const host = codeOnly(await read("frontend/src/features/tasks/useTaskPlugins.ts"));
  assert.match(host, /controls: PluginControls = \{ entries, error, reviewManifest, manage \}/);
  assert.doesNotMatch(host, /\b(?:draftRef|readGrantedDraft|setDraft|commit|exportDraft|importDraft)\b/);
});

test("only a fresh version review can replace a local mapping, through the same confirmed-action owner", async () => {
  const host = codeOnly(await read("frontend/src/features/tasks/useTaskPlugins.ts"));
  const flow = section(host, "async function reviewManifest", "function manage");
  const checks = ["store.lifetime(current)", "await readPayloadFile(", "await reviewTaskTextPlugin(",
    "lifetime.aborted || reading.aborted || safety.isBusy()", "store.compare(current, plugin)",
    'result !== "upgrade"', "safety.inspect(", "return;", "store.check(plugin)", "safety.request(",
    "fileSha256: taskTextPluginSha256(plugin)", "lifetime.aborted || signal.aborted", "store.upgrade(current, plugin)"];
  let last = -1;
  for (const check of checks) {
    const index = flow.indexOf(check, last + 1);
    assert.ok(index > last, check);
    last = index;
  }
  assert.equal([...host.matchAll(/store\.upgrade\(/g)].length, 1);
  assert.doesNotMatch(flow, /store\.(?:permit|change|clear)\(/);
});

test("only a built-in card may request a reviewed export and the callback cannot replace content or grant access", async () => {
  const controller = codeOnly(await read(controllerPath));
  const flow = section(controller, "const downloadFor:", "const importPayload =");
  let index = -1;
  for (const token of ["canExportTaskPayload(adapter, draft)", "!mounted.current", "generation !== generationRef.current",
    "safety.isBusy()", "revision.current", "exportTaskPayload(adapter, draftRef.current)", "safety.request(",
    "checkReviewed(expected, signal)", "downloadLocalJson(snapshot.filename, snapshot.json)"]) {
    const next = flow.indexOf(token, index + 1);
    assert.ok(next > index, token);
    index = next;
  }
  assert.doesNotMatch(flow, /\b(?:commit|setDraft|resetPlugins|permit|readGrantedDraft|prepareTextPluginDraft)\b/);
  const catalog = codeOnly(await read("frontend/src/features/tasks/TaskPayloadCatalog.tsx"));
  assert.match(catalog, /"plugin" in source \? undefined : downloadFor\(source\)/);
  const host = codeOnly(await read("frontend/src/features/tasks/useTaskPlugins.ts"));
  assert.doesNotMatch(host, /\b(?:exportTaskPayload|downloadFor|downloadLocalJson|taskPayloadExample)\b/);
});

test("Lese assembly exposes a preview and one guarded append, without selecting or replacing the draft", async () => {
  const controller = codeOnly(await read(controllerPath));
  const flow = section(controller, "const reviewRevision =", "const textJob =");
  const operations = ["revision.current", "useReviewedDraftRun(", "appendAssembly:", "checkReviewed(reviewRevision, signal)", "commit(next)"];
  let last = -1;
  for (const operation of operations) {
    const index = flow.indexOf(operation, last + 1);
    assert.ok(index > last, operation);
    last = index;
  }
  assert.equal([...flow.matchAll(/\bcommit\(/g)].length, 1);
  assert.doesNotMatch(flow, /\b(?:choose|setDraft|setSelectedId)\(/);
  const run = codeOnly(await read("frontend/src/features/tasks/useReviewedDraftRun.ts"));
  assert.match(run, /trustedOnly:\s*true/);
  assert.equal([...run.matchAll(/\bappendAssembly\(/g)].length, 1);
  assert.ok(run.includes("matchesAssembly(draft, run.after!, item)"));
  for (const file of ["AssemblyPanel.tsx", "assemblyReview.ts", "documentAssembly.ts", "useReviewedDraftRun.ts"]) {
    assert.doesNotMatch(codeOnly(await read("frontend/src/features/tasks/" + file)),
      /\b(?:fetch|WebSocket|XMLHttpRequest|localStorage|sessionStorage|indexedDB|eval|Function|credential_ref|api_key|base_url)\b/);
  }
});

test("model exchange reviews one selected input and appends plain text through the same draft guard", async () => {
  const controller = codeOnly(await read(controllerPath));
  const flow = section(controller, "const textJob = useTextJob(", "const selectItem =");
  for (const part of ["selectedRef.current === selectedId", "draftRef.current === draft", "appendTextResult(",
    "checkReviewed(expected, signal)", "commit(next)", "choose(id)"]) assert.ok(flow.includes(part), part);
  assert.doesNotMatch(flow, /commit\(next, true|readGrantedDraft|setDraft\(/);
  const hook = codeOnly(await read("frontend/src/features/tasks/useTextJob.ts"));
  assert.ok(hook.includes("createTextRequest(instruction, selected.text)"));
  assert.ok(hook.includes("readTextResult(bytes, ticket.job.id)"));
  assert.ok(hook.includes("requestPreviews(ticket.job, selected!.filename)"));
  assert.equal([...hook.matchAll(/safety\.request\(/g)].length, 2);
  for (const file of ["useTextJob.ts", "textJob.ts", "TaskTextJob.tsx"]) {
    assert.doesNotMatch(codeOnly(await read("frontend/src/features/tasks/" + file)),
      /\b(?:fetch|WebSocket|XMLHttpRequest|localStorage|sessionStorage|indexedDB|eval|WebAssembly|Function|credential_ref|api_key|base_url)\b/);
  }
});

test("controller exposes only render data and bounded operations, with selection guarded inside its owner", async () => {
  const controller = codeOnly(await read(controllerPath));
  const returned = controller.match(/return\s*\{([^{}]*)\}\s*;?\s*\}\s*$/)?.[1];
  assert.ok(returned, "one explicit final controller return surface");
  const entries = returned.split(",").map(entry => entry.trim()).filter(Boolean);
  const names = entries.map(entry => entry.split(":")[0].trim()).sort();
  assert.deepEqual(names, ["draft", "generation", "selectedId", "selected", "dirty", "notice", "plugins", "textJob", "bodyRevision", "assembly", "busy", "dialog", "readGrantedDraft", ...operations].sort());
  const readGranted = section(controller, "const readGrantedDraft =", "const changeItem =");
  for (const guard of ["!mounted.current", "generation !== generationRef.current", "safety.isBusy()", "return draftRef.current;"]) {
    assert.ok(readGranted.includes(guard), guard);
  }
  assert.ok(entries.includes("busy: safety.busy") && entries.includes("dialog: safety.dialog"));
  assert.doesNotMatch(returned, /\.\.\.|\b(?:draftRef|revision|generationRef|selectedRef|mounted|safety)\s*(?:,|$)|\b(?:set\w+|choose|commit|checkReviewed)\b/);
  const selected = controller.match(/const\s+selectItem\s*=\s*\([^)]*\)\s*=>\s*\{([^{}]*)\}/)?.[1] ?? "";
  assert.ok(selected.includes("mounted.current") && selected.includes("safety.isBusy()"));
  assert.equal([...selected.matchAll(/choose\(id\)/g)].length, 1);
  assert.match(compact(selected), /(?:if\(!mounted\.current\|\|safety\.isBusy\(\)\)return;choose\(id\);|if\(mounted\.current&&!safety\.isBusy\(\)\)choose\(id\);)/);
  assert.ok(compact(controller).includes("selectedRef.current=id;setSelectedId(id)"));
});

test("view-controller extraction remains local and preserves actual browser test entry points", async () => {
  for (const path of [viewPath, controllerPath]) assert.doesNotMatch(codeOnly(await read(path)),
    /\b(?:fetch|WebSocket|EventSource|localStorage|sessionStorage|indexedDB)\b|from\s*["'][^"']*(?:sdk|\/api)[^"']*["']|\/platform\/v1\//, path);
  const controller = codeOnly(await read(controllerPath));
  assert.doesNotMatch(controller, /useI18n|HTMLInputElement|FileList|<TextPayloadEditor|data-testid/);
  const packageJson = JSON.parse(await read("frontend/package.json"));
  for (const path of ["taskPayloadEditor.browser.mjs", "taskTextFiles.browser.mjs", "taskPayloadImport.browser.mjs",
    "taskPluginPlatform.browser.mjs", "ebpfTeachingPayload.browser.mjs", "textJob.browser.mjs"])
    assert.ok(packageJson.scripts["test:task-payload-browser"].includes(`tests/${path}`), path);
  for (const path of ["taskPluginPlatform.browser.mjs", "textJob.browser.mjs", "aiAgentSettings.browser.mjs"])
    assert.ok(packageJson.scripts["test:task-client-browser"].includes(`tests/${path}`), path);
  for (const path of ["taskPayloadAdapters.test.mjs", "ebpfTeachingPayload.test.mjs", "taskPluginPlatform.test.mjs", "textJob.test.mjs"])
    assert.ok(packageJson.scripts["test:editor-languages"].includes(`tests/${path}`), path);
  assert.ok(packageJson.scripts["test:task-text-import-browser"].includes("tests/taskTextFiles.browser.mjs"));
  const browser = await read("frontend/tests/taskPayloadEditor.browser.mjs");
  for (const phrase of ["confirmation", "approve", "setupTask", "assertLocalOnly"]) assert.ok(browser.includes(phrase), phrase);
});
