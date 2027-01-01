import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const root = new URL("../src/i18n/", import.meta.url).href;
const resolver = registerHooks({ resolve(s, c, next) {
  return c.parentURL?.startsWith(root) && s.startsWith(".") && !/\.[cm]?[jt]sx?$/.test(s)
    ? next(new URL(`${s}.ts`, c.parentURL).href, c) : next(s, c);
} });
let translations, SUPPORTED_LOCALES, localizeLegacyText;
try {
  ({ translations, SUPPORTED_LOCALES } = await import("../src/i18n/translations.ts"));
  ({ localizeLegacyText } = await import("../src/i18n/legacyText.ts"));
} finally { resolver.deregister(); }
const flatten = (object, prefix = "", result = {}) => {
  for (const [key, value] of Object.entries(object)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") result[full] = value; else flatten(value, full, result);
  }
  return result;
};
const english = flatten(translations.en);
const parameters = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

test("Lese assembly distinguishes source order, review, and write outcomes in every interface language", () => {
  const keys = ["name", "handoff", "scope", "mode", "combine", "index", "combineName", "indexName",
    "filename", "sources", "order", "selectAll", "clear", "selected", "select", "moveUp", "moveDown",
    "moved", "preview", "nameInvalid", "nameTaken", "confirmCombine", "confirmIndex", "reviewCombine",
    "reviewIndex", "result", "running", "verifying", "verified", "stopped", "retained", "failed", "edit",
    "next", "removed", "orderHint"];
  const fields = { selected: ["count"], moveUp: ["name"], moveDown: ["name"], moved: ["name", "position"] };
  const outcomes = ["running", "verifying", "verified", "stopped", "retained", "failed", "removed"];
  const notices = {
    "zh-CN": { unsaved: /未保存/, duplicate: /重复添加/ },
    "zh-Hant": { unsaved: /未儲存/, duplicate: /重複新增/ },
    en: { unsaved: /unsaved|not saved/i, duplicate: /twice|duplicate/i },
    es: { unsaved: /falta guardar|sin guardar/i, duplicate: /dos veces|duplicar/i },
    ja: { unsaved: /保存していません|未保存/, duplicate: /重複|二重/ },
    ko: { unsaved: /저장되지 않|저장하지 않/, duplicate: /중복|두 번/ },
  };
  for (const { code } of SUPPORTED_LOCALES) {
    const messages = translations[code].assembly;
    assert.ok(messages, code);
    assert.deepEqual(Object.keys(messages).sort(), [...keys].sort(), code);
    for (const key of keys) {
      const label = `${code}.assembly.${key}`;
      assert.ok(messages[key]?.trim(), label);
      assert.deepEqual(parameters(messages[key]), fields[key] ?? [], label);
      if (code !== "en") assert.notEqual(messages[key], translations.en.assembly[key], label);
      if (code === "ko") assert.match(messages[key], /[\uac00-\ud7a3]/u, label);
    }
    for (const key of ["name", "confirmCombine", "confirmIndex"]) assert.match(messages[key], /Lese/, code);
    for (const key of ["combineName", "indexName"]) assert.match(messages[key], /^[^/\\]+\.txt$/, code);
    assert.match(messages.nameInvalid, /\.txt/, code);
    for (const [left, right] of [["combine", "index"], ["combineName", "indexName"], ["selectAll", "clear"],
      ["moveUp", "moveDown"], ["confirmCombine", "confirmIndex"], ["reviewCombine", "reviewIndex"],
      ["nameInvalid", "nameTaken"], ["edit", "next"]]) {
      assert.notEqual(messages[left], messages[right], `${code}.assembly.${left}/${right}`);
    }
    assert.equal(new Set(outcomes.map(key => messages[key])).size, outcomes.length, code);
    assert.match(messages.verified, notices[code].unsaved, `${code}.assembly.verified`);
    assert.match(messages.retained, notices[code].duplicate, `${code}.assembly.retained`);
  }
});

test("Lese body revisions distinguish review, write and recovery in every interface language", () => {
  const keys = ["name", "scope", "mode", "append", "replace", "find", "replacement", "paragraph",
    "preview", "matches", "noMatch", "unchanged", "invalid", "unavailable", "revise", "warning",
    "modelWarning", "reviewModel", "original", "proposed", "compare", "revision", "running", "verifying",
    "verified", "stopped", "retained", "failed", "stale", "takeover", "edit", "restore", "restored",
    "restoredWarning", "next", "handoff", "firstChange"];
  for (const { code } of SUPPORTED_LOCALES) {
    const messages = translations[code].bodyRevision;
    assert.ok(messages, code);
    for (const key of keys) {
      const label = `${code}.bodyRevision.${key}`;
      assert.ok(messages[key]?.trim(), label);
      if (code !== "en") assert.notEqual(messages[key], translations.en.bodyRevision[key], label);
    }
    for (const key of ["name", "revise", "reviewModel"]) assert.match(messages[key], /Lese/, code);
    assert.deepEqual(parameters(messages.matches), ["count"], code);
    assert.deepEqual(parameters(messages.revision), ["revision"], code);
    assert.deepEqual(parameters(messages.firstChange), ["line"], code);
    assert.notEqual(messages.warning, messages.modelWarning, code);
    assert.notEqual(messages.original, messages.proposed, code);
    const outcomes = ["verified", "stopped", "retained", "failed", "stale", "restored"];
    assert.equal(new Set(outcomes.map(key => messages[key])).size, outcomes.length, code);
  }
});

