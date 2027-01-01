import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/router";
import WorkspaceIcon from "../../components/WorkspaceIcon";
import { useI18n } from "../../i18n/context";
import { localLeseMessages } from "../../i18n/locales/localLese";
import type { AgentOutcome } from "@leselang/bridge";
import type { DraftAgent, DraftAgentControls } from "./draftAgent";
import pin from "../../../vendor/lese/pin.json";
import { draftAgentTask } from "./draftAgentTask";
import { MAX_TASK_PAYLOAD_ITEMS, MAX_TASK_TITLE_BYTES } from "./taskDraft";

const steps = ["title", "append", "verify"] as const;
type Step = typeof steps[number];
type State = "locked" | "loading" | "ready" | "running" | "verified" | "failed";
interface Grant { lifetime: AbortController; agent?: DraftAgent; running?: boolean }

type Props = {
  controls: DraftAgentControls; busy: boolean; full: boolean; initialDraft: boolean;
  onEdit: () => void; onTextReview?: () => void; onBodyReview?: () => void; onAssembly?: () => void;
};

export default function TaskDraftAgent({ controls, busy, full, initialDraft, onEdit, onTextReview, onBodyReview, onAssembly }: Props) {
  const { t, locale } = useI18n();
  const copy = localLeseMessages[locale];
  const { events } = useRouter();
  const grant = useRef<Grant | null>(null);
  const leaving = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(() => initialDraft && window.location.hash === "#lese");
  const [interrupted, setInterrupted] = useState(false);
  const [step, setStep] = useState<Step>("title");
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
    if (grant.current?.running) setInterrupted(true);
    retire();
    setState("locked"); setReport(null); setError("");
  }
  function toggle() {
    if (open) lock();
    setOpen(!open);
  }
  useLayoutEffect(() => {
    // The authenticated workspace mounts after fragment navigation. Restore
    // its target without opening the keyboard or stealing focus on import.
    if (initialDraft && window.location.hash === "#lese" && document.activeElement === document.body) {
      trigger.current?.focus({ preventScroll: true });
    }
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
  }, [events, initialDraft]);

  async function authorize(event: MouseEvent) {
    if (!open || !event.nativeEvent.isTrusted || grant.current || leaving.current || busy) return;
    const owner: Grant = { lifetime: new AbortController() };
    grant.current = owner;
    setInterrupted(false);
    setState("loading"); setReport(null); setError("");
    try {
      const { openDraftAgent } = await import("./draftAgent");
      owner.agent = await openDraftAgent(controls, owner.lifetime.signal, next => {
        if (grant.current === owner && owner.running) setStep(next);
      });
      if (grant.current === owner) setState("ready");
    } catch (cause) {
      if (grant.current !== owner) return;
      retire();
      setState("failed");
      setError(cause instanceof Error && cause.message === "wasm_jspi_unavailable" ? "unsupported" : "loadFailed");
    }
  }
  const verified = state === "verified";
  const running = state === "running";
  // A committed edit survives an unsuccessful run. Do not offer to repeat
  // the append until the user has explicitly reviewed the current draft.
  const partial = state === "failed" && !!grant.current?.agent && step !== "title";
  const review = verified || partial;
  async function run(event: MouseEvent) {
    const owner = grant.current;
    if (!open || !event.nativeEvent.isTrusted || review || !owner?.agent || owner.running || busy || full || leaving.current || !title) return;
    owner.running = true;
    setStep("title");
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

  function propose(value: string) {
    setTitle(value);
    if (grant.current?.agent && (state === "verified" || state === "failed")) {
      setReport(null);
      setState("ready");
    }
  }

  function handOff(event: MouseEvent) {
    if (!open || leaving.current) return;
    if (!event.nativeEvent.isTrusted || (!review && !running)) {
      if (!review) lock();
      return;
    }
    // Fence the run first. On interruption keep its progress visible. Until
    // the append commits, the selected body may belong to an earlier item.
    flushSync(review ? toggle : lock);
    if (busy) return;
    if (verified || step === "verify") onEdit();
    else controls.titleField.current?.focus();
  }
  const done = verified ? steps.length : running || partial || interrupted ? steps.indexOf(step) : 0;
  return <>
    <button id="lese" ref={trigger} type="button" className="button-secondary draft-agent-toggle" data-testid="lese-toggle"
      aria-controls="lese-panel" aria-expanded={open} onClick={toggle}>
      <WorkspaceIcon name="lese" />{t("draftAgent.name")}
      <WorkspaceIcon name="next" size={16} />
    </button>
    {!open && interrupted && <p role="status" className="draft-agent-interrupted">{t("draftAgent.interrupted")}</p>}
    <section id="lese-panel" className="panel task-draft-agent" hidden={!open} aria-labelledby="lese">
      <ol className="draft-agent-plan" data-testid="lese-plan">
        {steps.map((name, i) => {
          const active = running && name === step;
          const unverified = partial && name === step;
          return <li key={name} data-step={name} aria-current={active ? "step" : undefined}
            data-step-state={i < done ? "done" : active ? "current" : unverified ? "unverified" : "pending"}>
            <span aria-hidden="true">{i < done ? <WorkspaceIcon name="check" size={15} /> : unverified ? "!" : i + 1}</span>
            {t("draftAgent." + name)}
          </li>;
        })}
      </ol>
      <p className="meta" id="lese-scope">{t("draftAgent.scope")}</p>
      <div className="draft-agent-controls">
        <label className="field-label"><span>{t("draftAgent.requestedTitle")}</span>
          <input data-testid="lese-title" value={title} onChange={event => propose(event.target.value)} disabled={running || partial} />
        </label>
        <div className="draft-agent-actions">
          {review ? <>
            <button type="button" className="button-secondary" disabled={busy || full} data-testid="lese-next"
              onClick={event => { if (event.nativeEvent.isTrusted) propose(title); }}>
              {t(partial ? "draftAgent.reviewed" : "draftAgent.next")}
            </button>
            <button type="button" className="button-primary" data-testid="lese-revoke" onClick={handOff}>
              {t("draftAgent.edit")}
            </button>
          </> : <>
            {grant.current
              ? <button type="button" className={running ? "button-danger" : "button-secondary"} data-testid="lese-revoke"
                onClick={handOff}>{t(running ? "draftAgent.takeOver" : "draftAgent.revoke")}</button>
              : <button type="button" className="button-secondary" data-testid="lese-grant" aria-describedby="lese-scope"
                disabled={busy} onClick={authorize}>{t("draftAgent.grant")}</button>}
            <button type="button" data-testid="lese-run" className="button-primary" onClick={run}
              aria-describedby={full ? "lese-capacity" : undefined}
              disabled={!grant.current?.agent || running || busy || full || !title}>{t("draftAgent.run")}</button>
          </>}
        </div>
      </div>
      {full && <p className="meta" id="lese-capacity">{t("taskDraft.tooMany")}</p>}
      <p role="status" data-testid="lese-status" data-state={state}>
        {interrupted ? <span className="draft-agent-interrupted" data-testid="lese-interrupted">{t("draftAgent.interrupted")}</span>
          : running ? t("draftAgent.running") + " " + t("draftAgent." + step)
          : partial ? t("draftAgent." + step) + " · " + t("draftAgent.failed") : t("draftAgent." + (error || state))}
      </p>
      <details className="draft-agent-guide" data-testid="lese-guide">
        <summary>{t("draftAgent.guide")} <span className="count-badge" dir="ltr">Lese {pin.projectVersion}</span></summary>
        <ul>
          <li>{t("draftAgent.visible")}</li>
          <li><code dir="ltr">{draftAgentTask.id}</code> {t("draftAgent.input", { bytes: MAX_TASK_TITLE_BYTES, max: MAX_TASK_PAYLOAD_ITEMS })}</li>
          <li>{t("draftAgent.check")}</li>
        </ul>
      </details>
      {report && <details><summary>{t("draftAgent.report")}</summary><pre data-testid="lese-report">{JSON.stringify(report, null, 2)}</pre></details>}
      {!running && !partial && (onTextReview || onBodyReview || onAssembly) && <div className="task-job-controls">
        {([["review", null, onTextReview], ["body", "bodyRevision", onBodyReview], ["assembly", "assembly", onAssembly]] as const)
          .map(([key, group, visit]) => visit && <button key={key} type="button" className="button-secondary draft-agent-review"
            data-testid={"lese-go-to-" + key} disabled={busy} aria-controls={"lese-" + key + "-panel"}
            onClick={event => {
              if (!event.nativeEvent.isTrusted || leaving.current || !open) return;
              flushSync(toggle);
              visit();
            }}>
            {group ? t(group + (grant.current ? ".handoff" : ".name"))
              : grant.current ? copy.reviewHandoff : copy.review} <WorkspaceIcon name="next" size={16} />
          </button>)}
      </div>}
    </section>
  </>;
}
