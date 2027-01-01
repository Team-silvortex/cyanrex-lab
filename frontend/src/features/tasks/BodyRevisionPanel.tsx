import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useI18n } from "../../i18n/context";
import { MAX_TEXT_BYTES, type TextPayloadItem } from "./taskDraft";
import type { BodyRevisionControls } from "./useBodyRevision";

type Props = {
  controls: BodyRevisionControls;
  panel: RefObject<HTMLDetailsElement | null>;
  source: TextPayloadItem;
  busy: boolean;
  onEdit: () => void;
};

function ProposalFields({ controls, source, busy }: Pick<Props, "controls" | "source" | "busy">) {
  const { t } = useI18n();
  const [replace, setReplace] = useState(!!source.text);
  const [find, setFind] = useState("");
  const [value, setValue] = useState("");
  const [failure, setFailure] = useState<{ at: number; key: string }>();
  const setError = (key: string) => setFailure(key ? { at: source.revision, key } : undefined);
  if (controls.view) return null;
  return <>
    <p className="meta">{t("bodyRevision.scope")}</p>
    <div className="body-revision-fields">
      <label className="field-label">
        <span>{t("bodyRevision.mode")}</span>
        <select data-testid="lese-body-mode" value={replace ? "replace" : "append"} disabled={busy}
          onChange={event => { setReplace(event.target.value === "replace"); setError(""); }}>
          <option value="replace">{t("bodyRevision.replace")}</option>
          <option value="append">{t("bodyRevision.append")}</option>
        </select>
      </label>
      {replace && <label className="field-label">
        <span>{t("bodyRevision.find")}</span>
        <input data-testid="lese-body-find" value={find} dir="auto" autoComplete="off" maxLength={MAX_TEXT_BYTES}
          disabled={busy} onChange={event => { setFind(event.target.value); setError(""); }} />
      </label>}
    </div>
    <label className="field-label">
      <span>{t(replace ? "bodyRevision.replacement" : "bodyRevision.paragraph")}</span>
      <textarea data-testid="lese-body-value" value={value} rows={3} dir="auto" maxLength={MAX_TEXT_BYTES}
        disabled={busy} onChange={event => { setValue(event.target.value); setError(""); }} />
    </label>
    <button type="button" className="button-secondary" data-testid="lese-body-preview"
      disabled={busy || (replace ? !find : !value.trim())} onClick={() => setError(controls.preview(
        replace ? { mode: "replace", find, value } : { mode: "append", value }))}>{t("bodyRevision.preview")}</button>
    {failure?.at === source.revision && <p className="error" role="alert">{t(failure.key)}</p>}
  </>;
}

export default function BodyRevisionPanel({ controls, source, panel, busy, onEdit }: Props) {
  const { t } = useI18n();
  const main = useRef<HTMLButtonElement>(null);
  const resume = useRef(false);
  const [restoreError, setRestoreError] = useState("");
  const { view, running, restore } = controls;
  const state = view?.state;
  useLayoutEffect(() => {
    if (!state && resume.current) {
      resume.current = false;
      panel.current?.querySelector<HTMLElement>("input, textarea")?.focus();
    }
  }, [state, panel]);
  useEffect(() => {
    if (!state || busy || !panel.current) return;
    // Model-file reviews can start from the next card. Return to the result
    // when the trigger disappears, without following someone back into the editor.
    if (state === "running") panel.current.open = true;
    if (document.activeElement === document.body && panel.current.open) main.current?.focus();
  }, [state, busy, panel]);
  return <details ref={panel} id="lese-body-panel" className="panel task-text-job body-revision" data-testid="lese-body-panel">
    <summary onClick={() => { if (panel.current?.open && running) controls.stop(); }}>{t("bodyRevision.name")}</summary>
    <div className="task-job-body">
      <p>{t("taskDraft.selectedPayload")} · <bdi>{source.filename}</bdi></p>
      {(!view || state === "running" || state === "stopped" || state === "failed") &&
        <ProposalFields controls={controls} source={source} busy={busy} />}
      {view && <p role="status" data-testid="lese-body-status" data-state={view.state}>
        {t(view.message ?? "bodyRevision." + view.state)}
      </p>}
      {(view || restore) && <div className="task-job-controls">
        {view && <>
          <button type="button" ref={main} className="button-primary" disabled={busy}
            data-testid={running ? "lese-body-takeover" : "lese-body-edit"}
            onClick={() => { controls.stop(); onEdit(); }}>
            {t(running ? "bodyRevision.takeover" : "bodyRevision.edit")}
          </button>
          {!running && <button type="button" className="button-secondary" data-testid="lese-body-next" disabled={busy}
            onClick={() => { resume.current = true; setRestoreError(""); controls.next(); }}>
            {t("bodyRevision.next")}
          </button>}
        </>}
        {restore && <button type="button" className="button-secondary" disabled={busy}
          data-testid="lese-body-restore" onClick={() => setRestoreError(restore())}>
          {t("bodyRevision.restore")}
        </button>}
      </div>}
      {restore && restoreError && <p role="alert" className="error">{t(restoreError)}</p>}
      {view?.report && <details><summary>{t("draftAgent.report")}</summary>
        <pre data-testid="lese-body-report" dir="ltr">{JSON.stringify(view.report, null, 2)}</pre></details>}
    </div>
  </details>;
}
