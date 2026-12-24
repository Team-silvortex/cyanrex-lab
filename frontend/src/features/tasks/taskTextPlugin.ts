import { decodePayloadJson, invalid, object } from "./payloadJson";
import { addPayloadItem, createTaskDraft, serializeTaskDraft, updateTaskTitle, type TaskDraft } from "./taskDraft";
import { isBuiltinName } from "../../domainPacks/builtins";
import { isCompatible, parsePlatformRules, type PlatformRules } from "./pluginPlatform";

export const MAX_PLUGIN_MANIFEST_BYTES = 16 * 1024;
const MAX_INPUT_BYTES = 256 * 1024;
type Permission = "selected-json.preview" | "draft.replace";
type Output = Readonly<{ field: string; id: string; filename: string; optional: boolean }>;
export type TaskTextPlugin = Readonly<{
  kind: "external";
  id: string;
  name: string;
  version: number;
  title: string;
  platforms?: PlatformRules;
  permissions: readonly Permission[];
  titleField: string;
  maxInputBytes: number;
  outputs: readonly Output[];
}>;

// Only use immutable copies produced here. A caller's lookalike may have getters or custom iterators.
// File fingerprints stay outside the portable plugin and draft. A parsed descriptor alone
// has no evidence of a file match, even when its fields equal a reviewed descriptor's.
const parsed = new WeakMap<TaskTextPlugin, string | null>();

export function isParsedTaskTextPlugin(plugin: TaskTextPlugin): boolean {
  return parsed.has(plugin);
}

export function taskTextPluginSha256(plugin: TaskTextPlugin): string | null {
  return parsed.get(plugin) ?? null;
}

function fieldName(value: unknown): string {
  if (typeof value !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(value)
    || value === "prototype" || Object.hasOwn(Object.prototype, value)) invalid();
  return value;
}

function titledDraft(title: unknown): TaskDraft {
  if (typeof title !== "string" || !/[^\p{White_Space}\p{Cf}]/u.test(title)
    || /[\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(title)) invalid();
  return updateTaskTitle(createTaskDraft(), title);
}

function outputMappings(value: unknown, titleField: string): readonly Output[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) invalid();
  const fields = new Set([titleField]), files = new Set<string>();
  const outputs = value.map(item => {
    const { field, filename, optional } = object(item, ["field", "filename", "optional"], []);
    const id = fieldName(field);
    if (fields.has(id) || typeof optional !== "boolean" || typeof filename !== "string"
      || !/^[a-z][a-z0-9-]{0,63}\.txt$/.test(filename) || files.has(filename)) invalid();
    fields.add(id);
    files.add(filename);
    return Object.freeze({ field: id, id, filename, optional });
  });
  if (outputs.every(item => item.optional)) invalid();
  return Object.freeze(outputs);
}

/** A description of selected text fields only. Requested permissions are never grants. */
export function parseTaskTextPlugin(bytes: Uint8Array): TaskTextPlugin {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_PLUGIN_MANIFEST_BYTES) invalid();
    const manifest = object(decodePayloadJson(bytes, ["version", "pluginVersion"]));
    const restricted = manifest.version === 2;
    object(manifest, ["format", "version", "name", "pluginVersion", "title", "permissions", "titleField",
      "outputs", ...(restricted ? ["platforms"] : [])], []);
    const { name, pluginVersion, permissions } = manifest;
    if (manifest.format !== "cyanrex.text-plugin" || (!restricted && manifest.version !== 1) || typeof pluginVersion !== "number"
      || typeof name !== "string" || name.length > 128 || !name.includes(".")
      || name.split(".").some(part => !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(part))
      || isBuiltinName(name)) invalid();
    if (!Array.isArray(permissions) || !permissions.includes("selected-json.preview")
      || permissions.some(item => item !== "selected-json.preview" && item !== "draft.replace")
      || new Set(permissions).size !== permissions.length) invalid();
    const titleField = fieldName(manifest.titleField);
    const plugin: TaskTextPlugin = Object.freeze({
      kind: "external", id: "external-" + name, name, version: pluginVersion,
      ...(restricted ? { platforms: parsePlatformRules(manifest.platforms) } : {}),
      title: titledDraft(manifest.title).title, permissions: Object.freeze(permissions),
      titleField, maxInputBytes: MAX_INPUT_BYTES, outputs: outputMappings(manifest.outputs, titleField),
    });
    parsed.set(plugin, null);
    return plugin;
  } catch {
    // Never surface JSON excerpts or the raw manifest in diagnostics.
    return invalid();
  }
}

/** Parse and fingerprint one snapshot. No filename, grant, input document or reserialization enters the digest. */
export async function reviewTaskTextPlugin(bytes: Uint8Array, reading: AbortSignal, lifetime: AbortSignal): Promise<TaskTextPlugin> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_PLUGIN_MANIFEST_BYTES) invalid();
  const snapshot = new Uint8Array(bytes);
  const plugin = parseTaskTextPlugin(snapshot);
  const failure = () => new Error("taskDraft.readFailed");
  if (reading.aborted || lifetime.aborted) throw failure();
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return plugin;
  // Web Crypto has no cancellation parameter. Stop waiting on retirement and ignore late completion.
  let stop!: () => void;
  const interrupted = new Promise<never>((_, reject) => { stop = () => reject(failure()); });
  const timer = setTimeout(stop, 10_000);
  reading.addEventListener("abort", stop, { once: true });
  lifetime.addEventListener("abort", stop, { once: true });
  try {
    const digest = await Promise.race([subtle.digest("SHA-256", snapshot), interrupted]);
    if (reading.aborted || lifetime.aborted || !(digest instanceof ArrayBuffer) || digest.byteLength !== 32) throw failure();
    parsed.set(plugin, Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""));
    return plugin;
  } catch {
    throw failure();
  } finally {
    clearTimeout(timer);
    reading.removeEventListener("abort", stop);
    lifetime.removeEventListener("abort", stop);
  }
}

/** Prepare a preview without applying it to any workspace. Every output is inert plain text. */
export function prepareTextPluginDraft(plugin: TaskTextPlugin, bytes: Uint8Array): TaskDraft {
  try {
    if (!parsed.has(plugin) || !isCompatible(plugin.platforms)
      || !(bytes instanceof Uint8Array) || bytes.byteLength > plugin.maxInputBytes) invalid();
    const fields = object(decodePayloadJson(bytes), [plugin.titleField], plugin.outputs.map(item => item.field));
    let draft = titledDraft(fields[plugin.titleField]);
    for (const { field, id, filename, optional } of plugin.outputs) {
      if (!Object.hasOwn(fields, field)) {
        if (optional) continue;
        invalid();
      }
      const text = fields[field];
      if (typeof text !== "string") invalid();
      if (!/[^\t\n\r\p{Z}]/u.test(text)) {
        if (optional) continue;
        invalid();
      }
      draft = addPayloadItem(draft, { id, revision: 1, kind: "text", filename, language: "plaintext", text });
    }
    serializeTaskDraft(draft);
    return draft;
  } catch {
    return invalid();
  }
}
