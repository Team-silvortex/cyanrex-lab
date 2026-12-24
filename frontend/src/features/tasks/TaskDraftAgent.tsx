import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { useRouter } from "next/router";
import { useI18n } from "../../i18n/context";
import type { AgentOutcome } from "@leselang/bridge";
import type { DraftAgent, DraftAgentControls } from "./draftAgent";
import pin from "../../../vendor/lese/pin.json";
import { draftAgentTask } from "./draftAgentTask";
import { MAX_TASK_PAYLOAD_ITEMS, MAX_TASK_TITLE_BYTES } from "./taskDraft";

type State = "locked" | "loading" | "ready" | "running" | "verified" | "failed";
interface Grant { lifetime: AbortController; agent?: DraftAgent; running?: boolean }

export default function TaskDraftAgent({ controls, busy, full }: { controls: DraftAgentControls; busy: boolean; full: boolean }) {
  const { t } = useI18n();
  const { events } = useRouter();
  const grant = useRef<Grant | null>(null);
  const leaving = useRef(false);
  const [state, setState] = useState<State>("locked");
  const [title, setTitle] = useState("");
  const [report, setReport] = useState<AgentOutcome | null>(null);
  const [error, setError] = useState("");

  function retire() {
    const old = grant.current;
    grant.current = null;
    old?.lifetime.abort();
  }
  function lock() {
    retire();
    setState("locked"); setReport(null); setError("");
  }
  useLayoutEffect(() => {
    leaving.current = false;
    const depart = () => { leaving.current = true; lock(); };
    const arrive = () => { leaving.current = false; };
    events.on("routeChangeStart", depart);
    events.on("routeChangeComplete", arrive);
    events.on("routeChangeError", arrive);
    window.addEventListener("pagehide", depart);
    window.addEventListener("pageshow", arrive);
    return () => {
      leaving.current = true;
      retire();
      events.off("routeChangeStart", depart);
      events.off("routeChangeComplete", arrive);
      events.off("routeChangeError", arrive);
      window.removeEventListener("pagehide", depart);
      window.removeEventListener("pageshow", arrive);
    };
  }, [events]);

  async function authorize(event: MouseEvent) {
    if (!event.nativeEvent.isTrusted || grant.current || leaving.current || busy) return;
    const owner: Grant = { lifetime: new AbortController() };
    grant.current = owner;
    setState("loading"); setReport(null); setError("");
    try {
      const { openDraftAgent } = await import("./draftAgent");
      owner.agent = await openDraftAgent(controls, owner.lifetime.signal);
      if (grant.current === owner) setState("ready");
    } catch (cause) {
      if (grant.current !== owner) return;
      retire();
      setState("failed");
      setError(cause instanceof Error && cause.message === "wasm_jspi_unavailable" ? "unsupported" : "loadFailed");
    }
  }
  async function run(event: MouseEvent) {
    const owner = grant.current;
    if (!event.nativeEvent.isTrusted || !owner?.agent || owner.running || busy || full || leaving.current || !title) return;
    owner.running = true;
    setState("running"); setReport(null); setError("");
    try {
      const outcome = await owner.agent.submit(title);
      if (grant.current !== owner) return;
      setReport(outcome);
      setState(outcome.status === "verified" ? "verified" : "failed");
    } catch {
      if (grant.current === owner) setState("failed");
    } finally { owner.running = false; }
  }

  return <section className="panel task-draft-agent" aria-labelledby="draft-agent-label">
    <h3 id="draft-agent-label">{t("draftAgent.name")}</h3>
    <p className="meta">{t("draftAgent.scope")}</p>
    <details className="draft-agent-guide" data-testid="lese-guide">
      <summary>{t("draftAgent.guide")} <span className="count-badge" dir="ltr">Lese {pin.projectVersion}</span></summary>
      <ul>
        <li>{t("draftAgent.visible")}</li>
        <li><code dir="ltr">{draftAgentTask.id}</code> {t("draftAgent.input", { bytes: MAX_TASK_TITLE_BYTES, max: MAX_TASK_PAYLOAD_ITEMS })}</li>
        <li>{t("draftAgent.check")}</li>
      </ul>
    </details>
    <div className="task-draft-actions">
      {grant.current
        ? <button type="button" className="button-secondary" data-testid="lese-revoke" onClick={lock}>{t("draftAgent.revoke")}</button>
        : <button type="button" className="button-secondary" data-testid="lese-grant" disabled={busy} onClick={authorize}>{t("draftAgent.grant")}</button>}
    </div>
    <label className="field-label"><span>{t("draftAgent.requestedTitle")}</span>
      <input data-testid="lese-title" value={title} onChange={event => setTitle(event.target.value)} disabled={state === "running"} />
    </label>
    <button type="button" data-testid="lese-run" className="button-primary" onClick={run}
      aria-describedby={full ? "lese-capacity" : undefined}
      disabled={!grant.current?.agent || state === "running" || busy || full || !title}>{t("draftAgent.run")}</button>
    {full && <p className="meta" id="lese-capacity">{t("taskDraft.tooMany")}</p>}
    <p role="status" data-testid="lese-status" data-state={state}>{t("draftAgent." + (error || state))}</p>
    {report && <details><summary>{t("draftAgent.report")}</summary><pre data-testid="lese-report">{JSON.stringify(report, null, 2)}</pre></details>}
  </section>;
}
