import { useRouter } from "next/router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { useConfirmedAction } from "../../components/useConfirmedAction";
import { createTaskPluginAccess, type PluginChange, type PluginEntry } from "./taskPluginAccess";
import { MAX_PLUGIN_MANIFEST_BYTES, reviewTaskTextPlugin, taskTextPluginSha256, type TaskTextPlugin } from "./taskTextPlugin";
import { comparePluginDetails, describePlugin } from "./taskPluginReview";
import { readPayloadFile } from "./readPayloadFile";

export type PluginControls = {
  entries: readonly PluginEntry[];
  error: { key: string; current?: PluginEntry } | null;
  reviewManifest: (file: File, reading: AbortSignal, current?: PluginEntry) => Promise<void>;
  manage: (entry: PluginEntry, change: PluginChange) => void;
};

type Translate = (key: string) => string;

/** Local grants are separate from draft contents, assistant grants and server sessions. */
export function useTaskPlugins(safety: ReturnType<typeof useConfirmedAction>, t: Translate) {
  const { events } = useRouter();
  const [store] = useState(createTaskPluginAccess);
  const [entries, setEntries] = useState(store.entries);
  const [error, setError] = useState<PluginControls["error"]>(null);
  const owner = useRef<AbortController | null>(null);
  const retire = useCallback(() => {
    owner.current?.abort();
    owner.current = null;
    store.clear();
  }, [store]);
  const reset = useCallback(() => {
    retire();
    setEntries(store.entries());
    setError(null);
  }, [retire, store]);
  useEffect(() => {
    events.on("routeChangeStart", reset);
    window.addEventListener("pagehide", reset);
    return () => {
      events.off("routeChangeStart", reset);
      window.removeEventListener("pagehide", reset);
      retire();
    };
  }, [events, reset, retire]);

  async function reviewManifest(file: File, reading: AbortSignal, current?: PluginEntry) {
    if (reading.aborted || safety.isBusy()) return;
    const lifetime = current ? store.lifetime(current) : (owner.current ??= new AbortController()).signal;
    if (!lifetime || lifetime.aborted) return;
    if (file.size > MAX_PLUGIN_MANIFEST_BYTES) { setError({ current, key: "taskDraft.pluginInvalid" }); return; }
    setError(null);
    let plugin: TaskTextPlugin;
    try {
      const bytes = await readPayloadFile(file, MAX_PLUGIN_MANIFEST_BYTES, reading, lifetime);
      if (lifetime.aborted || reading.aborted || safety.isBusy()) return;
      plugin = await reviewTaskTextPlugin(bytes, reading, lifetime);
      if (lifetime.aborted || reading.aborted || safety.isBusy()) return;
      if (current) {
        const result = store.compare(current, plugin);
        if (result !== "upgrade") {
          const reason = { identical: "taskDraft.pluginSame", conflict: "taskDraft.pluginConflict",
            older: "taskDraft.pluginOlder", unknown: "taskDraft.pluginVersion" }[result];
          safety.inspect({
            lifetime, action: t("taskDraft.pluginCheck"), description: t(reason),
            details: result === "identical" ? describePlugin(plugin, t) : comparePluginDetails(current, plugin, t),
          });
          return;
        }
      } else store.check(plugin);
    } catch (cause) {
      if (lifetime.aborted || reading.aborted || safety.isBusy()) return;
      const key = cause instanceof Error ? cause.message : "";
      const allowed = ["taskDraft.pluginDuplicate", "taskDraft.pluginLimit", "taskDraft.pluginWrongName", "taskDraft.readFailed"];
      setError({ current, key: allowed.includes(key) ? key : "taskDraft.pluginInvalid" });
      return;
    }
    safety.request({
      lifetime, action: t(current ? "taskDraft.pluginUpgrade" : "taskDraft.pluginAdd"),
      description: t(current ? "taskDraft.pluginUpgradeNote" : "taskDraft.pluginImportNote"),
      details: current ? comparePluginDetails(current, plugin, t) : describePlugin(plugin, t),
      fileSha256: taskTextPluginSha256(plugin) ?? undefined, dangerous: Boolean(current),
    }, signal => {
      if (lifetime.aborted || signal.aborted) return;
      try {
        if (current) store.upgrade(current, plugin);
        else store.add(plugin);
      } catch { throw new Error(t("taskDraft.pluginExpired")); }
      setEntries(store.entries());
    });
  }

  function manage(entry: PluginEntry, change: PluginChange) {
    const lifetime = owner.current?.signal;
    if (!lifetime || lifetime.aborted || safety.isBusy() || !store.entries().includes(entry)) return;
    setError(null);
    if (change === "revoke" || change === "restrict") {
      store.change(entry, change);
      setEntries(store.entries());
      return;
    }
    const [action, description] = {
      preview: [t("taskDraft.pluginAllowPreview"), t("taskDraft.pluginPreviewNote")],
      replace: [t("taskDraft.pluginAllowReplace"), t("taskDraft.pluginReplaceNote")],
      remove: [t("taskDraft.pluginRemove"), t("taskDraft.pluginRemoveNote")],
    }[change];
    safety.request({ lifetime, action, description, details: describePlugin(entry.plugin, t) }, signal => {
      if (lifetime.aborted || signal.aborted) return;
      try { store.change(entry, change); }
      catch { throw new Error(t("taskDraft.pluginExpired")); }
      setEntries(store.entries());
    });
  }

  const controls: PluginControls = { entries, error, reviewManifest, manage };
  return { controls, reset, permit: store.permit };
}
