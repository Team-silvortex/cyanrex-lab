import { memo, useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref, type RefObject } from "react";
import type * as Monaco from "monaco-editor";
import { useI18n } from "../../i18n/context";
import { useConfirmedAction } from "../../components/useConfirmedAction";
import type { useFileChoice } from "../../components/useFileChoice";
import { BUILTIN_LANGUAGES, detectEditorLanguage, getEditorLanguage, resolveEditorLanguage } from "./languages";
import { decodeEditorBytes, MAX_EDITOR_IMPORT_BYTES, safeEditorFilename, TEXT_FILE_ACCEPT } from "./document";
import { useEditorSession, type EditorSession } from "./useEditorSession";
import { useTextEdit } from "./useTextEdit";

const editorTools = [
  ["completion", "editor.action.triggerSuggest"],
  ["format", "editor.action.formatDocument"],
  ["symbols", "editor.action.quickOutline"],
] as const;

export type TextEditorDocument = {
  id: string; revision: number; filename: string; language: string; text: string;
};
export type ReviewBodyHandle = {
  readonly owner: object;
  matches(item: TextEditorDocument): boolean;
  locate(expected: TextEditorDocument, start: number, end: number): boolean;
  replace(expected: TextEditorDocument, text: string): void;
};
type TextEditorPatch = Partial<Pick<TextEditorDocument, "filename" | "language" | "text">>;
type Props = {
  item: TextEditorDocument;
  onChange: (expectedRevision: number, patch: TextEditorPatch) => void;
  disabled?: boolean;
  nativeInput: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  fileChoice: ReturnType<typeof useFileChoice>;
  focusBodyRef?: Ref<() => void>;
  bodyRef?: Ref<ReviewBodyHandle>;
  onInputModeChange?: (native: boolean) => void;
};

// Body edits advance the revision but do not change the filename or language selector.
const DocumentFields = memo(function DocumentFields({ filename, language, busy, update, owner, feedback }: {
  filename: string; language: string; busy: boolean; update: (patch: TextEditorPatch) => boolean;
  owner: number; feedback: RefObject<HTMLParagraphElement | null>;
}) {
  const { t } = useI18n();
  const field = useRef<HTMLInputElement>(null);
  const name = useTextEdit(field, value => value === filename || update({ filename: value }), feedback, owner, filename);
  const changeLanguage = (id: string) => {
    const next = getEditorLanguage(id);
    if (!next || busy) return;
    update({ language: id, ...(/^untitled\.[a-z]+$/.test(filename) ? { filename: `untitled${next.extension}` } : {}) });
  };
  return <>
    <label className="field-label"><span>{t("editor.filename")}</span>
      <input ref={field} data-testid="editor-filename" maxLength={128} disabled={busy} {...name} />
    </label>
    <label className="field-label"><span>{t("editor.language")}</span>
      <select data-testid="language-select" value={language} disabled={busy} onChange={event => changeLanguage(event.target.value)}>
        {!getEditorLanguage(language) && <option value={language}>{language}</option>}
        {BUILTIN_LANGUAGES.map(item => <option key={item.id} value={item.id}>
          {item.id === "plaintext" ? t("editorIntelligence.plainText") : item.label}
        </option>)}
      </select>
    </label>
  </>;
});

// A textarea can have the right selection while still showing the first line.
// Measure only on an explicit jump, with the same soft wrapping and padding.
// Never set the live field's value: that would reset its native undo history.
function revealTextSelection(field: HTMLTextAreaElement) {
  if (!field.parentElement || field.scrollHeight <= field.clientHeight) return;
  const measure = document.createElement("textarea");
  measure.className = field.className;
  measure.readOnly = true;
  measure.inert = true;
  measure.spellcheck = false;
  measure.rows = 1;
  Object.assign(measure.style, {
    position: "fixed", top: "0", left: "0", visibility: "hidden", overflow: "hidden",
    boxSizing: "border-box", border: "0", height: "0", minHeight: "0", width: field.clientWidth + "px",
  });
  field.parentElement.appendChild(measure);
  try {
    measure.value = field.value.slice(0, field.selectionEnd);
    const style = getComputedStyle(measure);
    const bottom = measure.scrollHeight - parseFloat(style.paddingBottom);
    field.scrollTop = bottom - (field.clientHeight + parseFloat(style.lineHeight)) / 2;
  } finally { measure.remove(); }
}

function TouchText({ inputRef, feedback, owner, source, busy, update }: {
  inputRef: Props["inputRef"]; feedback: RefObject<HTMLParagraphElement | null>;
  owner: number; source: string; busy: boolean; update: (patch: TextEditorPatch) => boolean;
}) {
  const { t } = useI18n();
  const display = useMemo(() => source.replace(/\r\n?/g, "\n"), [source]);
  const input = useTextEdit(inputRef, text => text === source || update({ text }), feedback, owner, display, source);
  return <textarea ref={inputRef} className="editor-text" data-testid="editor-text" aria-label={t("editor.touchText")}
    readOnly={busy} autoCapitalize="off" autoCorrect="off" spellCheck={false} {...input} />;
}

