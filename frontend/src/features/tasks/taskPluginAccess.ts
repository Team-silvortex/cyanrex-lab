import { isParsedTaskTextPlugin, taskTextPluginSha256, type TaskTextPlugin } from "./taskTextPlugin";
import type { TaskPayloadAdapter } from "./taskPayloadAdapters";
import { isCompatible } from "./pluginPlatform";

export type PluginEntry = Readonly<{ plugin: TaskTextPlugin; access: "blocked" | "preview" | "replace" }>;
export type PluginChange = "preview" | "replace" | "restrict" | "revoke" | "remove";
export type PayloadSource = TaskPayloadAdapter | PluginEntry;

function nextAccess({ plugin, access }: PluginEntry, action: PluginChange): PluginEntry["access"] | null {
  if (action === "remove") return null;
  if (action === "revoke" && access !== "blocked") return "blocked";
  if (action === "restrict" && access === "replace") return "preview";
  if (!isCompatible(plugin.platforms)) throw new Error("taskDraft.pluginExpired");
  if (action === "preview" && access === "blocked" && plugin.permissions.includes("selected-json.preview")) return "preview";
  if (action === "replace" && access === "preview" && plugin.permissions.includes("draft.replace")) return "replace";
  throw new Error("taskDraft.pluginExpired");
}

/** One draft owns this directory. Only the controller can change it after user review. */
export function createTaskPluginAccess() {
  // The name selects a stable display slot. Only exact entry identity conveys authority.
  const active = new Map<string, { entry: PluginEntry; lifetime: AbortController }>();
  const entries = () => Object.freeze([...active.values()].map(record => record.entry));
  function ownerOf(entry: PluginEntry) {
    const owner = active.get(entry.plugin.name);
    if (owner?.entry === entry) return owner;
  }
  const lifetime = (entry: PluginEntry) => ownerOf(entry)?.lifetime.signal;
  function check(plugin: TaskTextPlugin) {
    if (!isParsedTaskTextPlugin(plugin)) throw new Error("taskDraft.pluginInvalid");
    if (active.has(plugin.name)) throw new Error("taskDraft.pluginDuplicate");
    if (active.size >= 8) throw new Error("taskDraft.pluginLimit");
  }
  function install(plugin: TaskTextPlugin) {
    const entry: PluginEntry = Object.freeze({ plugin, access: "blocked" });
    active.set(plugin.name, { entry, lifetime: new AbortController() });
    return entry;
  }
  function add(plugin: TaskTextPlugin) {
    check(plugin);
    return install(plugin);
  }
  function compare(entry: PluginEntry, candidate: TaskTextPlugin) {
    if (!ownerOf(entry)) throw new Error("taskDraft.pluginExpired");
    if (!isParsedTaskTextPlugin(candidate)) throw new Error("taskDraft.pluginInvalid");
    const current = entry.plugin;
    if (candidate.name !== current.name) throw new Error("taskDraft.pluginWrongName");
    if (candidate.version > current.version) return "upgrade";
    if (candidate.version < current.version) return "older";
    const before = taskTextPluginSha256(current), after = taskTextPluginSha256(candidate);
    if (!before || !after) return "unknown";
    return before === after ? "identical" : "conflict";
  }
  function upgrade(entry: PluginEntry, candidate: TaskTextPlugin) {
    if (compare(entry, candidate) !== "upgrade") throw new Error("taskDraft.pluginVersion");
    const previous = ownerOf(entry)!;
    const next = install(candidate);
    previous.lifetime.abort();
    return next;
  }
  function permit(entry: PluginEntry, required: "preview" | "replace" = "preview") {
    const owner = ownerOf(entry);
    if (!owner || !isCompatible(entry.plugin.platforms)) return;
    if (required === "preview" && entry.access !== "blocked") return owner.lifetime.signal;
    if (required === "replace" && entry.access === "replace") return owner.lifetime.signal;
  }
  function change(entry: PluginEntry, action: PluginChange) {
    const owner = ownerOf(entry);
    if (!owner) throw new Error("taskDraft.pluginExpired");
    const { plugin } = entry;
    const access = nextAccess(entry, action);
    // Invalidate by object identity before notifying a reader. Even a same-version reinstall
    // must start blocked and can never accept a previous selection or confirmation.
    const next = access && Object.freeze({ plugin, access });
    if (next) active.set(plugin.name, { entry: next, lifetime: new AbortController() });
    else active.delete(plugin.name);
    owner.lifetime.abort();
    return next ?? undefined;
  }
  function clear() {
    const owners = [...active.values()];
    active.clear();
    for (const owner of owners) owner.lifetime.abort();
  }
  return { entries, check, add, lifetime, compare, upgrade, permit, change, clear };
}
