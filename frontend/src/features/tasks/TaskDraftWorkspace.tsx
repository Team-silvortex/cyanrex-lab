import { memo, useCallback, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import AssemblyPanel from "./AssemblyPanel";
import WorkspaceIcon from "../../components/WorkspaceIcon";
import { useFileChoice } from "../../components/useFileChoice";
import { useI18n } from "../../i18n/context";
import { TEXT_FILE_ACCEPT } from "../editor/document";
import { useTextEdit } from "../editor/useTextEdit";
import TextPayloadEditor from "../editor/EditorWorkspace";
import { useEditorInput } from "../editor/useEditorInput";
import { useEditorIntent } from "../editor/useEditorIntent";
import { MAX_TASK_PAYLOAD_ITEMS } from "./taskDraft";
import TaskDraftActions from "./TaskDraftActions";
import { useTaskDraftController } from "./useTaskDraftController";
import TaskDraftAgent from "./TaskDraftAgent";
import BodyRevisionPanel from "./BodyRevisionPanel";
import TaskTextJob from "./TaskTextJob";
import TextReviewPanel from "./TextReviewPanel";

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

function openPanel(panel: HTMLDetailsElement | null) {
  if (!panel?.isConnected) return;
  panel.open = true;
  // A long selection can be taller than the viewport. Land on the first line, below the sticky bar.
  const heading = panel.querySelector<HTMLElement>(":scope > summary");
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: "start", inline: "nearest" });
}

