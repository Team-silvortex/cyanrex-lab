import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../../" + path, import.meta.url), "utf8");
const frontend = path => read("frontend/src/" + path);

test("one static teaching view registration owns legacy navigation and editor providers", async () => {
  for (const path of ["components/SidebarLayout.tsx", "../pages/learn/index.tsx", "../pages/learn/[...slug].tsx",
    "features/learning/AttemptHistory.tsx", "features/learning/resumeAttempt.ts"]) {
    assert.doesNotMatch(await frontend(path), /["'\x60]\/ebpf\b/);
  }
  assert.match(await frontend("config/workspaceNavigation.ts"), /teachingViews\.workbench/);
  assert.match(await frontend("../pages/ebpf.tsx"), /export \{ default \} from "\.\.\/src\/features\/ebpf\/EbpfWorkspace"/);
  assert.match(await frontend("features/ebpf/useEbpfPageController.ts"), /from "\.\/cEbpfIntelligence"/);
  assert.match(await frontend("features/ebpf/cEbpfIntelligence.ts"), /from "\.\/semanticCompletion"/);
  assert.match(await frontend("features/ebpf/semanticCompletion.ts"), /\/ebpf\/complete/);
});

test("shared event, confirmation and command surfaces delegate teaching-specific presentation", async () => {
  assert.doesNotMatch(await frontend("components/useConfirmedAction.tsx"), /ebpf\.|safety\.replaceSource/);
  assert.doesNotMatch(await frontend("../pages/events.tsx"), /ebpf\.|safety_notes|residualPinPath/);
  const dispatcher = await read("engine/src/services/command_dispatcher.rs");
  assert.doesNotMatch(dispatcher, /ebpf/i);
  assert.match(dispatcher, /CommandType::RunExperiment => crate::domain_packs::experiment_handoff\(\)/);
  assert.match(await frontend("domainPacks/teachingViews.ts"), /workbench: \{ href: "\/ebpf"/);
  assert.match(await read("engine/src/domain_packs/ebpf_teaching/legacy.rs"), /Some\("\/ebpf"\.to_string\(\)\)/);
});

test("eBPF definitions shared across workloads do not depend on the teaching pack", async () => {
  const model = await read("engine/src/models/ebpf.rs");
  assert.doesNotMatch(model, /domain_packs|ebpf_teaching/);
  assert.match(model, /pub struct EbpfTemplate/);
  assert.match(model, /pub\(crate\) const MAX_EBPF_SOURCE_BYTES: usize = 256 \* 1024;/);
  assert.match(await read("engine/src/domain_packs/ebpf_teaching/payload.rs"), /ebpf::MAX_EBPF_SOURCE_BYTES/);
  assert.doesNotMatch(await read("engine/src/routes/ebpf.rs"), /ebpf_teaching::[^\n]*MAX_EBPF_SOURCE_BYTES/);
  assert.doesNotMatch(await frontend("domainPacks/teachingViews.ts"), /detach|safety_notes/);
  assert.doesNotMatch(await frontend("domainPacks/eventBadges.ts"), /teaching/i);
  assert.match(await frontend("domainPacks/ebpfEvents.ts"), /type: "ebpf.detached"/);
});

test("task format binding stays neutral and legacy execution stays outside the content plugins", async () => {
  for (const path of ["taskDraft.ts", "payloadConverter.ts", "taskPayloadAdapters.ts",
    "useTaskDraftController.ts", "TaskPayloadCatalog.tsx", "taskTextPlugin.ts", "taskPluginAccess.ts",
    "taskPluginReview.ts", "pluginPlatform.ts", "textJob.ts", "useTextJob.ts", "TaskTextJob.tsx"]) {
    assert.doesNotMatch(await frontend("features/tasks/" + path), /ebpf|gewyvern|meeting-minutes|\.bpf\.c/i);
  }
  const registry = await read("engine/src/domain_packs/payload_catalog.rs");
  assert.doesNotMatch(registry, /ebpf|gewyvern|meeting.minutes|\.bpf\.c/i);
  assert.match(await read("engine/src/domain_packs/mod.rs"), /&ebpf_teaching::CONVERTER/);
  assert.match(await frontend("domainPacks/builtins.ts"), /ebpfLessonConverter/);
  const content = await read("engine/src/domain_packs/ebpf_teaching/payload.rs");
  assert.doesNotMatch(content, /\b(?:axum|tokio|sqlx|reqwest|AppState|LabRunEvidence|EbpfLoader|RunnerManager|routes)\b/);
  assert.match(await read("engine/src/routes/ebpf/handlers.inc.rs"), /Json\(EbpfTeachingPack::templates\(\)\)/);
  assert.doesNotMatch(await read("engine/src/routes/ebpf.rs"), /templates\.inc\.rs/);
});

test("the browser payload conversion graph cannot import workbench or engine clients", async () => {
  const pending = ["features/tasks/taskPayloadAdapters.ts", "features/ebpf/lessonExport.ts"];
  const seen = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    assert.match(file, /^(?:domainPacks\/\w+|features\/tasks\/\w+|features\/ebpf\/lessonExport)\.ts$/);
    const source = await frontend(file);
    assert.doesNotMatch(source, /\b(?:fetch|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|eval|WebAssembly|Function|Worker|require)\b|\bimport\s*\(/);
    for (const [, path] of source.matchAll(/(?:^import\s+(?:[^;]*?\s+from\s+)?|^export\s+(?:\*|\{[^}]*\})\s+from\s+)["']([^"']+)["']/gm)) {
      if (path === "./task-payload-catalog.json") continue;
      assert.ok(path.startsWith("."), path);
      const url = new URL(path + ".ts", "file:///src/" + file);
      assert.ok(url.pathname.startsWith("/src/"));
      pending.push(url.pathname.slice(5));
    }
  }
  for (const path of ["domainPacks/ebpfTeaching.ts", "domainPacks/releaseReview.ts",
    "domainPacks/meetingMinutes.ts", "features/tasks/taskDraft.ts", "features/tasks/payloadJson.ts"]) {
    assert.ok(seen.has(path), "graph includes " + path);
  }
});
