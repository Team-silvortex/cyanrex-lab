import { useLayoutEffect, useState, type RefObject } from "react";
import { useRouter } from "next/router";
import { useI18n } from "../../i18n/context";
import { localLeseMessages } from "../../i18n/locales/localLese";
import type { ReviewBodyHandle } from "../editor/EditorWorkspace";
import type { ReviewedControls } from "../lese/reviewedAction";
import DocumentReviewPanel, { type ReviewTask } from "../personal/DocumentReviewPanel";
import type { TextPayloadItem } from "./taskDraft";

type Props = {
  panel: RefObject<HTMLDetailsElement | null>;
  editor: RefObject<ReviewBodyHandle | null>;
  source: TextPayloadItem;
  busy: boolean;
};

async function review<T extends ReviewTask>(task: T, signal: AbortSignal, controls: ReviewedControls) {
  const [{ runLocalAction }, { loadDraftAgentModule }] = await Promise.all([
    import("../lese/localActions"), import("./draftAgentRuntime"),
  ]);
  return runLocalAction(task, signal, loadDraftAgentModule, controls);
}

export default function TextReviewPanel({ panel, editor, source, busy }: Props) {
  const { t, locale } = useI18n();
  const { events } = useRouter();
  const m = localLeseMessages[locale];
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    function leave() {
      if (panel.current) panel.current.open = false;
      setOpen(false);
    }
    events.on("routeChangeStart", leave);
    window.addEventListener("pagehide", leave);
    return () => {
      events.off("routeChangeStart", leave);
      window.removeEventListener("pagehide", leave);
    };
  }, [events, panel]);
  return <details ref={panel} id="lese-review-panel" className="panel task-text-job" data-testid="lese-review-panel"
    onToggle={event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open); }}>
    <summary onClick={() => { if (panel.current?.open) setOpen(false); }}>{m.review}</summary>
    {open && <div className="task-job-body">
      <p>{t("taskDraft.selectedPayload")} · <bdi>{source.filename}</bdi></p>
      {!busy && <DocumentReviewPanel key={locale + ":" + source.revision} locale={locale} text={source.text} editorHandback run={review}
        matches={() => !!panel.current?.open && !!editor.current?.matches(source)}
        locate={({ start, end }) => !!editor.current?.locate(source, start, end)} />}
    </div>}
  </details>;
}
