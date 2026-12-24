import assert from "node:assert/strict";
import test from "node:test";
import { file, invalid, json, withPayloadImports } from "./helpers/taskPayloadFixtures.mjs";

const [plugins, access, review] = await withPayloadImports(() => Promise.all([
  import("../src/features/tasks/taskTextPlugin.ts"), import("../src/features/tasks/taskPluginAccess.ts"),
  import("../src/features/tasks/taskPluginReview.ts"),
]));
const profile = JSON.parse(await file("examples/worklog-plugin.json"));
const rules = { supported: ["linux", "macos", "android"], blocked: ["android"] };
const parse = patch => plugins.parseTaskTextPlugin(json({ ...profile, version: 2, platforms: rules, ...patch }));
const input = await file("examples/worklog-input.json");

test("OS constraints use their own manifest version, immutable rules and a closed vocabulary", () => {
  const plugin = parse();
  assert.deepEqual(plugin.platforms, rules);
  assert.ok([plugin.platforms, plugin.platforms.supported, plugin.platforms.blocked].every(Object.isFrozen));
  for (const platforms of [null, [], {}, undefined, { supported: ["linux"] }, { ...rules, extra: true },
    { ...rules, supported: [] }, { ...rules, supported: ["Linux", "android"] },
    { ...rules, supported: ["linux", "android", "linux"] }, { ...rules, blocked: ["macos", "macos"] },
    { ...rules, blocked: ["ios"] }, { ...rules, blocked: "linux" }, { ...rules, supported: [null] },
    { ...rules, supported: ["android", "__proto__"] }, { ...rules, blocked: ["unknown"] }]) {
    invalid(() => parse({ platforms }));
  }
  invalid(() => parse({ version: 1 }));
  invalid(() => parse({ version: 3 }));
  invalid(() => parse({ permissions: ["selected-json.preview", "system.run"] }));
  invalid(() => parse({ command: "example" }));
  invalid(() => parse({ name: "gewyvern.other" }));
  invalid(() => parse({ name: "cyanrex.other" }));
  invalid(() => plugins.parseTaskTextPlugin(Buffer.from(JSON.stringify({...profile,version:2,platforms:rules})
    .replace('"blocked":', '"blocked":[], "bl\\u006fcked":'))));
});

test("identity hints distinguish mobile browsers, ChromeOS and ambiguous desktop strings", async () => {
  const { detectPlatform } = await withPayloadImports(() => import("../src/features/tasks/pluginPlatform.ts"));
  for (const [name, hints] of [
    ["linux", { platform: "Linux x86_64" }], ["macos", { platform: "MacIntel", maxTouchPoints: 0 }],
    ["windows", { platform: "Win32" }], ["windows", { userAgentData: { platform: "Windows" } }],
    ["ios", { platform: "MacIntel", maxTouchPoints: 5 }], ["ios", { userAgent: "Mozilla/5.0 (iPhone)" }],
    ["android", { userAgentData: { platform: "Android" }, platform: "Linux armv8l" }],
    ["android", { platform: "Linux x86_64", userAgent: "Mozilla/5.0 (Linux; Android 15)" }],
    ["chromeos", { userAgent: "Mozilla/5.0 (X11; CrOS x86_64)", platform: "Linux x86_64" }],
    ["unknown", { userAgentData: { platform: "Windows" }, userAgent: "(X11; Linux x86_64)" }],
    ["unknown", { userAgentData: { platform: "Unrecognized" }, platform: "Linux x86_64" }],
    ["unknown", { platform: "Linuxian" }], ["unknown", {}], ["unknown", null],
    ["chromeos", { userAgentData: { platform: "Chrome OS" }, platform: "Linux x86_64" }],
    ["unknown", { userAgentData: { platform: "Linux" }, userAgent: "Mozilla/5.0 (Linux; Android 15)" }],
    ["unknown", { userAgentData: { platform: "Android" }, platform: "Win32" }],
    ["unknown", { userAgentData: { platform: "macOS" }, platform: "MacIntel", maxTouchPoints: 5 }],
    ["unknown", { userAgentData: { platform: "iOS" }, platform: "Win32" }],
  ]) assert.equal(detectPlatform(hints), name, JSON.stringify(hints));
});

