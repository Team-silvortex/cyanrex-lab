import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { FileMessages } from "../../i18n/locales/localFiles";
import { localLeseMessages } from "../../i18n/locales/localLese";
import type { Locale } from "../../i18n/localeRegistry";
import { runLocalAction } from "../lese/localActions";
import DocumentReviewPanel from "../personal/DocumentReviewPanel";
import type { DocumentReviewFinding } from "../personal/documentReview";
import { loadFileModule } from "./fileModule";
import { Popup } from "./FileParts";

type Props = {
  locale: Locale; m: FileMessages; label: ReactNode; onCancel: () => void;
  text: string; partial: boolean; reviewText: boolean;
};

export default function TextPreview({ locale, m, label, onCancel, text, partial, reviewText }: Props) {
  const copy = localLeseMessages[locale];
  const [open, setOpen] = useState(reviewText);
  const [target, select] = useState<{ finding: DocumentReviewFinding; trigger: HTMLButtonElement }>();
  const finding = target?.finding;
  const panel = useRef<HTMLDivElement>(null);
  const source = useRef<HTMLPreElement>(null);
  const mark = useRef<HTMLElement>(null);
  const readingPosition = useRef<number | null>(null);
  const id = useId();
  function clearMark() { select(undefined); }
  useLayoutEffect(() => {
    if (open && readingPosition.current !== null) {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "start" });
    } else if (readingPosition.current !== null) {
      const scroller = source.current?.closest(".popup-content");
      if (scroller) scroller.scrollTop = readingPosition.current;
      readingPosition.current = null;
    }
  }, [open]);
  useLayoutEffect(() => {
    if (target) {
      mark.current?.focus({ preventScroll: true });
      mark.current?.scrollIntoView({ block: "center" });
    }
  }, [target]);
  return <Popup reading heading={m.previewLocal} cancelText={m.close} onCancel={onCancel}
    controls={target ? <button type="button" data-testid="files-lese-back" onClick={() => {
      target.trigger.focus({ preventScroll: true });
      target.trigger.scrollIntoView({ block: "center" });
      clearMark();
    }}>{copy.back}</button> : <button type="button" data-testid="files-lese-review"
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => {
        if (!open) readingPosition.current = source.current?.closest(".popup-content")?.scrollTop ?? null;
        setOpen(!open);
      }}>{open ? copy.hideReview : copy.review}</button>}>
    {label}
    {open && <div tabIndex={-1} ref={panel} id={id} role="group" aria-label={copy.review}>
      <DocumentReviewPanel key={locale} locale={locale} text={text} partial={partial} clearMark={clearMark}
        matches={() => !!source.current?.closest("dialog[open]") && source.current.textContent === text}
        run={(task, signal, controls) => runLocalAction(task, signal, loadFileModule, controls)}
        locate={(item, trigger) => { select({ finding: item, trigger }); return true; }} />
    </div>}
    <pre ref={source} dir="auto" data-testid="files-excerpt">{finding ? <>
      {text.slice(0, finding.start)}<mark tabIndex={-1} ref={mark}>{text.slice(finding.start, finding.end)}</mark>
      {text.slice(finding.end)}
    </> : text}</pre>
    {partial && <p>{m.excerpt}</p>}
  </Popup>;
}