/** A content editor, not a content store. The parent owns the document and accepts each revision. */
export default function EditorWorkspace(props: Props) {
  // An explicit mode change disposes the previous editor, never the parent's accepted draft.
  return <DocumentEditor key={props.nativeInput ? "native" : "monaco"} {...props} />;
}

function DocumentEditor({ item, onChange, disabled = false, nativeInput, inputRef, focusBodyRef, bodyRef, onInputModeChange, fileChoice }: Props) {
  const { t } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const owner = useRef({});
  const composing = useRef<HTMLElement | null>(null);
  const [history, setHistory] = useState({ body: 0, name: 0 });
  const [working, setWorking] = useState(false);
  const live = useRef({ item, onChange, disabled, working, generation: history.body });
  live.current = { item, onChange, disabled, working, generation: history.body };
  const editorSession = useRef<EditorSession | null>(null);
  const [problems, setProblems] = useState<Monaco.editor.IMarker[]>([]);
  const [notice, setNotice] = useState("");
  const safety = useConfirmedAction();
  const commit = (patch: TextEditorPatch, expected = live.current.item.revision) => {
    const current = live.current;
    if (!mounted.current || current.disabled || current.item.revision !== expected) throw new Error("taskDraft.stale");
    current.onChange(expected, patch);
    // Monaco can dispatch multiple edits before React renders the parent's accepted revision.
    live.current = { ...current, item: { ...current.item, ...patch, revision: expected + 1 } };
    setNotice("");
  };
  const commitEdit = (patch: TextEditorPatch) => {
    if (safety.isBusy()) throw new Error("taskDraft.stale");
    commit(patch);
  };
  const replace = (patch: TextEditorPatch, expected: number) => {
    commit(patch, expected);
    // Only a successful replacement retires undo. Clearing text leaves the filename alone.
    setHistory(previous => ({ body: previous.body + 1, name: previous.name + Number(patch.filename !== undefined) }));
  };
  const commitRef = useRef(commitEdit); commitRef.current = commitEdit;
  const changed = useCallback((text: string | null) => {
    try {
      if (text === null) throw new Error("taskDraft.stale");
      commitRef.current({ text });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "taskDraft.invalid");
      const currentSession = editorSession.current;
      const model = currentSession?.editor.getModel();
      queueMicrotask(() => {
        if (mounted.current && currentSession === editorSession.current && currentSession?.editor.getModel() === model) {
          const { item, generation } = live.current;
          currentSession?.synchronize(item.language, { text: item.text, generation });
        }
      });
    }
  }, []);
  const content = useMemo(() => ({ language: item.language, text: item.text, generation: history.body }),
    [item.language, item.text, history.body]);
  const { session, failed } = useEditorSession(container, content, changed, markers => {
    setProblems(previous => !previous.length && !markers.length ? previous : markers);
  }, disabled || safety.busy);
  editorSession.current = session;
  useImperativeHandle(focusBodyRef, () => () => {
    const field = nativeInput ? inputRef.current : container.current;
    if (!field?.isConnected) return;
    if (session) session.editor.focus();
    else field.focus({ preventScroll: true });
    field.scrollIntoView({ block: "center", inline: "nearest" });
  }, [nativeInput, inputRef, session]);
  const locked = disabled || safety.busy || working;
  const busy = locked || (!nativeInput && !session);
  useLayoutEffect(() => {
    // A handoff can precede the local Monaco download. The focused surface is
    // the request itself: moving away, switching items or unmounting cancels it.
    if (session && !busy && document.activeElement === container.current) session.editor.focus();
  }, [session, busy]);
  const { filename, language } = item;
  const profile = resolveEditorLanguage(language);
  const unsupportedHint = !getEditorLanguage(language);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => {
    // A synchronous replacement must expose its new model before the caller re-reads it.
    session?.synchronize(content.language, content);
  }, [session, content]);
  useImperativeHandle(bodyRef, (): ReviewBodyHandle => {
    // Read the actual input only on review, commit or verification. A native IME
    // preview can still be pending even when its text equals the accepted source.
    const matches = (expected: TextEditorDocument) => {
      const { item, generation, disabled, working } = live.current;
      if (!mounted.current || disabled || working || safety.isBusy() || composing.current?.isConnected
        || item.id !== expected.id || item.revision !== expected.revision || item.text !== expected.text
        || item.filename !== expected.filename || item.language !== expected.language) return false;
      if (!nativeInput) return editorSession.current?.matches({ text: item.text, generation }) ?? false;
      const field = inputRef.current;
      return !!field?.isConnected && !field.disabled && !field.readOnly && field.value === item.text.replace(/\r\n?/g, "\n");
    };
    function locate(expected: TextEditorDocument, start: number, end: number) {
      if (!matches(expected) || start < 0 || start >= end || end > expected.text.length) return false;
      // Review offsets are in the original string. Only the display normalizes
      // line breaks, and Monaco keeps a leading BOM outside its editable range.
      const offset = (at: number, eol: string) => expected.text.slice(0, at).replace(/\r\n?|\n/g, eol).length;
      if (nativeInput) {
        const field = inputRef.current!;
        field.focus({ preventScroll: true });
        field.setSelectionRange(offset(start, "\n"), offset(end, "\n"));
        revealTextSelection(field);
        field.scrollIntoView({ block: "center", inline: "nearest" });
        return document.activeElement === field;
      }
      const session = editorSession.current;
      const model = session?.editor.getModel();
      if (!session || !model) return false;
      const bom = model.getValueLength(undefined, true) - model.getValueLength();
      if (start < bom) return false;
      const position = (at: number) => model.getPositionAt(offset(at, model.getEOL()) - bom);
      const range = session.monaco.Range.fromPositions(position(start), position(end));
      if (model.getValueInRange(range) !== expected.text.slice(start, end)) return false;
      session.editor.focus();
      session.editor.setSelection(range);
      session.editor.revealRangeInCenter(range, session.monaco.editor.ScrollType.Immediate);
      container.current?.scrollIntoView({ block: "center", inline: "nearest" });
      return session.editor.hasTextFocus();
    }
    return { owner: owner.current, matches, locate, replace(expected, text) {
      if (!matches(expected)) throw new Error("taskDraft.stale");
      replace({ text }, expected.revision);
    } };
  }, [nativeInput, inputRef, safety.isBusy]);
  const update = useCallback((patch: TextEditorPatch) => {
    if (busy) return false;
    try { commitRef.current(patch); return true; }
    catch (error) { setNotice(error instanceof Error ? error.message : "taskDraft.invalid"); return false; }
  }, [busy]);
  const feedback = useRef<HTMLParagraphElement>(null);

  const importFile = (file: File | undefined) => {
    if (!file || busy || safety.isBusy()) return;
    if (file.size > MAX_EDITOR_IMPORT_BYTES) { setNotice("editor.tooLarge"); return; }
    const expected = live.current.item.revision;
    const model = session?.editor.getModel();
    safety.request({ action: t("editor.import"), description: t("editor.replaceConfirm"),
      targets: [filename, safeEditorFilename(file.name)],
      details: [{ label: t("editor.fileSize"), value: `${file.size} B` }],
    }, async signal => {
      let source: string;
      try { source = decodeEditorBytes(new Uint8Array(await file.arrayBuffer())); }
      catch (error) { throw new Error(t(error instanceof Error && error.message.startsWith("editor.") ? error.message : "editor.importFailed")); }
      if (signal.aborted || !mounted.current) return;
      if (live.current.item.revision !== expected || session?.editor.getModel() !== model) throw new Error(t("editor.draftChanged"));
      const next = detectEditorLanguage(file.name);
      try { replace({ language: next.id, text: source, filename: safeEditorFilename(file.name) }, expected); }
      catch (error) { throw new Error(t(error instanceof Error ? error.message : "taskDraft.invalid")); }
    });
  };
  const reset = () => {
    if (busy || safety.isBusy()) return;
    const expected = live.current.item.revision;
    safety.request({ action: t("editor.reset"), description: t("editor.resetConfirm"), targets: [filename] }, () => {
      try { replace({ text: "" }, expected); }
      catch (error) { throw new Error(t(error instanceof Error ? error.message : "taskDraft.invalid")); }
    });
  };
  const download = () => {
    if (busy || safety.isBusy() || (!nativeInput && !session?.editor.getModel())) return;
    const url = URL.createObjectURL(new Blob([live.current.item.text], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = safeEditorFilename(filename); anchor.hidden = true;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    // The browser owns the download; requesting it is not proof of a successful disk write.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("editor.downloadStarted");
  };
  const runAction = async (id: string) => {
    if (!session || busy) return;
    session.editor.focus();
    const action = session.editor.getAction(id);
    if (!action || !action.isSupported()) { setNotice("editor.actionUnavailable"); return; }
    // An already pending review can resume before React paints the busy state.
    live.current.working = true;
    setWorking(true);
    try { await action.run(); }
    catch { if (mounted.current) setNotice("editor.actionUnavailable"); }
    finally {
      live.current.working = false;
      if (mounted.current) setWorking(false);
    }
  };

  // Only the native surface needs React to paint its value. Monaco paints its own model.
  const nativeSource = nativeInput ? item.text : undefined;
  const actions = useRef({ importFile, download, reset, runAction });
  useLayoutEffect(() => { actions.current = { importFile, download, reset, runAction }; });
  const { dialog } = safety;
  return useMemo(() => <div className="language-workspace">
    {dialog}
    <section className="panel language-editor-panel"
      onCompositionStartCapture={event => { if (event.target instanceof HTMLElement) composing.current = event.target; }}
      onCompositionEndCapture={() => { composing.current = null; }}
      onBlurCapture={event => { if (event.target === composing.current) composing.current = null; }}>
      <div className="language-editor-toolbar">
        <DocumentFields key={history.name} owner={history.name} feedback={feedback} filename={filename}
          language={language} busy={busy} update={update} />
        <div className="language-editor-buttons" role="group" aria-label={t("editor.title")}>
          <input key={fileChoice.key + ":" + history.body} data-testid="editor-import" ref={upload} type="file" accept={TEXT_FILE_ACCEPT} hidden onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ""; actions.current.importFile(file);
          }} />
          <button className="button-secondary" disabled={busy} onClick={() => fileChoice.open(upload)}>{t("editor.import")}</button>
          <button data-testid="editor-download" className="button-primary" disabled={busy} onClick={() => actions.current.download()}>{t("editor.download")}</button>
          <button data-testid="editor-reset" className="button-danger" disabled={busy} onClick={() => actions.current.reset()}>{t("editor.reset")}</button>
        </div>
      </div>
      {onInputModeChange && <div className="editor-mode">
        <strong>{nativeInput ? t("editor.touchText") : "Monaco"}</strong>
        <button type="button" className="button-secondary" data-testid="editor-switch" disabled={locked}
          onClick={() => { if (!safety.isBusy()) onInputModeChange(!nativeInput); }}>
          {t(nativeInput ? "editor.useMonaco" : "editor.useTouch")}
        </button>
      </div>}
      {!nativeInput && <div className="language-editor-tools" hidden={!profile.capabilities.length}>
        {editorTools.map(([capability, action]) => {
          const supported = profile.capabilities.includes(capability);
          return <button type="button" key={capability} data-testid={`editor-${capability}`}
            className="button-secondary" hidden={!supported} disabled={busy || !supported}
            onClick={() => void actions.current.runAction(action)}>{t(`editor.${capability}`)}</button>;
        })}
      </div>}
      {unsupportedHint && <p data-testid="editor-unsupported-hint" className="meta" role="status">
        {t("editor.unsupportedHint", { language })}
      </p>}
      {!nativeInput && !session && <p role={failed ? "alert" : "status"}>{t(failed ? "editor.loadFailed" : "editor.loading")}</p>}
      {nativeSource !== undefined
        ? <TouchText key={history.body} owner={history.body} source={nativeSource} busy={busy}
            inputRef={inputRef} feedback={feedback} update={update} />
        : <div ref={container} className="language-editor-surface" tabIndex={-1} />}
      {notice && <p ref={feedback} role={notice === "editor.downloadStarted" ? "status" : "alert"} className="editor-notice">{t(notice)}</p>}
      <div data-testid="editor-capabilities" className="editor-capabilities">
        {!nativeInput && <>
          <strong>{t(`editor.tier.${profile.tier}`)}</strong>
          <span>{profile.capabilities.map(capability => t(`editor.capability.${capability}`)).join(" · ") || t("editor.noService")}</span>
        </>}
        <span>{t("editor.unsaved")}</span>
      </div>
    </section>
    {!nativeInput && <>
      <section className="panel editor-problems" data-testid="editor-problems" aria-label={t("editor.problems")}>
        <h3>{t("editor.problems")} {profile.capabilities.includes("diagnostics") && `(${problems.length})`}</h3>
        {!profile.capabilities.includes("diagnostics") ? <p className="meta">{t("editor.noDiagnostics")}</p>
          : problems.length === 0 ? <p className="meta">{t("editor.noProblems")}</p>
            : <ul>{problems.map((marker, index) => <li key={`${marker.startLineNumber}:${marker.startColumn}:${index}`}>
              <button type="button" className="button-secondary" disabled={busy} onClick={() => {
                session?.editor.setPosition({ lineNumber: marker.startLineNumber, column: marker.startColumn });
                session?.editor.revealLineInCenter(marker.startLineNumber); session?.editor.focus();
              }}>{marker.startLineNumber}:{marker.startColumn} · {marker.message}</button>
            </li>)}</ul>}
      </section>
      <p className="meta">{t("editor.serviceLimits")}</p>
    </>}
  </div>, [busy, dialog, failed, fileChoice, filename, history, inputRef, language, locked, nativeInput, nativeSource, notice, onInputModeChange,
    problems, profile, safety.isBusy, session, t, unsupportedHint, update]);
}
