import { useEffect, useRef, useState, type RefObject } from "react";
import type * as Monaco from "monaco-editor";
import { loader, preloadMonacoAssets } from "../../utils/monacoLoader";
import { useI18n } from "../../i18n/context";
import { resolveEditorLanguage } from "./languages";
import { configureBuiltinLanguageServices, registerBasicLanguageIntelligence } from "./languageServices";

export type EditorSession = {
  editor: Monaco.editor.IStandaloneCodeEditor;
  monaco: typeof Monaco;
  synchronize: (language: string, source: string) => void;
};

/** One owned, disposable document. No Engine, filesystem, persistence or task dependency. */
export function useEditorSession(
  container: RefObject<HTMLDivElement | null>,
  initial: { language: string; text: string },
  onChange: (source: string) => void,
  onProblems: (markers: Monaco.editor.IMarker[]) => void,
  readOnly: boolean,
) {
  const { t } = useI18n();
  const translate = useRef(t);
  translate.current = t;
  const callbacks = useRef({ onChange, onProblems, readOnly });
  const initialDocument = useRef(initial);
  callbacks.current = { onChange, onProblems, readOnly };
  const [session, setSession] = useState<EditorSession | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // Native input owns no model. Switching surfaces mounts a new document editor.
    if (!container.current) return;
    let active = true;
    let cleanup: (() => void) | undefined;
    preloadMonacoAssets();
    const cold = !loader.__getMonacoInstance();
    void loader.init().then(async (monaco: typeof Monaco) => {
      if (!active || !container.current) return;
      if (cold) {
        // Keep model creation and layout out of the AMD factory task. A hidden tab
        // can suspend animation frames, so let a timer resume the same work once.
        await new Promise<void>(resolve => {
          const resume = () => {
            window.cancelAnimationFrame(frame);
            window.clearTimeout(timer);
            resolve();
          };
          const frame = window.requestAnimationFrame(resume);
          const timer = window.setTimeout(resume, 100);
          cleanup = resume;
        });
        if (!active || !container.current) return;
      }
      // Register the container with its final palette instead of replacing the default CSS.
      monaco.editor.setTheme("vs-dark");
      configureBuiltinLanguageServices(monaco);
      // getRandomValues also works on a self-hosted HTTP LAN; randomUUID requires a secure context.
      const workspace = Array.from(crypto.getRandomValues(new Uint32Array(4)),
        part => part.toString(16).padStart(8, "0")).join("");
      let sequence = 0;
      const create = (source: string, language: string) => {
        const profile = resolveEditorLanguage(language);
        return monaco.editor.createModel(source, profile.id,
          monaco.Uri.parse(`inmemory://cyanrex-editor/${workspace}/${sequence++}/document${profile.extension}`));
      };
      let model = create(initialDocument.current.text, initialDocument.current.language);
      let synchronizing = false;
      // React echoes accepted edits. Reuse only the latest snapshot of this exact model version.
      let pending: { model: typeof model; version: number; text: string } | undefined;
      const editor = monaco.editor.create(container.current, {
        model, readOnly: callbacks.current.readOnly, automaticLayout: true, minimap: { enabled: false },
        fontSize: 14, tabSize: 2, scrollBeyondLastLine: false, wordWrap: "on",
        wordBasedSuggestions: "currentDocument", formatOnPaste: false, formatOnType: false,
        // Monaco 0.55.1's occurrence highlighter leaks a rejected delayed promise on model disposal.
        // Keep explicit reference/definition actions; avoid its global cursor-highlighting state.
        occurrencesHighlight: "off",
        ariaLabel: translate.current("editorIntelligence.ariaLabel"), renderValidationDecorations: "on",
      });
      const publishMarkers = () => {
        if (!active || editor.getModel() !== model || model.isDisposed()) return;
        callbacks.current.onProblems(monaco.editor.getModelMarkers({ resource: model.uri }).slice(0, 100));
      };
      const changed = editor.onDidChangeModelContent(() => {
        if (!active || synchronizing || editor.getModel() !== model) return;
        callbacks.current.onProblems([]);
        pending = { model, version: model.getVersionId(), text: model.getValue() };
        callbacks.current.onChange(pending.text);
      });
      const markers = monaco.editor.onDidChangeMarkers(resources => {
        if (resources.some(uri => uri.toString() === model.uri.toString())) publishMarkers();
      });
      const snippets = () => registerBasicLanguageIntelligence(monaco, editor,
        key => translate.current(key), model.getLanguageId());
      let intelligence = snippets();
      cleanup = () => {
        pending = undefined;
        intelligence.dispose(); markers.dispose(); changed.dispose();
        editor.dispose(); model.dispose();
      };
      setSession({ editor, monaco, synchronize(language, source) {
        if (!active || editor.getModel() !== model) return;
        const profile = resolveEditorLanguage(language);
        const echo = pending;
        pending = undefined;
        const sameLanguage = model.getLanguageId() === profile.id;
        if (sameLanguage) {
          const text = echo?.model === model && echo.version === model.getVersionId() ? echo.text : model.getValue();
          if (text === source) return;
        }
        // The parent owns content. Reconciliation is not another user edit or save acknowledgement.
        synchronizing = true;
        try {
          if (sameLanguage) model.setValue(source);
          else {
            const previous = model;
            model = create(source, language);
            editor.setModel(model);
            previous.dispose();
            intelligence.dispose();
            intelligence = snippets();
          }
          callbacks.current.onProblems([]);
        } finally { synchronizing = false; }
      } });
    }).catch(() => { if (active) { cleanup?.(); setFailed(true); } });
    return () => { active = false; cleanup?.(); };
  }, [container]);
  // Display-only updates preserve the owned model, providers and undo history.
  useEffect(() => {
    if (!session) return;
    const current = session.editor.getRawOptions();
    const ariaLabel = t("editorIntelligence.ariaLabel");
    if (current.ariaLabel !== ariaLabel || current.readOnly !== readOnly) {
      session.editor.updateOptions({ ariaLabel, readOnly });
    }
  }, [session, t, readOnly]);
  return { session, failed };
}
