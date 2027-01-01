import { useEffect, useRef, useState, type RefObject } from "react";
import type * as Monaco from "monaco-editor";
import { loader, preloadMonacoAssets, transientEditorOptions } from "../../utils/monacoLoader";
import { useI18n } from "../../i18n/context";
import { resolveEditorLanguage } from "./languages";
import { configureBuiltinLanguageServices, registerBasicLanguageIntelligence } from "./languageServices";
import { modelLineEndings } from "./document";

type EditorSource = { text: string; generation: number };

export type EditorSession = {
  editor: Monaco.editor.IStandaloneCodeEditor;
  monaco: typeof Monaco;
  matches: (source: EditorSource) => boolean;
  synchronize: (language: string, source: EditorSource) => void;
};

/** One owned, disposable document. No Engine, filesystem, persistence or task dependency. */
export function useEditorSession(
  container: RefObject<HTMLDivElement | null>,
  content: EditorSource & { language: string },
  onChange: (source: string | null) => void,
  onProblems: (markers: Monaco.editor.IMarker[]) => void,
  readOnly: boolean,
) {
  const { t } = useI18n();
  const translate = useRef(t);
  translate.current = t;
  const callbacks = useRef({ onChange, onProblems, readOnly, content });
  callbacks.current = { onChange, onProblems, readOnly, content };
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
      monaco.editor.setTheme("vs");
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
      const initial = callbacks.current.content;
      let model = create(initial.text, initial.language);
      let synchronizing = false;
      // The model normalizes line breaks. Keep the source associated with this
      // exact version so a React echo doesn't reset undo or normalize the payload.
      const capture = ({ text, generation }: EditorSource) => ({ text, generation, version: model.getVersionId() });
      let current = capture(initial);
      let restore = modelLineEndings(current.text, model.getEOL());
      const editor = monaco.editor.create(container.current, {
        model, readOnly: callbacks.current.readOnly, automaticLayout: true, minimap: { enabled: false },
        fontSize: 14, tabSize: 2, scrollBeyondLastLine: false, wordWrap: "on",
        wordBasedSuggestions: "currentDocument", formatOnPaste: false, formatOnType: false,
        ...transientEditorOptions,
        ariaLabel: translate.current("editorIntelligence.ariaLabel"), renderValidationDecorations: "on",
      });
      const publishMarkers = () => {
        if (!active || editor.getModel() !== model || model.isDisposed()) return;
        callbacks.current.onProblems(monaco.editor.getModelMarkers({ resource: model.uri }).slice(0, 100));
      };
      const changed = editor.onDidChangeModelContent(event => {
        if (!active || synchronizing || editor.getModel() !== model) return;
        callbacks.current.onProblems([]);
        const value = model.getValue(undefined, true);
        if (event.isFlush || event.isEolChange) restore = modelLineEndings(value, model.getEOL());
        const text = restore(value, event, model.getAlternativeVersionId());
        if (text !== null) current = capture({ text, generation: current.generation });
        callbacks.current.onChange(text);
      });
      const markers = monaco.editor.onDidChangeMarkers(resources => {
        if (resources.some(uri => uri.toString() === model.uri.toString())) publishMarkers();
      });
      const snippets = () => registerBasicLanguageIntelligence(monaco, editor,
        key => translate.current(key), model.getLanguageId());
      let intelligence = snippets();
      cleanup = () => {
        intelligence.dispose(); markers.dispose(); changed.dispose();
        editor.dispose(); model.dispose();
      };
      const matches = ({ text, generation }: EditorSource) =>
        active && !synchronizing && !callbacks.current.readOnly && !editor.inComposition && !editor.getRawOptions().readOnly
        && !!container.current?.isConnected && container.current.contains(editor.getDomNode())
        && editor.getModel() === model && !model.isDisposed() && current.version === model.getVersionId()
        && current.generation === generation && current.text === text
        // Normalize only the display comparison. Keep the payload's exact separators and BOM.
        && model.getValue(monaco.editor.EndOfLinePreference.LF, true) === text.replace(/\r\n?/g, "\n");
      setSession({ editor, monaco, matches, synchronize(language, source) {
        if (!active || editor.getModel() !== model) return;
        const profile = resolveEditorLanguage(language);
        // Even an identical imported file starts a new history. A React echo,
        // locale change or rejected edit keeps the current model.
        const sameDocument = source.generation === current.generation && model.getLanguageId() === profile.id;
        if (sameDocument && current.version === model.getVersionId() && current.text === source.text) return;
        // The parent owns content. Reconciliation is not another user edit or save acknowledgement.
        synchronizing = true;
        try {
          if (sameDocument) model.setValue(source.text);
          else {
            const previous = model;
            model = create(source.text, language);
            editor.setModel(model);
            previous.dispose();
            intelligence.dispose();
            intelligence = snippets();
          }
          current = capture(source);
          restore = modelLineEndings(source.text, model.getEOL());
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
