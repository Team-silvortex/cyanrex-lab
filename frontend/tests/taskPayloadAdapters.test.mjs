import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";

// Match the bundler's extensionless imports without transforming the application source.
const resolver = registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL?.includes("/src/features/tasks/") && /^\.\/\w+$/.test(specifier)) {
    return nextResolve(specifier + ".ts", context);
  }
  return nextResolve(specifier, context);
} });
let api, plugins, access;
try {
  api = await import("../src/features/tasks/taskPayloadAdapters.ts");
  plugins = await import("../src/features/tasks/taskTextPlugin.ts");
  access = await import("../src/features/tasks/taskPluginAccess.ts");
}
finally { resolver.deregister(); }
const { prepareTaskPayload: prepare, TASK_PAYLOAD_ADAPTERS: adapters } = api;
const meeting = "cyanrex.meeting-minutes", gate = "gewyvern.release-gate", limit = 262144;
const file = path => readFile(new URL("../../" + path, import.meta.url));
const notes = await file("engine/tests/fixtures/meeting-minutes.json");
const report = await file("engine/tests/fixtures/gewyvern/release-gate.json");
const json = value => Buffer.from(JSON.stringify(value));
const invalid = fn => assert.throws(fn, { name: "Error", message: "taskDraft.invalid" });
const reject = (name, text) => invalid(() => prepare(name, 1, Buffer.from(text)));

test("only a reviewed live entry can preview and then request replacement; regrant never revives an old read", async () => {
  const store = access.createTaskPluginAccess();
  const bytes = await file("examples/worklog-plugin.json");
  const plugin = plugins.parseTaskTextPlugin(bytes);
  assert.throws(() => store.add({ ...plugin }), /pluginInvalid/);
  const blocked = store.add(plugin);
  assert.ok(Object.isFrozen(blocked));
  assert.equal(store.permit(blocked), undefined);
  assert.throws(() => store.change(blocked, "replace"));
  const preview = store.change(blocked, "preview");
  assert.equal(store.permit(preview).aborted, false);
  assert.equal(store.permit(preview, "unknown"), undefined);
  assert.equal(store.permit(preview, "replace"), undefined);
  assert.equal(store.permit({ ...preview, access: "replace" }), undefined);
  assert.throws(() => store.change(blocked, "preview"));
  const oldRead = store.permit(preview);
  const replace = store.change(preview, "replace");
  assert.ok(oldRead.aborted);
  const oldGrant = store.permit(replace, "replace");
  const denied = store.change(replace, "revoke");
  assert.ok(oldGrant.aborted);
  const again = store.change(denied, "preview");
  assert.equal(store.permit(replace), undefined);
  assert.equal(store.permit(again, "replace"), undefined);
  const pending = store.permit(again);
  store.change(again, "remove");
  assert.ok(pending.aborted);
  const reinstalled = store.add(plugins.parseTaskTextPlugin(bytes));
  assert.equal(store.permit(reinstalled), undefined);
  assert.throws(() => store.change(again, "replace"));
});

test("plugin limits, upgrades and clearing the draft cannot transfer permissions", async () => {
  const data = JSON.parse(await file("examples/worklog-plugin.json"));
  const make = patch => plugins.parseTaskTextPlugin(json({ ...data, ...patch }));
  const store = access.createTaskPluginAccess();
  const first = store.add(make({ permissions: ["selected-json.preview"] }));
  const preview = store.change(first, "preview");
  assert.throws(() => store.change(preview, "replace"));
  assert.throws(() => store.add(make({ pluginVersion: 2 })), /pluginDuplicate/);
  for (let i = 1; i < 8; i++) store.add(make({ name: "example.item" + i }));
  assert.throws(() => store.add(make({ name: "example.last" })), /pluginLimit/);
  const read = store.permit(preview);
  store.clear();
  assert.ok(read.aborted);
  assert.equal(store.entries().length, 0);
  assert.throws(() => store.change(preview, "replace"));
  assert.equal(store.add(make({ pluginVersion: 2 })).access, "blocked");
});

test("independent mappings keep their positions and grants when another plugin is revoked", async () => {
  const data = JSON.parse(await file("examples/worklog-plugin.json"));
  const store = access.createTaskPluginAccess();
  const a = store.add(plugins.parseTaskTextPlugin(json(data)));
  const b = store.add(plugins.parseTaskTextPlugin(json({ ...data, name: "example.other" })));
  const second = store.change(b, "preview");
  const pending = store.permit(second);
  const first = store.change(a, "preview");
  const blocked = store.change(first, "revoke");
  assert.deepEqual(store.entries(), [blocked, second]);
  assert.equal(store.permit(second), pending);
  assert.equal(pending.aborted, false);
});

