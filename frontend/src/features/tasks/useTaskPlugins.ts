import { useRouter } from "next/router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { useConfirmedAction } from "../../components/useConfirmedAction";
import { createTaskPluginAccess, type PluginChange, type PluginEntry } from "./taskPluginAccess";
import { MAX_PLUGIN_MANIFEST_BYTES, parseTaskTextPlugin, type TaskTextPlugin } from "./taskTextPlugin";
import { readPayloadFile } from "./readPayloadFile";

export type PluginControls = {
  entries: readonly PluginEntry[];
  error: string;
  add: (file: File, reading: AbortSignal) => Promise<void>;
  manage: (entry: PluginEntry, change: PluginChange) => void;
};

type Translate = (key: string) => string;

function describe(plugin: TaskTextPlugin, t: Translate) {
  const fields = [`${plugin.titleField} → ${t("taskDraft.taskTitle")}`,
    ...plugin.outputs.map(o => `${o.field} → ${o.filename}${o.optional ? " (" + t("taskDraft.payloadOptional") + ")" : ""}`)];
  return [
    { label: t("taskDraft.pluginThirdParty"), value: `${plugin.name} v${plugin.version}\n${plugin.title}` },
    { label: t("taskDraft.pluginRequested"), value: plugin.permissions.includes("draft.replace")
      ? `${t("taskDraft.payloadChoose")} · ${t("taskDraft.pluginReplace")}` : t("taskDraft.pluginPreview") },
    { label: t("taskDraft.pluginFields"), value: fields.join("\n") },
  ];
}

/** Local grants are separate from draft contents, assistant grants and server sessions. */
export function useTaskPlugins(safety: ReturnType<typeof useConfirmedAction>, t: Translate) {
  const { events } = useRouter();
  const [store] = useState(createTaskPluginAccess);
  const [entries, setEntries] = useState(store.entries);
  const [error, setError] = useState("");
  const owner = useRef<AbortController | null>(null);
  const retire = useCallback(() => {
    owner.current?.abort();
    owner.current = null;
    store.clear();
  }, [store]);
  const reset = useCallback(() => {
    retire();
    setEntries(store.entries());
    setError("");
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

  async function add(file: File, reading: AbortSignal) {
    if (reading.aborted || safety.isBusy()) return;
    if (file.size > MAX_PLUGIN_MANIFEST_BYTES) { setError("taskDraft.pluginInvalid"); return; }
    setError("");
    const lifetime = (owner.current ??= new AbortController()).signal;
    let plugin: TaskTextPlugin;
    try {
      const bytes = await readPayloadFile(file, MAX_PLUGIN_MANIFEST_BYTES, reading, lifetime);
      if (lifetime.aborted || reading.aborted || safety.isBusy()) return;
      plugin = parseTaskTextPlugin(bytes);
      store.check(plugin);
    } catch (cause) {
      if (lifetime.aborted || reading.aborted || safety.isBusy()) return;
      const key = cause instanceof Error ? cause.message : "";
      setError(["taskDraft.pluginDuplicate", "taskDraft.pluginLimit", "taskDraft.readFailed"].includes(key)
        ? key : "taskDraft.pluginInvalid");
      return;
    }
    safety.request({
      lifetime, action: t("taskDraft.pluginAdd"), description: t("taskDraft.pluginImportNote"),
      details: describe(plugin, t), dangerous: false,
    }, signal => {
      if (lifetime.aborted || signal.aborted) return;
      store.add(plugin);
      setEntries(store.entries());
    });
  }

  function manage(entry: PluginEntry, change: PluginChange) {
    const lifetime = owner.current?.signal;
    if (!lifetime || lifetime.aborted || safety.isBusy() || !store.entries().includes(entry)) return;
    setError("");
    if (change === "revoke") {
      store.change(entry, change);
      setEntries(store.entries());
      return;
    }
    const [action, description] = {
      preview: [t("taskDraft.pluginAllowPreview"), t("taskDraft.pluginPreviewNote")],
      replace: [t("taskDraft.pluginAllowReplace"), t("taskDraft.pluginReplaceNote")],
      remove: [t("taskDraft.pluginRemove"), t("taskDraft.pluginRemoveNote")],
    }[change];
    safety.request({ lifetime, action, description, details: describe(entry.plugin, t) }, signal => {
      if (lifetime.aborted || signal.aborted) return;
      try { store.change(entry, change); }
      catch { throw new Error(t("taskDraft.pluginExpired")); }
      setEntries(store.entries());
    });
  }

  const controls: PluginControls = { entries, error, add, manage };
  return { controls, reset, permit: store.permit };
}
