import { useRef, useState } from "react";
import { useI18n } from "../../i18n/context";
import type { TextJobControls } from "./useTextJob";

type Props = {
  controls: TextJobControls;
  filename?: string;
  full: boolean;
  busy: boolean;
};

export default function TaskTextJob({ controls, filename, full, busy }: Props) {
  const { t } = useI18n();
  const [instruction, setInstruction] = useState("");
  const input = useRef<HTMLInputElement>(null);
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
        <textarea data-testid="text-job-instruction" rows={3} dir="auto" maxLength={4096} aria-describedby="text-job-guidance"
          placeholder={t("textJob.example")} value={instruction} onChange={event => setInstruction(event.target.value)}
          disabled={locked} />
      </label>}
      {controls.pending ? <>
        <p className="meta">{t("textJob.next")}</p>
        <p className="meta">{t("textJob.preview")}</p>
        <code dir="ltr">node sdk-js/host/run.mjs --profile "PRIVATE_DIR/cyanrex-model-profile.json" --request "PRIVATE_DIR/cyanrex-request-{controls.pending}.json"</code>
        <p className="meta">{t("textJob.privacy")}</p>
        <input type="file" accept=".json,application/json" hidden ref={input} disabled={locked || controls.reading}
          data-testid="text-job-picker" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void controls.accept(file);
          }} />
        <div className="task-job-controls">
          <button type="button" className="button-primary" data-testid="text-job-import"
            disabled={locked || controls.reading} onClick={() => input.current?.click()}>{t("textJob.import")}</button>
          <button type="button" className="button-secondary" data-testid="text-job-clear"
            disabled={busy} onClick={controls.clear}>{t("textJob.clear")}</button>
        </div>
      </> : <button type="button" className="button-secondary" data-testid="text-job-export"
        disabled={locked || !instruction.trim()} onClick={() => controls.request(instruction)}>{t("textJob.download")}</button>}
      {full && <p role="status">{t("taskDraft.tooMany")}</p>}
      {controls.error && <p className="error" role="alert">{t(controls.error)}</p>}
    </div>
  </details>;
}
