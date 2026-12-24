import { memo, useCallback, useMemo, useRef } from "react";
import { useI18n } from "../../i18n/context";
import { TEXT_FILE_ACCEPT } from "../editor/document";
import TextPayloadEditor from "../editor/EditorWorkspace";
import { useEditorInput } from "../editor/useEditorInput";
import { useEditorIntent } from "../editor/useEditorIntent";
import { MAX_TASK_PAYLOAD_ITEMS } from "./taskDraft";
import TaskDraftActions from "./TaskDraftActions";
import { useTaskDraftController } from "./useTaskDraftController";
import TaskDraftAgent from "./TaskDraftAgent";
import TaskTextJob from "./TaskTextJob";

type PayloadRowsProps = {
  items: readonly { id: string; filename: string }[];
  selectedId: string | null;
  busy: boolean;
  selectItem: (id: string) => void;
};

// Rows depend on ordered names and identities, never on document text or edit history.
const PayloadRows = memo(function PayloadRows({ items, selectedId, busy, selectItem }: PayloadRowsProps) {
  const { t } = useI18n();
  const label = t("taskDraft.textItem");
  return <>{items.map(item => <li key={item.id}>
    <button data-testid={`task-payload-item-${item.id}`} data-payload-id={item.id} type="button"
      className={`task-payload-item${item.id === selectedId ? " is-selected" : ""}`} aria-pressed={item.id === selectedId}
      disabled={busy} onClick={() => selectItem(item.id)}>
      <span className="task-payload-filename">{item.filename}</span><span className="meta">{label}</span>
    </button>
  </li>)}</>;
}, (prev, next) => prev.busy === next.busy && prev.selectedId === next.selectedId && prev.selectItem === next.selectItem
  && prev.items.length === next.items.length
  && prev.items.every((item, i) => item.id === next.items[i].id && item.filename === next.items[i].filename));

