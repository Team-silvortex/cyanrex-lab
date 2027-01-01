import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import WorkspaceIcon from "../../components/WorkspaceIcon";
import { useI18n } from "../../i18n/context";
import type { AssemblyControls } from "./assemblyReview";
import { assemblyHeading, availableAssemblyName, type AssemblyMode } from "./documentAssembly";
import type { TaskDraft } from "./taskDraft";

type Props = {
  controls: AssemblyControls;
  panel: RefObject<HTMLDetailsElement | null>;
  payloadList: RefObject<HTMLUListElement | null>;
  draft: TaskDraft;
  busy: boolean;
  full: boolean;
  onEdit: (id: string) => void;
};

type Entry = { id: string; filename: string };

const OrderPicker = memo(function OrderPicker({ entries, ids, disabled, onChange }: {
  entries: readonly Entry[];
  ids: readonly string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const [moved, setMoved] = useState("");
  const all = ids.length === entries.length;
  function choose(next: string[]) { setMoved(""); onChange(next); }
  function move(index: number, offset: number, name: string, button: HTMLButtonElement) {
    const target = index + offset;
    if (disabled || target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    flushSync(() => {
      onChange(next);
      setMoved(t("assembly.moved", { name, position: target + 1 }));
    });
    // A DOM move can blur the focused button. Keep it reachable even at either boundary.
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest" });
  }
  return <div className="assembly-picker">
    <section aria-labelledby="assembly-sources">
      <div className="assembly-heading">
        <strong id="assembly-sources">{t("assembly.sources")}</strong>
        <button type="button" className="button-secondary" data-testid="lese-assembly-all" disabled={disabled}
          onClick={() => choose(all ? [] : [...ids, ...entries.map(entry => entry.id).filter(id => !ids.includes(id))])}>
          {t(all ? "assembly.clear" : "assembly.selectAll")}
        </button>
      </div>
      <div className="assembly-scroll">
        {entries.map((entry, index) => <label key={entry.id} className="task-job-revise">
          <input type="checkbox" checked={ids.includes(entry.id)} disabled={disabled}
            data-testid={"lese-assembly-source-" + entry.id}
            onChange={event => choose(event.target.checked ? [...ids, entry.id] : ids.filter(id => id !== entry.id))} />
          <span>#{index + 1} · <bdi>{entry.filename}</bdi></span>
        </label>)}
      </div>
    </section>
    <section aria-labelledby="assembly-order">
      <div className="assembly-heading">
        <strong id="assembly-order">{t("assembly.order")}</strong>
        <span className="count-badge" aria-live="polite">{t("assembly.selected", { count: ids.length })}</span>
      </div>
      <ol className="assembly-scroll" data-testid="lese-assembly-order">
        {ids.map((id, index) => {
          const source = entries.find(entry => entry.id === id);
          if (!source) return null;
          const name = assemblyHeading(entries, source);
          return <li key={id} data-source={id}>
            <span><bdi>{name}</bdi></span>
            {[-1, 1].map(offset => {
              const up = offset < 0;
              const action = t(up ? "assembly.moveUp" : "assembly.moveDown", { name });
              return <button key={offset} type="button" className="button-secondary" aria-label={action} title={action}
                data-testid={"lese-assembly-" + (up ? "up-" : "down-") + id} disabled={disabled}
                aria-disabled={up ? index === 0 : index === ids.length - 1}
                onClick={event => move(index, offset, name, event.currentTarget)}>
                <WorkspaceIcon name="arrow" size={18} />
              </button>;
            })}
          </li>;
        })}
      </ol>
      <p className="meta">{t("assembly.orderHint")}</p>
      <span className="sr-only" aria-live="polite">{moved}</span>
    </section>
  </div>;
}, (a, b) => a.ids === b.ids && a.disabled === b.disabled && a.onChange === b.onChange
  && a.entries.length === b.entries.length && a.entries.every((v, i) =>
    v.id === b.entries[i].id && v.filename === b.entries[i].filename));

export default function AssemblyPanel({ controls, panel, payloadList, draft, busy, full, onEdit }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<AssemblyMode>("combine");
  const [customName, setName] = useState<string>();
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const select = useCallback((next: string[]) => { setIds(next); setError(""); }, []);
  const main = useRef<HTMLButtonElement>(null);
  const resume = useRef(false);
  const { view, running } = controls;
  const state = view?.state;
  const output = view?.output;
  const name = customName ?? availableAssemblyName(draft, t("assembly." + mode + "Name"));
  useLayoutEffect(() => {
    const remaining = ids.filter(id => draft.payload.some(item => item.id === id));
    if (remaining.length !== ids.length) { setIds(remaining); setError("assembly.removed"); }
    else setError("");
  }, [draft]);
  useLayoutEffect(() => {
    if (!state && resume.current) {
      resume.current = false;
      panel.current?.querySelector<HTMLElement>(full ? "summary" : "select")?.focus();
    }
  }, [state, panel, full]);
  useEffect(() => {
    if (state && !busy && panel.current?.open && document.activeElement === document.body) main.current?.focus();
  }, [state, busy, panel]);

  return <details ref={panel} id="lese-assembly-panel" className="panel task-text-job body-revision assembly-panel"
    data-testid="lese-assembly-panel">
    <summary onClick={() => { if (panel.current?.open && running) controls.stop(); }}>{t("assembly.name")}</summary>
    <div className="task-job-body">
      {!view ? <>
        <p className="meta">{t("assembly.scope")}</p>
        <div className="body-revision-fields">
          <label className="field-label">
            <span>{t("assembly.mode")}</span>
            <select data-testid="lese-assembly-mode" value={mode} disabled={busy || full}
              onChange={event => { setMode(event.target.value === "index" ? "index" : "combine"); setError(""); }}>
              <option value="combine">{t("assembly.combine")}</option>
              <option value="index">{t("assembly.index")}</option>
            </select>
          </label>
          <label className="field-label">
            <span>{t("assembly.filename")}</span>
            <input data-testid="lese-assembly-name" value={name} autoComplete="off" maxLength={128} dir="auto"
              disabled={busy || full} onChange={event => { setName(event.target.value); setError(""); }} />
          </label>
        </div>
        <OrderPicker entries={draft.payload.map(({ id, filename }) => ({ id, filename }))} ids={ids}
          disabled={busy || full} onChange={select} />
        {full && <p role="status">{t("taskDraft.tooMany")}</p>}
        <button type="button" className="button-secondary" data-testid="lese-assembly-preview"
          disabled={busy || full || !ids.length || !name.trim()}
          onClick={() => setError(controls.preview(ids, mode, name, payloadList.current))}>
          {t("assembly.preview")}
        </button>
        {error && <p className="error" role="alert">{t(error)}</p>}
      </> : <>
        <p role="status" data-testid="lese-assembly-status" data-state={state}>
          {output && <><bdi>{output.filename}</bdi> · </>}{t(view.message ?? "assembly." + state)}
        </p>
        <div className="task-job-controls">
          {running ? <button ref={main} type="button" className="button-secondary" data-testid="lese-assembly-takeover"
            onClick={controls.stop}>{t("bodyRevision.takeover")}</button> : <>
            {output && <button ref={main} type="button" className="button-primary" data-testid="lese-assembly-edit"
              disabled={busy} onClick={() => { setName(undefined); controls.next(); onEdit(output.id); }}>{t("assembly.edit")}</button>}
            <button ref={output ? undefined : main} type="button" className="button-secondary"
              data-testid="lese-assembly-next" disabled={busy}
              onClick={() => { if (output) setName(undefined); resume.current = true; controls.next(); }}>
              {t("assembly.next")}
            </button>
          </>}
        </div>
        {view.report && <details><summary>{t("draftAgent.report")}</summary>
          <pre data-testid="lese-assembly-report" dir="ltr">{JSON.stringify(view.report, null, 2)}</pre></details>}
      </>}
    </div>
  </details>;
}
