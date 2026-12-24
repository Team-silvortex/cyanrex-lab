import { useRef, useState } from "react";
import { useI18n } from "../../i18n/context";
import { hasTaskPayloadExample, TASK_PAYLOAD_ADAPTERS, TASK_PAYLOAD_INPUT, type PayloadDownload } from "./taskPayloadAdapters";
import type { PayloadSource, PluginEntry } from "./taskPluginAccess";
import { pluginAccessLabel } from "./taskPluginReview";
import { clientPlatform, platformDetails, platformLabel, pluginAvailability } from "./pluginPlatform";
import { taskTextPluginSha256 } from "./taskTextPlugin";
import type { PluginControls } from "./useTaskPlugins";

type PickerProps = {
  disabled: boolean;
  choose: (source: PayloadSource, file: File | "example") => void;
  downloadFor: PayloadDownload;
  reviewManifest: (file: File, current?: PluginEntry) => void;
};

type CatalogProps = PickerProps & {
  reading: boolean;
  plugins: PluginControls;
};

function AccessControls({ entry, manage, disabled, compatible, reviewManifest }: {
  entry: PluginEntry; manage: PluginControls["manage"]; disabled: boolean; compatible: boolean; reviewManifest: PickerProps["reviewManifest"];
}) {
  const { t } = useI18n();
  const candidate = useRef<HTMLInputElement>(null);
  const { plugin, access } = entry;
  return <div className="task-plugin-controls">
    {access === "blocked" && compatible && <button type="button" className="button-secondary" data-testid="task-plugin-allow-preview"
      disabled={disabled} onClick={() => manage(entry, "preview")}>{t("taskDraft.pluginAllowPreview")}</button>}
    {access === "preview" && compatible && plugin.permissions.includes("draft.replace") &&
      <button type="button" className="button-secondary" data-testid="task-plugin-allow-replace"
        disabled={disabled} onClick={() => manage(entry, "replace")}>{t("taskDraft.pluginAllowReplace")}</button>}
    {access === "replace" && <button type="button" className="button-secondary" data-testid="task-plugin-restrict"
      onClick={() => manage(entry, "restrict")}>{t("taskDraft.pluginRestrict")}</button>}
    {access !== "blocked" && <button type="button" className="button-secondary" data-testid="task-plugin-revoke"
      onClick={() => manage(entry, "revoke")}>{t("taskDraft.pluginRevoke")}</button>}
    <input ref={candidate} type="file" hidden accept=".json,application/json" disabled={disabled}
      key={plugin.version + "-" + access} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file && !disabled) reviewManifest(file, entry);
      }} />
    <button type="button" className="button-secondary" data-testid="task-plugin-check"
      aria-label={`${t("taskDraft.pluginCheck")} · ${plugin.name} v${plugin.version}`}
      disabled={disabled} onClick={() => candidate.current?.click()}>{t("taskDraft.pluginCheck")}</button>
    <button type="button" className="button-danger" data-testid="task-plugin-remove" disabled={disabled}
      onClick={() => manage(entry, "remove")}>{t("taskDraft.pluginRemove")}</button>
  </div>;
}

function ManifestError({ error }: { error: PluginControls["error"] }) {
  const { t } = useI18n();
  return error && <p className="error" role="alert" data-testid="task-plugin-error">{t(error.key)}</p>;
}

