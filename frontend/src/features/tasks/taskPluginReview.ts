import type { PluginEntry } from "./taskPluginAccess";
import { platformDetails, platformLabel } from "./pluginPlatform";
import { taskTextPluginSha256, type TaskTextPlugin } from "./taskTextPlugin";

type Translate = (key: string) => string;

export function pluginAccessLabel(access: PluginEntry["access"], t: Translate) {
  return t({ blocked: "taskDraft.pluginBlocked", preview: "taskDraft.pluginPreview", replace: "taskDraft.pluginReplace" }[access]);
}

function requested(plugin: TaskTextPlugin, t: Translate) {
  return plugin.permissions.includes("draft.replace")
    ? `${t("taskDraft.payloadChoose")} · ${t("taskDraft.pluginReplace")}` : t("taskDraft.pluginPreview");
}

function fields(plugin: TaskTextPlugin, t: Translate) {
  return [...platformDetails(plugin.platforms, t), `${plugin.titleField} → ${t("taskDraft.taskTitle")}`,
    ...plugin.outputs.map(o => `${o.field} → ${o.filename}${o.optional ? " (" + t("taskDraft.payloadOptional") + ")" : ""}`)];
}

export function describePlugin(plugin: TaskTextPlugin, t: Translate) {
  return [
    { label: t("taskDraft.pluginThirdParty"), value: `${plugin.name} v${plugin.version}\n${plugin.title}` },
    { label: t("taskDraft.pluginRequested"), value: requested(plugin, t) },
    ...(plugin.platforms ? [{ label: t("compat.system"), value: platformLabel(plugin.platforms, t) }] : []),
    { label: t("taskDraft.pluginFields"), value: fields(plugin, t).join("\n"),
      sha256: taskTextPluginSha256(plugin) ?? t("taskDraft.pluginNoHash") },
  ];
}

export function comparePluginDetails(entry: PluginEntry, candidate: TaskTextPlugin, t: Translate) {
  const current = entry.plugin;
  const grant = pluginAccessLabel(entry.access, t);
  const changes = [
    ...candidate.permissions.filter(key => !current.permissions.includes(key)).map(key => "+ " + key),
    ...current.permissions.filter(key => !candidate.permissions.includes(key)).map(key => "− " + key),
  ];
  // Order matters: each position becomes a separate editor item in the resulting draft.
  const before = [current.title, ...fields(current, t)], after = [candidate.title, ...fields(candidate, t)];
  const mark = (lines: string[], other: string[], prefix: string) =>
    lines.map((line, i) => line === other[i] ? line : prefix + line).join("\n");
  return [
    { label: t("taskDraft.pluginThirdParty"), value: `${current.name} · v${current.version} → v${candidate.version}` },
    { label: t("taskDraft.pluginAccess"), value: candidate.version > current.version && entry.access !== "blocked"
      ? `${grant} → ${pluginAccessLabel("blocked", t)}` : grant },
    { label: t("taskDraft.pluginRequested"), value: changes.length
      ? [`${requested(current, t)} → ${requested(candidate, t)}`, ...changes].join("\n") : requested(candidate, t) },
    ...(current.platforms || candidate.platforms ? [{ label: t("compat.system"),
      value: platformLabel(current.platforms, t) + " → " + platformLabel(candidate.platforms, t) }] : []),
    { label: t("taskDraft.pluginCurrent"), value: mark(before, after, "− "),
      sha256: taskTextPluginSha256(current) ?? t("taskDraft.pluginNoHash") },
    { label: t("taskDraft.pluginSelected"), value: mark(after, before, "+ "),
      sha256: taskTextPluginSha256(candidate) ?? t("taskDraft.pluginNoHash") },
  ];
}
