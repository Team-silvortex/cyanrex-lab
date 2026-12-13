import { isParsedTaskTextPlugin, type TaskTextPlugin } from "./taskTextPlugin";
import type { TaskPayloadAdapter } from "./taskPayloadAdapters";

export type PluginEntry = Readonly<{ plugin: TaskTextPlugin; access: "blocked" | "preview" | "replace" }>;
export type PluginChange = "preview" | "replace" | "revoke" | "remove";
export type PayloadSource = TaskPayloadAdapter | PluginEntry;

/** One draft owns this directory. Only the controller can change it after user review. */
export function createTaskPluginAccess() {
  const active = new Map<TaskTextPlugin, { entry: PluginEntry; lifetime: AbortController }>();
  const entries = () => Object.freeze([...active.values()].map(record => record.entry));
  function check(plugin: TaskTextPlugin) {
    if (!isParsedTaskTextPlugin(plugin)) throw new Error("taskDraft.pluginInvalid");
    if (entries().some(entry => entry.plugin.name === plugin.name)) throw new Error("taskDraft.pluginDuplicate");
    if (active.size >= 8) throw new Error("taskDraft.pluginLimit");
  }
  function add(plugin: TaskTextPlugin) {
    check(plugin);
    const entry: PluginEntry = Object.freeze({ plugin, access: "blocked" });
    active.set(plugin, { entry, lifetime: new AbortController() });
    return entry;
  }
  function permit(entry: PluginEntry, required: "preview" | "replace" = "preview") {
    const owner = active.get(entry.plugin);
    if (owner?.entry !== entry) return;
    if (required === "preview" && entry.access !== "blocked") return owner.lifetime.signal;
    if (required === "replace" && entry.access === "replace") return owner.lifetime.signal;
  }
  function change(entry: PluginEntry, action: PluginChange) {
    const { plugin, access } = entry;
    const owner = active.get(plugin);
    const allowed = action === "remove" || (action === "revoke" && access !== "blocked")
      || (action === "preview" && access === "blocked" && plugin.permissions.includes("selected-json.preview"))
      || (action === "replace" && access === "preview" && plugin.permissions.includes("draft.replace"));
    if (owner?.entry !== entry || !allowed) throw new Error("taskDraft.pluginExpired");
    // Invalidate by object identity before notifying a reader. Even a same-version reinstall
    // must start blocked and can never accept a previous selection or confirmation.
    const next: PluginEntry | undefined = action === "remove" ? undefined
      : Object.freeze({ plugin, access: action === "revoke" ? "blocked" : action });
    if (next) active.set(plugin, { entry: next, lifetime: new AbortController() });
    else active.delete(plugin);
    owner.lifetime.abort();
    return next;
  }
  function clear() {
    const owners = [...active.values()];
    active.clear();
    for (const owner of owners) owner.lifetime.abort();
  }
  return { entries, check, add, permit, change, clear };
}