/** A local draft container, not a persisted Task or a source of server authority. */
export default function TaskDraftWorkspace() {
  const { t } = useI18n();
  const upload = useRef<HTMLInputElement>(null);
  const textFiles = useRef<HTMLInputElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const payloadList = useRef<HTMLUListElement>(null);
  const { draft, generation, selectedId, selected, dirty, notice, plugins, downloadFor, textJob, busy, dialog,
    readGrantedDraft, changeTitle, addText, changeItem, removeText, reset, importDraft, importFiles, importPayload, exportDraft, selectItem,
  } = useTaskDraftController(t);
  const { nativeInput, onInputModeChange, inputRef, showBody } = useEditorInput();
  const editorIntent = useEditorIntent(!nativeInput && !busy && !draft.payload.length);
  const openItem = useCallback((id: string) => { selectItem(id); showBody(); }, [selectItem, showBody]);
  const full = draft.payload.length >= MAX_TASK_PAYLOAD_ITEMS;
  const agentPanel = useMemo(() =>
    <TaskDraftAgent key={generation} busy={busy} full={full}
      controls={{ titleField, addButton, payloadList, readGrantedDraft, changeTitle, addText }} />,
  [generation, busy, full, readGrantedDraft, changeTitle, addText]);
  const activeEditor = useMemo(() => selected ? <TextPayloadEditor key={selected.id} item={selected} disabled={busy}
    nativeInput={nativeInput} onInputModeChange={onInputModeChange} inputRef={inputRef}
    onChange={(expected, patch) => changeItem(selected.id, generation, expected, patch)} /> : null,
  [selected, busy, generation, changeItem, nativeInput, onInputModeChange, inputRef]);

  return <div className="task-draft-workspace">
    {dialog}
    <header className="page-header"><div><p className="brand-kicker">{t("taskDraft.kicker")}</p>
      <h2>{t("taskDraft.title")}</h2><p className="meta">{t("taskDraft.subtitle")}</p>
    </div></header>
    <p className="task-draft-local-note">{t("taskDraft.localOnly")}</p>
    <section className="panel task-draft-summary">
      <label className="field-label"><span>{t("taskDraft.taskTitle")}</span>
        <input ref={titleField} data-testid="task-title" value={draft.title} maxLength={256} disabled={busy}
          placeholder={t("taskDraft.titlePlaceholder")} onChange={event => changeTitle(event.target.value)} />
      </label>
      <TaskDraftActions key={generation} busy={busy} plugins={plugins} importPayload={importPayload} downloadFor={downloadFor}>
        <input data-testid="task-draft-import" ref={upload} hidden type="file" accept=".json,application/json" disabled={busy}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; importDraft(file); }} />
        <button type="button" className="button-secondary" disabled={busy} onClick={() => upload.current?.click()}>{t("taskDraft.import")}</button>
        <button data-testid="task-draft-export" type="button" className="button-primary" disabled={busy} onClick={exportDraft}>{t("taskDraft.export")}</button>
        <button data-testid="task-draft-reset" type="button" className="button-danger" disabled={busy} onClick={reset}>{t("taskDraft.reset")}</button>
      </TaskDraftActions>
      <p data-testid="task-draft-status" className="meta task-draft-status">{t(dirty ? "taskDraft.unsaved" : "taskDraft.emptyStatus")}</p>
      {notice && <p className="task-draft-notice" role={notice === "taskDraft.downloadStarted" || notice === "taskDraft.filesAdded" ? "status" : "alert"}>
        {typeof notice === "string" ? t(notice) : t(notice.key, { max: notice.max })}</p>}
    </section>
    <div className="task-draft-layout">
      <aside className="panel task-payload-panel" aria-label={t("taskDraft.payload")}>
        <div className="task-payload-heading"><h3>{t("taskDraft.payload")}</h3>
          <span className="meta">{t("taskDraft.payloadCount", { count: draft.payload.length, max: MAX_TASK_PAYLOAD_ITEMS })}</span>
        </div>
        {draft.payload.length === 0 && <p className="meta">{t("taskDraft.payloadHint")}</p>}
        <button ref={addButton} {...editorIntent} data-testid="task-payload-add" type="button" className="button-secondary"
          disabled={busy || full} onClick={() => { if (addText()) showBody(); }}>{t("taskDraft.addText")}</button>
        <input data-testid="task-text-import" ref={textFiles} hidden type="file" multiple
          accept={TEXT_FILE_ACCEPT}
          disabled={busy || full}
          onChange={event => {
            // FileList is live: capture it before clearing so this selection can be retried.
            const files = Array.from(event.currentTarget.files || []);
            event.currentTarget.value = ""; importFiles(files);
          }} />
        <button data-testid="task-text-import-open" type="button" className="button-secondary"
          disabled={busy || full}
          onClick={() => textFiles.current?.click()}>{t("taskDraft.importFiles")}</button>
        <ul ref={payloadList} data-testid="task-payload-list" className="task-payload-list">
          <PayloadRows items={draft.payload.map(({ id, filename }) => ({ id, filename }))}
            selectedId={selectedId} busy={busy} selectItem={openItem} />
        </ul>
        {draft.payload.length === 0 && <p className="meta">{t("taskDraft.noPayload")}</p>}
        <button data-testid="task-payload-remove" type="button" className="button-danger" disabled={busy || !selected}
          onClick={removeText}>{t("taskDraft.remove")}</button>
      </aside>
      <section key={generation} className="task-payload-content" aria-label={t("taskDraft.selectedPayload")}>
        {activeEditor ?? <div className="panel task-payload-empty"><h3>{t("taskDraft.emptyTitle")}</h3><p className="meta">{t("taskDraft.emptyDescription")}</p></div>}
      </section>
    </div>
    <TaskTextJob key={"text-job-" + generation} controls={textJob} filename={selected?.filename} full={full} busy={busy} />
    {agentPanel}
  </div>;
}
