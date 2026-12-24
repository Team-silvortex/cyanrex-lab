import { useRouter } from "next/router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../i18n/context";
import type { PayloadSource } from "./taskPluginAccess";
import type { PayloadDownload } from "./taskPayloadAdapters";
import type { PluginControls } from "./useTaskPlugins";
import TaskPayloadCatalog from "./TaskPayloadCatalog";

type Props = {
  children: ReactNode;
  busy: boolean;
  plugins: PluginControls;
  importPayload: (source: PayloadSource, file: File | "example", reading: AbortSignal) => Promise<void>;
  downloadFor: PayloadDownload;
};

export default function TaskDraftActions({ children, busy, plugins, importPayload, downloadFor }: Props) {
  const { t } = useI18n();
  const { events } = useRouter();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const cancel = () => { pending.current?.abort(); setOpen(false); };
    events.on("routeChangeStart", cancel);
    window.addEventListener("pagehide", cancel);
    return () => {
      events.off("routeChangeStart", cancel);
      window.removeEventListener("pagehide", cancel);
      pending.current?.abort();
      pending.current = null;
    };
  }, [events]);
  useEffect(() => { if (busy) pending.current?.abort(); }, [busy]);

  async function read(run: (reading: AbortSignal) => Promise<void>) {
    if (busy || !open || pending.current) return;
    const work = new AbortController();
    pending.current = work;
    setReading(true);
    try { await run(work.signal); }
    finally {
      if (pending.current === work) {
        pending.current = null;
        setReading(false);
      }
    }
  }

  return <>
    <div className="task-draft-actions" role="group" aria-label={t("taskDraft.title")}>
      <button data-testid="task-payload-import-toggle" type="button" className="button-secondary task-format-toggle"
        disabled={busy} aria-expanded={open} aria-controls="task-format-choices"
        onClick={() => { pending.current?.abort(); setOpen(!open); }}>
        {t("taskDraft.payloadImport")}
      </button>
      {children}
    </div>
    <div id="task-format-choices" hidden={!open} role="group" aria-label={t("taskDraft.payloadImport")}>
      {open && <TaskPayloadCatalog reading={reading} disabled={busy || reading} plugins={plugins} downloadFor={downloadFor}
        reviewManifest={(file, current) => read(signal => plugins.reviewManifest(file, signal, current))}
        choose={(source, file) => read(signal => importPayload(source, file, signal))} />}
    </div>
  </>;
}