test("the browser advertises the same frozen descriptors and ordered output files as Rust", async () => {
  const catalog = JSON.parse(await file("engine/src/domain_packs/task-payload-catalog.json"));
  assert.deepEqual(adapters, catalog.plugins);
  assert.equal(api.TASK_PAYLOAD_INPUT, catalog.input);
  assert.ok(Object.isFrozen(adapters));
  assert.deepEqual(adapters.map(({ name, version, maxInputBytes }) => ({ name, version, maxInputBytes })),
    [meeting, gate].map(name => ({ name, version: 1, maxInputBytes: limit })));
  for (const adapter of adapters) {
    assert.ok([adapter, adapter.outputs, ...adapter.outputs].every(Object.isFrozen));
    const draft = prepare(adapter.name, adapter.version, adapter.name === meeting ? notes : report);
    assert.equal(draft.format, catalog.output);
    assert.equal(draft.version, catalog.outputVersion);
    assert.deepEqual(draft.payload.map(({ id, filename, language }) => ({ id, filename, language })),
      adapter.outputs.map(({ id, filename }) => ({ id, filename, language: catalog.language })));
    assert.throws(() => { adapter.outputs[0].filename = "other.txt"; }, TypeError);
  }
});

test("the frozen input list requires an exact explicit name and version", () => {
  for (const version of [0, 2, "1", null, NaN]) invalid(() => prepare(meeting, version, notes));
  for (const name of ["", "unknown", meeting + " ", gate]) invalid(() => prepare(name, 1, notes));
  invalid(() => prepare(meeting, 1, report));
  invalid(() => prepare(meeting, 1, notes.buffer));
});

for (const [name, input, example] of [[meeting, notes, "meeting-minutes"], [gate, report, "gewyvern-review"]]) {
  test(name + " projects the Rust fixture into the same immutable editable draft", async () => {
    const expected = await file("examples/" + example + ".json");
    const draft = prepare(name, 1, input);
    assert.deepEqual(draft, JSON.parse(expected));
    assert.ok([draft, draft.payload, ...draft.payload].every(Object.isFrozen));
    invalid(() => prepare(name, 1, expected));
    const padded = Buffer.alloc(limit, 32);
    input.copy(padded);
    assert.deepEqual(prepare(name, 1, padded), draft);
    assert.throws(() => prepare(name, 1, Buffer.concat([padded, Buffer.from(" ")])),
      { name: "Error", message: "taskDraft.tooLarge" });
    reject(name, "\ufeff" + input);
    reject(name, input + "{}");
    // A replacement character would still yield valid JSON in this string value.
    const damaged = Buffer.from(input);
    damaged[damaged.indexOf(name === meeting ? "Workshop" : "private-check")] = 0xff;
    reject(name, damaged);
  });
}

test("minutes preserve exact plain text, omitting only blank optional follow-up", () => {
  const minutes = '📝\t{"title":"private","title":"again"}\r\n<script>text</script>\n';
  for (const actions of [undefined, "", " \t\r\n\u3000"]) {
    const draft = prepare(meeting, 1, json({ title: "Notes", minutes, actions }));
    assert.equal(draft.payload.length, 1);
    assert.equal(draft.payload[0].text, minutes);
  }
  for (const patch of [{ title: " " }, { title: "中".repeat(86) }, { minutes: "\n" }, { actions: null },
    { actions: "\u0085" }, { minutes: "a\u0000" }, { actions: "\udc00" }, { plugin: gate }, { owner: 1 }]) {
    reject(meeting, json({ title: "Team", minutes, ...patch }));
  }
  reject(meeting, '{"title":"private","minutes":"ok","min\\u0075tes":"ok"}');
  reject(meeting, '{"title":"private","minutes":"ok","actions":"","actions":""}');
  reject(meeting, '{"private":');
  reject(meeting, '["private","ok"]');
});

test("version token and all object keys and strings are checked before lossy projection", () => {
  const raw = report.toString();
  for (const token of ["1.0", "1e0", "1.00000000000000001", '"1"', "2"]) {
    reject(gate, raw.replace('"schema_version": 1', '"schema_versi\\u006fn": ' + token));
  }
  reject(gate, raw.replace('"ok": true', '"ok":false,"\\u006fk":true'));
  reject(gate, raw.replace('"stages": {', '"stages": {"build_packages":true,'));
  reject(gate, raw.replace('"remote": null', '"remote": null,"x":[{"a":1,"a":2}]'));
  reject(gate, raw.replace('"remote": null', '"remote": null,"x":' + "[".repeat(128) + "]".repeat(128)));
  reject(gate, raw.replace('"next_step"', '"\\ud800"'));
  reject(gate, raw.replace("private-follow-up", "\\udc00"));
});

