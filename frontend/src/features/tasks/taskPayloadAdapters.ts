import { addPayloadItem, createTaskDraft, snapshotTaskDraft, updateTaskTitle, type TaskDraft } from "./taskDraft";
import { decodePayloadJson, invalid } from "./payloadJson";
import { bindPayloadCatalog } from "./payloadConverter";
import { converters } from "../../domainPacks/builtins";
import manifest from "./task-payload-catalog.json" with { type: "json" };

// Standalone builds ship the exact JSON from the Rust CLI's --list-json.
const builtins = bindPayloadCatalog(manifest, converters);
const defaultLanguage = manifest.language;
export const TASK_PAYLOAD_ADAPTERS = Object.freeze(builtins.map(entry => entry.schema));
export type TaskPayloadAdapter = typeof TASK_PAYLOAD_ADAPTERS[number];
export type PayloadDownload = (adapter: TaskPayloadAdapter) => (() => void) | undefined;
export const TASK_PAYLOAD_INPUT = manifest.input;

// Only an exact, immutable host descriptor can reach these built-in operations.
// A plugin manifest, display name or user-supplied schema cannot opt in.
const exchange = (adapter: TaskPayloadAdapter) => builtins.find(entry => entry.schema === adapter)?.exchange;
export const hasTaskPayloadExample = (adapter: TaskPayloadAdapter) => Boolean(exchange(adapter));

export function taskPayloadExample(adapter: TaskPayloadAdapter, t: (key: string) => string) {
  const format = exchange(adapter);
  if (!format) invalid();
  return new TextEncoder().encode(format.example(t));
}

/** Check only local slot metadata when rendering the catalog. Text is read on explicit export. */
export function canExportTaskPayload(adapter: TaskPayloadAdapter, draft: TaskDraft): boolean {
  if (!exchange(adapter)) return false;
  let index = 0;
  for (const slot of adapter.outputs) {
    const item = draft.payload[index];
    if (slot.optional && item?.id !== slot.id) continue;
    if (!item || item.id !== slot.id || item.filename !== slot.filename
      || item.language !== (slot.language ?? defaultLanguage) || item.kind !== "text") return false;
    index++;
  }
  return index === draft.payload.length;
}

/** Disallow lossy exports. Local revision counters belong only to the Task draft. */
export function exportTaskPayload(adapter: TaskPayloadAdapter, source: TaskDraft) {
  const format = exchange(adapter);
  if (!format) invalid();
  const draft = snapshotTaskDraft(source);
  if (!canExportTaskPayload(adapter, draft)) invalid();
  const json = format.encode(draft.title, new Map(draft.payload.map(item => [item.id, item.text])));
  const check = prepareTaskPayload(adapter.name, adapter.version, new TextEncoder().encode(json));
  if (draft.title !== check.title || draft.payload.length !== check.payload.length
    || draft.payload.some((item, i) => item.id !== check.payload[i].id || item.text !== check.payload[i].text)) invalid();
  return { filename: format.filename, json, draft: check };
}

export function prepareTaskPayload(name: string, version: number, bytes: Uint8Array): TaskDraft {
  const [adapter, duplicate] = builtins.filter(({ schema }) => schema.name === name && schema.version === version);
  if (!adapter || duplicate || !(bytes instanceof Uint8Array)) invalid();
  if (bytes.byteLength > adapter.schema.maxInputBytes) throw new Error("taskDraft.tooLarge");
  try {
    const { title, items } = adapter.project(decodePayloadJson(bytes, adapter.integerFields));
    if (!/\P{White_Space}/u.test(title)) invalid();
    let draft = updateTaskTitle(createTaskDraft(), title);
    for (const { id, filename, optional, language = defaultLanguage } of adapter.schema.outputs) {
      const text = items.get(id);
      if (text === undefined && optional) continue;
      if (text === undefined) invalid();
      items.delete(id);
      draft = addPayloadItem(draft, { id, filename, text, revision: 1, kind: "text", language });
    }
    if (items.size) invalid();
    return snapshotTaskDraft(draft);
  } catch {
    // JSON syntax errors can contain excerpts of the original private input.
    return invalid();
  }
}
