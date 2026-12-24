import { useEffect, useRef, useState } from "react";
import type { useConfirmedAction } from "../../components/useConfirmedAction";
import { useI18n } from "../../i18n/context";
import { downloadLocalJson } from "../../utils/downloadLocalJson";
import { prepareLessonExport } from "./lessonExport";

type Props = {
  title: string;
  source: string;
  disabled: boolean;
  safety: Pick<ReturnType<typeof useConfirmedAction>, "isBusy" | "request">;
};

export default function EbpfLessonExport({ title, source, disabled, safety }: Props) {
  const { t } = useI18n();
  const notes = useRef<HTMLTextAreaElement>(null);
  const [notice, setNotice] = useState<"invalid" | "started" | null>(null);
  useEffect(() => { setNotice(null); }, [title, source]);
  const review = () => {
    if (!notes.current || disabled || safety.isBusy()) return;
    setNotice(null);
    try {
      const { filename, json, draft } = prepareLessonExport(title, source, notes.current.value);
      safety.request({
        action: t("taskDraft.lessonDownload"), description: t("taskDraft.lessonReview"),
        details: [{ label: t("taskDraft.taskTitle"), value: draft.title }],
        textPreviews: draft.payload.map(item => ({ label: item.filename, text: item.text })),
        dangerous: false,
      }, signal => {
        if (signal.aborted) return;
        downloadLocalJson(filename, json);
        setNotice("started");
      });
    } catch { setNotice("invalid"); }
  };
  return <details className="panel workspace-disclosure ebpf-lesson" data-testid="ebpf-lesson">
    <summary>{t("taskDraft.payloadEbpf")} <span className="count-badge">JSON</span></summary>
    <p className="meta">{t("taskDraft.lessonHint")}</p>
    <label className="field-label">
      <span>{t("taskDraft.lessonNotes")}</span>
      <textarea ref={notes} rows={4} data-testid="ebpf-lesson-notes" dir="auto" disabled={disabled}
        onChange={() => { if (notice) setNotice(null); }} />
    </label>
    <button type="button" className="button-secondary" data-testid="ebpf-export-lesson"
      disabled={disabled} onClick={review}>{t("taskDraft.lessonPrepare")}</button>
    {notice === "invalid" && <p className="error" role="alert">{t("taskDraft.lessonInvalid")}</p>}
    {notice === "started" && <p className="meta" role="status">{t("taskDraft.lessonStarted")}</p>}
  </details>;
}