function PluginCard({ source, disabled, choose, downloadFor, manage, reviewManifest, error }: PickerProps & {
  source: PayloadSource; manage: PluginControls["manage"]; error: PluginControls["error"];
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const entry = "plugin" in source ? source : undefined;
  const adapter = "plugin" in source ? source.plugin : source;
  const title = "plugin" in source ? source.plugin.title : t(source.titleKey);
  const platforms = entry?.plugin.platforms;
  const os = clientPlatform(platforms), status = pluginAvailability(platforms, os);
  const compatible = status === "portable" || status === "available";
  const unavailable = disabled || !compatible || entry?.access === "blocked";
  const download = "plugin" in source ? undefined : downloadFor(source);
  const kib = adapter.maxInputBytes / 1024;
  const limit = kib % 1024 === 0 ? (kib / 1024) + " MiB" : kib + " KiB";
  const titleId = `task-plugin-${adapter.id}`;
  return <article className={entry ? "task-plugin task-plugin-external" : "task-plugin"}
    data-testid={`task-payload-card-${adapter.id}`} aria-labelledby={titleId}>
    {entry && <div className="task-plugin-source">
      <span>{t("taskDraft.pluginThirdParty")}</span>
      <span role="status" data-access={entry.access}>{t("taskDraft.pluginAccess")} · {pluginAccessLabel(entry.access, t)}</span>
    </div>}
    <div className="task-plugin-heading">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M7 3h9l4 4v11H7z M15 3v5h5 M10 11h7 M10 14h5" />
        {adapter.outputs.length > 1 && <path d="M4 6v15h13" />}
      </svg>
      <div>
        <h4 id={titleId} dir="auto">{title}</h4>
        <code aria-live={entry ? "polite" : undefined}>{adapter.name} <b>v{adapter.version}</b></code>
      </div>
    </div>
    {"hintKey" in source && <p>{t(source.hintKey)}</p>}
    <dl>
      <div>
        <dt>{t("compat.system")}</dt>
        <dd id={titleId + "-platform"} data-platform={status}>
          <span>{platformLabel(platforms, t, os)}</span>
          {platformDetails(platforms, t).map(line => <span key={line}>{line}</span>)}
        </dd>
      </div>
      <div><dt>{t("taskDraft.payloadFormat")}</dt><dd>JSON · ≤ {limit}</dd></div>
      {entry && <div><dt>{t("taskDraft.taskTitle")}</dt><dd><code>{entry.plugin.titleField}</code></dd></div>}
      <div>
        <dt>{t("taskDraft.payloadOutputs")}</dt>
        <dd>{adapter.outputs.map(output => <span key={output.id}>
          {"field" in output && <code>{output.field} → </code>}
          <code>{output.filename}</code>{output.optional && <small> ({t("taskDraft.payloadOptional")})</small>}
        </span>)}</dd>
      </div>
      {entry && <div className="task-plugin-hash"><dt>SHA-256</dt>
        <dd><code dir="ltr">{taskTextPluginSha256(entry.plugin) ?? t("taskDraft.pluginNoHash")}</code></dd>
      </div>}
    </dl>
    <input key={entry && entry.plugin.version + "-" + entry.access} ref={input} type="file" hidden disabled={unavailable} accept={`.json,${TASK_PAYLOAD_INPUT}`}
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file && !unavailable) choose(source, file);
      }} />
    <div className="task-plugin-exchange">
      <button type="button" className="button-secondary" data-testid={`task-payload-import-${adapter.id}`}
        disabled={unavailable} aria-label={`${t("taskDraft.payloadChoose")} · ${title} v${adapter.version}`}
        aria-describedby={titleId + "-platform"} onClick={() => input.current?.click()}>
        {t("taskDraft.payloadChoose")} <span aria-hidden="true">→</span>
      </button>
      {!("plugin" in source) && hasTaskPayloadExample(source) && <button type="button" className="button-secondary" disabled={disabled}
        data-testid={"task-payload-example-" + source.id} onClick={() => choose(source, "example")}>
        {t("taskDraft.payloadExample")}
      </button>}
      {download && <button type="button" className="button-secondary" disabled={disabled}
        data-testid={"task-payload-export-" + adapter.id} onClick={download}>
        {t("taskDraft.payloadDownload")}
      </button>}
    </div>
    {entry && error?.current === entry && <ManifestError error={error} />}
    {entry && <AccessControls entry={entry} manage={manage} compatible={compatible} disabled={disabled} reviewManifest={reviewManifest} />}
  </article>;
}

export default function TaskPayloadCatalog({ reading, plugins, ...picker }: CatalogProps) {
  const { t } = useI18n();
  const search = useRef<HTMLInputElement>(null);
  const manifest = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const catalog: PayloadSource[] = [...plugins.entries].reverse();
  catalog.push(...TASK_PAYLOAD_ADAPTERS);
  const matches = catalog.filter(source => {
    const plugin = "plugin" in source ? source.plugin : source;
    const labels = "titleKey" in plugin ? [t(plugin.titleKey), t(plugin.hintKey)]
      : [plugin.title, plugin.titleField, t("taskDraft.pluginThirdParty"), ...plugin.outputs.map(o => o.field)];
    const rules = "plugin" in source ? source.plugin.platforms : undefined;
    return [...labels, platformLabel(rules, t), ...platformDetails(rules, t),
      `${plugin.name} v${plugin.version}`, TASK_PAYLOAD_INPUT, ...plugin.outputs.map(o => o.filename)]
      .some(label => label.toLowerCase().includes(term));
  });

  return <>
    <div className="task-catalog-bar">
      <div className="task-catalog-heading">
        <h3>{t("taskDraft.payloadImport")}</h3>
        <span className="meta" aria-live="polite">{matches.length} / {catalog.length}</span>
        <span className="task-catalog-local">{t("taskDraft.payloadLocal")}</span>
      </div>
      <input ref={manifest} type="file" hidden accept=".json,application/json" disabled={picker.disabled}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) { setQuery(""); picker.reviewManifest(file); }
        }} />
      <button type="button" className="button-secondary task-plugin-add" data-testid="task-plugin-add" aria-describedby="task-plugin-note"
        disabled={picker.disabled} onClick={() => manifest.current?.click()}>
        <span aria-hidden="true">＋ </span>{t("taskDraft.pluginAdd")}
      </button>
      <div className="task-catalog-search">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="10" cy="10" r="6.5" /><path d="m15 15 6 6" />
        </svg>
        <input type="search" ref={search} disabled={picker.disabled} data-testid="task-payload-catalog-search"
          aria-label={t("taskDraft.payloadSearch")} placeholder={t("taskDraft.payloadSearch")}
          autoComplete="off" spellCheck={false} value={query} onChange={event => setQuery(event.currentTarget.value)} />
        {query && <button type="button" aria-label={t("taskDraft.payloadClearSearch")} disabled={picker.disabled}
          data-testid="task-payload-catalog-clear" onClick={() => { setQuery(""); search.current?.focus(); }}>×</button>}
      </div>
    </div>
    <p className="meta" role="status">{reading ? t("taskDraft.payloadReading") : t("taskDraft.payloadHintImport")}{" "}
      <span id="task-plugin-note">{t("taskDraft.pluginLocalNote")}</span>
    </p>
    {!plugins.error?.current && <ManifestError error={plugins.error} />}
    {matches.length === 0
      ? <p className="task-catalog-empty" role="status" data-testid="task-payload-catalog-empty">{t("taskDraft.payloadNoResults")}</p>
      : <div className="task-catalog-cards">
        {matches.map(source => <PluginCard key={"plugin" in source ? source.plugin.id : source.id}
          source={source} manage={plugins.manage} error={plugins.error} {...picker} />)}
      </div>}
  </>;
}