/** A local draft container, not a persisted Task or a source of server authority. */
export default function TaskDraftWorkspace() {
  const { t } = useI18n();
  const upload = useRef<HTMLInputElement>(null);
  const textFiles = useRef<HTMLInputElement>(null);
  const titleField = useRef<HTMLInputElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const payloadList = useRef<HTMLUListElement>(null);
  const bodyPanel = useRef<HTMLDetailsElement>(null);
  const reviewPanel = useRef<HTMLDetailsElement>(null);
  const assemblyPanel = useRef<HTMLDetailsElement>(null);
  const { nativeInput, onInputModeChange, inputRef, focusBodyRef, showBody } = useEditorInput();
  const returnToDraft = useCallback(() => {
    if (focusBodyRef.current) focusBodyRef.current();
    else titleField.current?.focus();
  }, [focusBodyRef]);
  const { draft, generation, selectedId, selected, dirty, notice, plugins, downloadFor, textJob, bodyRevision, assembly, busy, dialog,
    readGrantedDraft, changeTitle, addText, changeItem, removeText, reset, importDraft, importFiles, importPayload, exportDraft, selectItem,
  } = useTaskDraftController(t);
  const title = useTextEdit(titleField, changeTitle, feedback, generation, draft.title);
  const fileChoice = useFileChoice(generation);
  const editorIntent = useEditorIntent(!nativeInput && !busy && !draft.payload.length);
  const openItem = useCallback((id: string) => { selectItem(id); showBody(); }, [selectItem, showBody]);
  const full = draft.payload.length >= MAX_TASK_PAYLOAD_ITEMS;
  const mayRevise = !!selected;
  const goToBody = useCallback(() => openPanel(bodyPanel.current), []);
  const goToReview = useCallback(() => openPanel(reviewPanel.current), []);
  const goToAssembly = useCallback(() => openPanel(assemblyPanel.current), []);
  const assistantBusy = busy || bodyRevision.controls.running || assembly.running;
  const agentPanel = useMemo(() =>
    <TaskDraftAgent key={generation} initialDraft={generation === 0} busy={assistantBusy} full={full} onEdit={returnToDraft}
      onTextReview={mayRevise ? goToReview : undefined}
      onBodyReview={mayRevise ? goToBody : undefined} onAssembly={mayRevise ? goToAssembly : undefined}
      controls={{ titleField, addButton, payloadList, readGrantedDraft, changeTitle, addText }} />,
  [generation, assistantBusy, full, readGrantedDraft, changeTitle, addText, returnToDraft, mayRevise, goToBody, goToReview, goToAssembly]);
  const activeEditor = useMemo(() => selected ? <TextPayloadEditor key={selected.id} item={selected} disabled={busy} bodyRef={bodyRevision.editorRef}
    nativeInput={nativeInput} onInputModeChange={onInputModeChange} inputRef={inputRef} focusBodyRef={focusBodyRef} fileChoice={fileChoice}
    onChange={(expected, patch) => changeItem(selected.id, generation, expected, patch)} /> : null,
  [selected, busy, generation, changeItem, nativeInput, onInputModeChange, inputRef, focusBodyRef, fileChoice, bodyRevision.editorRef]);

  return <div className="task-draft-workspace">
    {dialog}
    <div className="task-draft-top">
      <header className="page-header"><h2>{t("taskDraft.title")}</h2></header>
      {agentPanel}
    </div>
    <p className="task-draft-local-note"><WorkspaceIcon name="device" size={17} />{t("taskDraft.localOnly")}</p>
    <section className="panel task-draft-summary">
      <div className="field-label">
        <div className="task-title-header">
          <label htmlFor="task-title">{t("taskDraft.taskTitle")}</label>
          <span data-testid="task-draft-status" className="meta task-draft-status">{t(dirty ? "taskDraft.unsaved" : "taskDraft.emptyStatus")}</span>
        </div>
        <input key={generation} id="task-title" ref={titleField} data-testid="task-title" maxLength={256} disabled={busy}
          placeholder={t("taskDraft.titlePlaceholder")} {...title} />
      </div>
      <TaskDraftActions key={generation} busy={busy} plugins={plugins} importPayload={importPayload} downloadFor={downloadFor}>
        <input key={fileChoice.key} data-testid="task-draft-import" ref={upload} hidden type="file" accept=".json,application/json" disabled={busy}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; importDraft(file); }} />
        <button type="button" className="button-secondary" disabled={busy} onClick={() => fileChoice.open(upload)}>{t("taskDraft.import")}</button>
        <button data-testid="task-draft-export" type="button" className="button-primary" disabled={busy} onClick={exportDraft}><WorkspaceIcon name="download" size={16} />{t("taskDraft.export")}</button>
        <button data-testid="task-draft-reset" type="button" className="button-danger" disabled={busy} onClick={reset}>{t("taskDraft.reset")}</button>
      </TaskDraftActions>
      {notice && <p ref={feedback} className="task-draft-notice" role={notice === "taskDraft.downloadStarted" || notice === "taskDraft.filesAdded" ? "status" : "alert"}>
        {typeof notice === "string" ? t(notice) : t(notice.key, { max: notice.max })}</p>}
    </section>
    <div className="task-draft-layout">
      <aside className="panel task-payload-panel" aria-label={t("taskDraft.payload")}>
        <div className="task-payload-heading"><h3>{t("taskDraft.payload")}</h3>
          <span className="meta">{t("taskDraft.payloadCount", { count: draft.payload.length, max: MAX_TASK_PAYLOAD_ITEMS })}</span>
        </div>
        <button ref={addButton} {...editorIntent} data-testid="task-payload-add" type="button" className="button-secondary"
          disabled={busy || full} onClick={() => { if (addText()) showBody(); }}><WorkspaceIcon name="plus" size={17} />{t("taskDraft.addText")}</button>
        <input key={fileChoice.key} data-testid="task-text-import" ref={textFiles} hidden type="file" multiple
          accept={TEXT_FILE_ACCEPT}
          disabled={busy || full}
          onChange={event => {
            // FileList is live: capture it before clearing so this selection can be retried.
            const files = Array.from(event.currentTarget.files || []);
            event.currentTarget.value = ""; importFiles(files);
          }} />
        <button data-testid="task-text-import-open" type="button" className="button-secondary"
          disabled={busy || full}
          onClick={() => fileChoice.open(textFiles)}>{t("taskDraft.importFiles")}</button>
        <ul ref={payloadList} data-testid="task-payload-list" className="task-payload-list">
          <PayloadRows key={generation} items={draft.payload.map(({ id, filename }) => ({ id, filename }))}
            selectedId={selectedId} busy={busy} selectItem={openItem} />
        </ul>
        {selected && <button data-testid="task-payload-remove" type="button" className="button-danger" disabled={busy}
          onClick={removeText}>{t("taskDraft.remove")}</button>}
      </aside>
      <section key={generation} className="task-payload-content" aria-label={t("taskDraft.selectedPayload")}>
        {activeEditor ?? <div className="panel task-payload-empty">
          <span className="shortcut-icon"><WorkspaceIcon name="file" size={24} /></span>
          <h3>{t("taskDraft.emptyTitle")}</h3>
          <p className="meta">{t("taskDraft.emptyDescription")}</p>
        </div>}
      </section>
    </div>
    {selected && <TextReviewPanel key={"review-" + generation + ":" + selected.id + ":" + nativeInput}
      editor={bodyRevision.editorRef} panel={reviewPanel} source={selected} busy={assistantBusy} />}
    {selected && <BodyRevisionPanel key={generation + ":" + selected.id} controls={bodyRevision.controls}
      panel={bodyPanel} source={selected} busy={busy || assembly.running} onEdit={returnToDraft} />}
    {selected && <AssemblyPanel key={"assembly-" + generation} controls={assembly} draft={draft}
      panel={assemblyPanel} payloadList={payloadList} full={full} busy={busy || bodyRevision.controls.running}
      onEdit={id => { flushSync(() => selectItem(id)); returnToDraft(); }} />}
    <TaskTextJob key={"text-job-" + generation} controls={textJob} filename={selected?.filename}
      payloadList={payloadList} full={full} busy={assistantBusy} />
  </div>;
}
