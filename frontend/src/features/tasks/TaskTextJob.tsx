import { useEffect, useRef, useState, type RefObject } from "react";
import { useI18n } from "../../i18n/context";
import type { TextJobControls } from "./useTextJob";

type Props = {
  controls: TextJobControls;
  filename?: string;
  payloadList: RefObject<HTMLUListElement | null>;
  full: boolean;
  busy: boolean;
};

export default function TaskTextJob({ controls, filename, payloadList, full, busy }: Props) {
  const { t } = useI18n();
  const [instruction, setInstruction] = useState("");
  const [revisionRequest, setRevisionRequest] = useState("");
  const revise = !!controls.pending && controls.pending === revisionRequest;
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const nextStep = useRef<HTMLParagraphElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<"next" | "edit" | "picker" | { added: string } | null>(null);
  const discard = () => {
    focusAfter.current = "edit";
    controls.clear();
  };
  // A confirmation can still be modal when the next controls mount. Restore focus once,
  // after the dialog and file read finish, without moving it away from a user's newer choice.
  useEffect(() => { if (controls.pending) focusAfter.current = "next"; }, [controls.pending]);
  useEffect(() => {
    const target = focusAfter.current;
    if (!target || busy || controls.reading) return;
    focusAfter.current = null;
    if (document.activeElement !== document.body) return;
    if (target === "next") nextStep.current?.focus();
    else if (target === "picker") picker.current?.focus();
    else if (target === "edit") {
      const el = field.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    } else {
      const row = payloadList.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if (row?.dataset.payloadId === target.added) row.focus();
    }
  }, [busy, controls.pending, controls.reading, payloadList]);
  const locked = busy || full || !filename;
  return <details className="panel task-text-job" data-testid="text-job">
    <summary>{t("textJob.name")} <span className="count-badge">BYOK</span></summary>
    <div className="task-job-body">
      {!controls.pending && <p className="meta">{t("textJob.scope")}</p>}
      <p className="meta" data-testid="text-job-guidance" id="text-job-guidance">{t("textJob.guidance")}</p>
      {filename ? <p>{t("taskDraft.selectedPayload")} · <bdi>{filename}</bdi></p>
        : <p className="meta">{t("textJob.select")}</p>}
      {controls.pending ? <details>
        <summary>{t("textJob.instruction")}</summary>
        <p className="task-job-instruction" dir="auto">{instruction}</p>
      </details> : <label className="field-label">
        <span>{t("textJob.instruction")}</span>
        <textarea ref={field} data-testid="text-job-instruction" rows={3} dir="auto" maxLength={4096} aria-describedby="text-job-guidance"
          placeholder={t("textJob.example")} value={instruction} onChange={event => setInstruction(event.target.value)}
          disabled={locked} />
      </label>}
      {controls.pending ? <>
        <p className="meta" tabIndex={-1} ref={nextStep}>{t("textJob.next")}</p>
        <p className="meta">{t("textJob.preview")}</p>
        <code dir="ltr">node sdk-js/host/run.mjs --profile "PRIVATE_DIR/cyanrex-model-profile.json" --request "PRIVATE_DIR/cyanrex-request-{controls.pending}.json"</code>
        <p className="meta">{t("textJob.privacy")}</p>
        <input key={controls.pending + "/" + revise} type="file" accept=".json,application/json" hidden ref={input} disabled={locked || controls.reading}
          data-testid="text-job-picker" onChange={event => {
            if (event.currentTarget !== input.current) return;
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            focusAfter.current = "picker";
            void controls.accept(file, id => { focusAfter.current = { added: id }; }, revise);
          }} />
        <div className="task-job-controls">
          <button ref={picker} type="button" className="button-primary" data-testid="text-job-import"
            aria-describedby={revise ? "text-job-review-mode" : undefined}
            disabled={locked || controls.reading} onClick={() => input.current?.click()}>{t("textJob.import")}</button>
          <button type="button" className="button-secondary" data-testid="text-job-clear"
            disabled={busy} onClick={discard}>{t("textJob.clear")}</button>
        </div>
        <label className="task-job-revise">
          <input type="checkbox" data-testid="text-job-revise" checked={revise} disabled={locked || controls.reading}
            onChange={event => setRevisionRequest(event.target.checked ? controls.pending : "")} />
          <span id="text-job-review-mode">{t("bodyRevision.reviewModel")}</span>
        </label>
      </> : <button type="button" className="button-secondary" data-testid="text-job-export"
        disabled={locked || !instruction.trim()} onClick={() => controls.request(instruction)}>{t("textJob.download")}</button>}
      {full && <p role="status">{t("taskDraft.tooMany")}</p>}
      {controls.error && <p className="error" role="alert">{t(controls.error)}</p>}
    </div>
  </details>;
}