test("only documented status pairs and consistent stage flags can contribute to a report", () => {
  const value = JSON.parse(report);
  for (const [posture, signal] of [["incomplete", "needs_review"], ["local_only", "remote_missing"],
    ["partial", "followup_required"], ["watch", "timing_watch"], ["blocked_external", "apple_credentials_blocked"]]) {
    Object.assign(value.extra, { gate_posture: posture, ship_signal: signal });
    assert.ok(prepare(gate, 1, json(value)).payload[0].text.includes("ship_signal = " + signal));
  }
  for (const patch of [{ command: "private" }, { name: null }, { checks: [1] }, { owner: "private" },
    { ok: "true" }, { checks: ["build_packages_in_container"] }, { extra: null },
    { extra: { ...value.extra, ship_signal: "ready" } }, { extra: { ...value.extra, remote: [] } },
    { extra: { ...value.extra, stages: { ...value.extra.stages, build_packages: 0 } } }]) {
    reject(gate, json({ ...value, ...patch }));
  }
});

test("ready requires all local checks and remote evidence, and exposes only a summary", () => {
  const value = JSON.parse(report);
  Object.assign(value.extra, { gate_posture: "full", ship_signal: "ready", remote: { host: "private" } });
  value.checks = ["release_container_check", "three_module_stack_smoke", "debugger_cross_validation",
    "pathological_container_validation", "remote_linux_host_validation"];
  for (const key of value.checks) value.extra.stages[key] = true;
  value.extra.stages.private_new_stage = true;
  const draft = prepare(gate, 1, json(value));
  assert.match(draft.payload[0].text, /Unverified[^]*ready\nstages reported = 5\/6/);
  assert.doesNotMatch(JSON.stringify(draft), /private/);
  value.extra.stages.build_packages = true;
  value.checks.push("build_packages_in_container");
  assert.match(prepare(gate, 1, json(value)).payload[0].text, /6\/6/);
  reject(gate, json({ ...value, ok: false }));
  reject(gate, json({ ...value, extra: { ...value.extra, remote: null } }));
  value.extra.stages.release_container_check = false;
  value.checks.shift();
  reject(gate, json(value));
});

const { parseTaskTextPlugin: parsePlugin, prepareTextPluginDraft: project, MAX_PLUGIN_MANIFEST_BYTES } = plugins;
const manifest = await file("examples/worklog-plugin.json");
const worklog = await file("examples/worklog-input.json");
const pluginWith = changes => parsePlugin(json({ ...JSON.parse(manifest), ...changes }));
const preview = "selected-json.preview", replace = "draft.replace";

test("the external work log maps only selected text, in declaration order, without changing built-ins", () => {
  const plugin = parsePlugin(manifest);
  assert.deepEqual(plugin, {
    kind: "external", id: "external-example.worklog", name: "example.worklog", version: 1, title: "Work log",
    permissions: [preview, replace], titleField: "subject", maxInputBytes: limit,
    outputs: [{ id: "summary", field: "summary", filename: "summary.txt", optional: false },
      { id: "next", field: "next", filename: "next.txt", optional: true }],
  });
  assert.ok([plugin, plugin.permissions, plugin.outputs, ...plugin.outputs].every(Object.isFrozen));
  const draft = project(plugin, worklog);
  assert.deepEqual(draft, { format: "cyanrex.task-draft", version: 1, title: "Weekly update", payload: [
    { id: "summary", filename: "summary.txt", kind: "text", language: "plaintext", revision: 1,
      text: "Documentation is ready." },
    { id: "next", filename: "next.txt", kind: "text", language: "plaintext", revision: 1,
      text: "Review the draft." },
  ] });
  assert.ok([draft, draft.payload, ...draft.payload].every(Object.isFrozen));
  invalid(() => prepare(plugin.name, plugin.version, worklog));
  let read = false;
  invalid(() => project({ ...plugin, get outputs() { read = true; return plugin.outputs; } }, worklog));
  assert.equal(read, false);
});

test("preview is required, replace is optional and no undeclared permissions or fields are accepted", () => {
  for (const permissions of [[preview], [replace, preview]]) {
    assert.deepEqual(project(pluginWith({ permissions }), worklog), project(parsePlugin(manifest), worklog));
  }
  for (const permissions of [[], null, preview, [replace], [preview, preview], [preview, "private"],
    [preview, replace, replace], [preview, { name: replace }]]) invalid(() => pluginWith({ permissions }));
  for (const patch of [{ format: "other" }, { version: 2 }, { code: "private" }, { url: "private" },
    { maxInputBytes: 1 }, { pluginVersion: 0 }, { pluginVersion: "1" }, { titleField: "summary" },
    { titleField: "__proto__" }, { titleField: "constructor" }, { titleField: "unsafe.path" }]) {
    invalid(() => pluginWith(patch));
  }
  for (const name of [meeting, gate, "cyanrex.future", "gewyvern.private", "worklog", ".log",
    "Example.work", "example..log", "example.log\n", "a.例", "a." + "b".repeat(128)]) invalid(() => pluginWith({ name }));
  for (const title of [" ", "x\ny", "x\u202ey", "x\u2066y", "\u200b", "文".repeat(86)]) {
    invalid(() => pluginWith({ title }));
  }
});