test("Korean is an explicit selectable locale with a complete independent dictionary", () => {
  assert.deepEqual(SUPPORTED_LOCALES.find(locale => locale.code === "ko"), { code: "ko", label: "한국어" });
  assert.ok(translations.ko, "persisted Korean preferences must resolve their own dictionary");
  assert.notEqual(translations.ko, translations.en);
  const korean = flatten(translations.ko);
  assert.equal(Object.keys(english).length, 1092);
  assert.deepEqual(Object.keys(korean).sort(), Object.keys(english).sort());
  for (const [key, value] of Object.entries(korean)) {
    assert.ok(value.trim(), key);
    assert.deepEqual(parameters(value), parameters(english[key]), key);
    assert.doesNotMatch(value, /[\u3040-\u30ff\u4e00-\u9fff]/u, `${key}: not copied Japanese/Chinese prose`);
  }
});

test("Korean translates critical identity safety editor and local-only notices rather than relying on English", () => {
  assert.ok(translations.ko);
  const korean = flatten(translations.ko);
  for (const key of ["layout.language", "layout.logoutFailed", "layout.roleTeacher", "auth.loginHintDefault",
    "auth.login", "dashboard.personal", "dashboard.personalLogin", "dashboard.personalHint",
    "dashboard.files", "dashboard.filesHint", "dashboard.filesLogin", "dashboard.localArea", "dashboard.localNotice",
    "classroom.discoveryHint", "classroom.joinImpact", "safety.title", "safety.running", "safety.failed", "safety.compilerTarget",
    "editor.localOnly", "editor.touchText", "editor.useTouch", "editor.useMonaco",
    "editorIntelligence.ariaLabel", "editorIntelligence.plainText", "editorIntelligence.snippets.rust.fn",
    "taskDraft.importFilesConfirm", "taskDraft.filesAdded", "draftAgent.scope", "draftAgent.revoke", "draftAgent.verified",
    "draftAgent.title", "draftAgent.append", "draftAgent.verify", "draftAgent.edit", "draftAgent.next", "draftAgent.takeOver", "draftAgent.interrupted",
    "events.manage", "events.data", "auth.loginHelp", "dashboard.guided", "draftAgent.reviewed", "draftAgent.guide", "draftAgent.visible", "draftAgent.input", "draftAgent.check", "textJob.guidance",
    "taskDraft.payloadImport", "taskDraft.payloadHintImport", "taskDraft.payloadSearch", "taskDraft.payloadNoResults",
    "taskDraft.payloadClearSearch", "taskDraft.payloadOptional", "taskDraft.payloadChoose", "taskDraft.payloadOutputs", "taskDraft.payloadLocal",
    "compat.system", "compat.available", "compat.unsupported", "compat.blocked", "compat.unknown", "compat.excluded",
    "textJob.name", "textJob.scope", "textJob.review", "textJob.profileNote", "textJob.privacy", "textJob.badResult",
    "textJob.compare", "textJob.numberHint",
    "taskDraft.pluginThirdParty", "taskDraft.pluginImportNote", "taskDraft.pluginBlocked", "taskDraft.pluginPreviewNote",
    "taskDraft.pluginReplaceNote", "taskDraft.pluginRevoke", "taskDraft.pluginRemoveNote", "taskDraft.pluginExpired",
    "taskDraft.pluginUpgradeNote", "taskDraft.pluginWrongName", "taskDraft.pluginConflict", "taskDraft.pluginNoHash", "taskDraft.pluginRestrict",
    "taskDraft.payloadEbpf", "taskDraft.payloadEbpfHint", "taskDraft.lessonHint", "taskDraft.lessonNotes", "taskDraft.lessonPrepare",
    "taskDraft.lessonDownload", "taskDraft.lessonReview", "taskDraft.lessonInvalid", "taskDraft.lessonStarted",
    "taskDraft.lessonDiagram", "taskDraft.lessonPrompt", "taskDraft.payloadExample", "taskDraft.payloadDownload", "taskDraft.payloadDownloadNote", "taskDraft.payloadExportInvalid",
    "safety.checkSha256", "safety.sha256Hint", "safety.sha256Match", "safety.sha256Mismatch",
    "settings.verifyBeforeSave", "learn.documentFallback", "learn.contents",
    "aiAgents.endpointHint", "aiAgents.credentialRef", "runtimeText.missingGpl", "runtimeText.cHoverPass",
    "helper.explicitCheckHint", "helper.checkFailed", "settings.runnerSourceCheckout",
    "settings.runnerOfflinePackage", "settings.runnerEnvironmentCheck"]) {
    assert.match(korean[key], /[\uac00-\ud7a3]/u, key);
    assert.notEqual(korean[key], english[key], key);
  }
});

test("Korean legacy presentation retains literal code protocol identities and teacher text boundaries", () => {
  assert.ok(translations.ko);
  const korean = flatten(translations.ko);
  const t = (key, variables = {}) => {
    assert.ok(key in korean, key);
    return korean[key].replace(/\{(\w+)\}/g, (_, name) => String(variables[name]));
  };
  const result = localizeLegacyText("Run did not complete successfully (stage: compile).", t);
  assert.match(result, /[\uac00-\ud7a3]/u); assert.ok(result.includes("compile"));
  assert.match(localizeLegacyText("Missing GPL license declaration", t), /[\uac00-\ud7a3]/u);
  assert.equal(korean["aiAgents.protocols.openai_responses"], english["aiAgents.protocols.openai_responses"]);
  assert.equal(korean["terminal.moduleNamePlaceholder"], english["terminal.moduleNamePlaceholder"]);
  for (const raw of ["clang raw diagnostic: unexpected token", "// Private Korean code: 한글", "teacher's original comment"])
    assert.equal(localizeLegacyText(raw, t), raw);
});