test("blocked, unsupported and unidentified viewers can inspect, update and remove, never process", async t => {
  let platform = "Android";
  t.mock.getter(globalThis, "navigator", () => ({ userAgentData: { platform } }));
  const { pluginAvailability } = await withPayloadImports(() => import("../src/features/tasks/pluginPlatform.ts"));
  const store = access.createTaskPluginAccess();
  const installed = store.add(parse());
  for (const [os, status] of [["Android", "blocked"], ["Windows", "unsupported"], ["", "unknown"]]) {
    platform = os;
    assert.equal(pluginAvailability(installed.plugin.platforms), status);
    assert.throws(() => store.change(installed, "preview"), /pluginExpired/);
    assert.equal(store.permit(installed), undefined);
    invalid(() => plugins.prepareTextPluginDraft(installed.plugin, input));
    assert.equal(pluginAvailability(undefined), "portable");
  }
  platform = "Linux";
  assert.equal(pluginAvailability(installed.plugin.platforms), "available");
  const entry = store.change(store.change(installed, "preview"), "replace");
  assert.ok(store.permit(entry, "replace"));
  assert.equal(plugins.prepareTextPluginDraft(entry.plugin, input).payload.length, 2);
  platform = "Android";
  assert.equal(store.permit(entry), undefined);
  assert.equal(store.permit(entry, "replace"), undefined);
  const next = parse({ pluginVersion: 2, platforms: { ...rules, blocked: [] } });
  const rows = review.comparePluginDetails(entry, next, key => key);
  assert.match(rows.find(row => row.label === "taskDraft.pluginCurrent").value, /Android/);
  assert.notEqual(rows.find(row => row.label === "taskDraft.pluginCurrent").value,
    rows.find(row => row.label === "taskDraft.pluginSelected").value);
  const upgraded = store.upgrade(entry, next);
  assert.equal(upgraded.access, "blocked");
  assert.ok(store.change(upgraded, "preview"));
  store.clear();
  store.change(store.add(parse()), "remove");
  assert.equal(store.entries().length, 0);
});

test("v1 text mappings keep working without client OS hints", t => {
  t.mock.getter(globalThis, "navigator", () => undefined);
  const plugin = plugins.parseTaskTextPlugin(json(profile));
  assert.equal(Object.hasOwn(plugin, "platforms"), false);
  const store = access.createTaskPluginAccess();
  assert.ok(store.permit(store.change(store.add(plugin), "preview")));
  assert.equal(plugins.prepareTextPluginDraft(plugin, input).title, "Weekly update");
});

test("portable plugins do not read OS hints and unavailable browser APIs fail closed for restricted mappings", async t => {
  let reads = 0;
  t.mock.getter(globalThis, "navigator", () => { reads++; throw new Error("unavailable"); });
  const { pluginAvailability, platformLabel } = await withPayloadImports(() => import("../src/features/tasks/pluginPlatform.ts"));
  assert.equal(pluginAvailability(), "portable");
  assert.equal(platformLabel(undefined, key => key), "compat.portable");
  assert.equal(reads, 0);
  assert.equal(pluginAvailability(rules), "unknown");
  assert.equal(platformLabel(rules, key => key), "compat.unknown");
  assert.equal(platformLabel(rules, key => key, "ios"), "iOS / iPadOS · compat.unsupported");
  assert.equal(platformLabel(rules, key => key, "android"), "Android · compat.blocked");
  assert.equal(platformLabel(rules, key => key, "linux"), "Linux · compat.available");
  const details = review.describePlugin(parse(), key => key);
  assert.equal(details.find(row => row.label === "compat.system").value, "compat.unknown");
});

test("catalog and reviews list eligible and policy-blocked systems separately", async () => {
  const { platformDetails } = await withPayloadImports(() => import("../src/features/tasks/pluginPlatform.ts"));
  const t = key => key;
  assert.deepEqual(platformDetails(undefined, t), []);
  const visible = ["compat.supported · Linux, macOS", "compat.excluded · Android"];
  assert.deepEqual(platformDetails(rules, t), visible);
  assert.deepEqual(platformDetails({ ...rules, blocked: rules.supported }, t), ["compat.excluded · Linux, macOS, Android"]);
  const details = review.describePlugin(parse(), t);
  const lines = details.find(item => item.label === "taskDraft.pluginFields").value.split("\n");
  assert.deepEqual(lines.slice(0, 2), visible);
});