test("strict decoding rejects ambiguous integer spellings, keys and bytes even before conversion", () => {
  assert.equal(MAX_PLUGIN_MANIFEST_BYTES, 16384);
  const plugin = parsePlugin(manifest);
  const raw = JSON.stringify(JSON.parse(manifest));
  assert.equal(pluginWith({ pluginVersion: Number.MAX_SAFE_INTEGER }).version, Number.MAX_SAFE_INTEGER);
  for (const field of ["version", "pluginVersion"]) {
    for (const token of ["1e0", "1.0", "1.000000000000000001", "-1", "9007199254740992"]) {
      invalid(() => parsePlugin(Buffer.from(raw.replace('"' + field + '":1', '"' + field + '":' + token))));
    }
  }
  for (const source of [raw.replace('"version":1', '"version":1,"\\u0076ersion":1'),
    raw.replace('"field":"next"', '"field":"x","f\\u0069eld":"next"'), raw.replace("Work log", "\\udc00")]) {
    invalid(() => parsePlugin(Buffer.from(source)));
  }
  for (const [read, input, cap, label] of [[parsePlugin, manifest, 16384, "Work log"],
    [bytes => project(plugin, bytes), worklog, limit, "Weekly update"]]) {
    const padded = Buffer.alloc(cap, 32);
    input.copy(padded);
    assert.deepEqual(read(padded), read(input));
    invalid(() => read(Buffer.concat([padded, Buffer.from(" ")])));
    invalid(() => read(Buffer.from("\ufeff" + input)));
    invalid(() => read(Buffer.from('{"private":')));
    invalid(() => read(input.buffer));
    const damaged = Buffer.from(input);
    damaged[damaged.indexOf(label)] = 255;
    invalid(() => read(damaged));
  }
});

test("output fields and filenames are unique, simple and limited to eight plain text items", () => {
  const [first, second] = JSON.parse(manifest).outputs;
  const eight = Array.from({ length: 8 }, (_, i) => ({ field: "item" + i, filename: "item-" + i + ".txt", optional: i > 0 }));
  const all = pluginWith({ outputs: eight });
  const input = Object.fromEntries(eight.map(({ field }) => [field, field]).reverse());
  assert.deepEqual(project(all, json({ subject: "Ordered", ...input })).payload.map(item => item.text),
    eight.map(({ field }) => field));
  for (const outputs of [[], [second], [...eight, second], [first, first], [{ ...first, optional: 0 }],
    [first, { ...second, filename: first.filename }], [first, { ...second, field: first.field }],
    [{ ...first, field: "subject" }], [{ ...first, language: "private" }], [null]]) {
    invalid(() => pluginWith({ outputs }));
  }
  for (const field of ["__proto__", "prototype", "constructor", "a.b", "a[0]", "a\n", "a".repeat(65)]) {
    invalid(() => pluginWith({ outputs: [{ ...first, field }] }));
  }
  for (const filename of ["../x.txt", "x.js", "x.TXT", "x.txt\n", "x.txt.txt", "a".repeat(65) + ".txt"]) {
    invalid(() => pluginWith({ outputs: [{ ...first, filename }] }));
  }
});

test("only declared flat strings map to editable text and schema_version may be an ordinary field", () => {
  const plugin = pluginWith({ permissions: [preview], titleField: "schema_version" });
  const summary = '📝\t{"a":1,"a":2}\r\n<script>plain text</script>\n';
  const input = { schema_version: "Text title", summary };
  for (const next of [undefined, "", "\t \r\n　"]) {
    const draft = project(plugin, json({ ...input, next }));
    assert.equal(draft.payload.length, 1);
    assert.equal(draft.payload[0].text, summary);
  }
  for (const patch of [{ summary: undefined }, { summary: " " }, { summary: ["private"] }, { next: null },
    { next: 1 }, { next: "\u0085" }, { next: { text: "private" } }, { next: "\ud800" }, { owner: "private" },
    { schema_version: 1 }, { schema_version: "" }, { schema_version: "x\u202e" }]) {
    invalid(() => project(plugin, json({ ...input, ...patch })));
  }
  invalid(() => project(plugin, Buffer.from('{"schema_version":"ok","summary":"private","summ\\u0061ry":"ok"}')));
});
