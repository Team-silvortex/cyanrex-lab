import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { useI18n } from "../i18n/context";

type TextPreview = { label: string; text: string; focus?: { from: number; to: number } };

type Confirmation = {
  action: string;
  description: string;
  targets?: string[];
  details?: { label: string; value: string; sha256?: string }[];
  phrase?: string;
  fileSha256?: string;
  preview?: TextPreview;
  textPreviews?: readonly TextPreview[];
  comparison?: { label: string; previews: readonly TextPreview[]; note?: string };
  lifetime?: AbortSignal;
  dangerous?: boolean;
  trustedOnly?: boolean;
};
type Execute = (signal: AbortSignal) => void | Promise<void>;
type PendingAction = Confirmation & {
  execute: Execute | null;
  controller: AbortController;
  trigger: HTMLElement | null;
};

// Capture the reviewed action/targets once. A ref closes the gap before React disables controls.
export function useConfirmedAction() {
  const [pending, setPending] = useState<PendingAction | null>(null);
  const current = useRef<PendingAction | null>(null);
  const mounted = useRef(true);
  const router = useRouter();
  const close = useCallback(() => {
    current.current?.controller.abort();
    current.current = null;
    if (mounted.current) setPending(null);
  }, []);
  useEffect(() => { close(); }, [router.asPath, close]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; current.current?.controller.abort(); current.current = null; };
  }, []);
  const open = (options: Confirmation, execute: Execute | null) => {
    if (!mounted.current || current.current || options.lifetime?.aborted) return;
    const action = { ...options, execute, controller: new AbortController(),
      trigger: document.activeElement instanceof HTMLElement ? document.activeElement : null };
    current.current = action;
    options.lifetime?.addEventListener("abort", close, { signal: action.controller.signal, once: true });
    setPending(action);
  };
  const isBusy = useCallback(() => current.current !== null, []);
  return {
    request: (options: Confirmation, execute: Execute) => open(options, execute),
    inspect: (options: Confirmation) => open(options, null),
    busy: pending !== null,
    isBusy,
    dialog: pending ? <ConfirmationDialog action={pending} onClose={close} /> : null,
  };
}

function renderTextPreview({ label, text, focus }: TextPreview, index: number) {
  return <div className="safety-text-preview" key={index}>
    <strong>{label}</strong>
    <pre tabIndex={0} aria-label={label} dir="auto">{focus ? <>{text.slice(0, focus.from)}<mark>{
      text.slice(focus.from, focus.to)
    }</mark>{text.slice(focus.to)}</> : text}</pre>
  </div>;
}

// Align only the newly revealed text. Keep the reader's place in any other pane.
function positionPreviews(container: HTMLElement) {
  for (const mark of container.querySelectorAll<HTMLElement>(".safety-text-preview pre > mark")) {
    const pane = mark.parentElement;
    if (!pane?.clientHeight || pane.scrollHeight <= pane.clientHeight) continue;
    pane.scrollTop += mark.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3;
  }
}

// A mark can be visible inside its own pane but clipped by the fixed action row.
// On explicit expansion show both short previews, or just reveal the change
// in a longer comparison. Keep the summary in view without moving focus.
function openComparison(details: HTMLDetailsElement) {
  positionPreviews(details);
  const area = details.closest<HTMLElement>(".safety-file-info");
  const mark = details.querySelector(".safety-text-preview pre > mark");
  if (!area || !mark || area.scrollHeight <= area.clientHeight) return;
  const viewport = area.getBoundingClientRect();
  const change = mark.getBoundingClientRect();
  if (change.bottom <= viewport.bottom) return;
  const pair = details.getBoundingClientRect();
  const proposed = area.querySelector(".safety-text-preview")?.getBoundingClientRect();
  const target = proposed && pair.bottom - proposed.top <= area.clientHeight ? pair.bottom : change.bottom + 12;
  area.scrollTop += Math.max(0, Math.min(target - viewport.bottom, pair.top - viewport.top));
}

function ConfirmationDialog({ action, onClose }: { action: PendingAction; onClose: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const executing = useRef(false);
  const mounted = useRef(true);
  const [phase, setPhase] = useState<"confirm" | "running" | "failed">("confirm");
  const [phrase, setPhrase] = useState("");
  const [expected, setExpected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const checksumMatches = expected !== null && /^[0-9a-fA-F]{64}$/.test(expected.trim())
    && expected.trim().toLowerCase() === action.fileSha256;
  // Once requested, a comparison is mandatory for this confirmation. Cancel to start over.
  const ready = (!action.phrase || phrase === action.phrase) && (expected === null || checksumMatches);
  useEffect(() => { if (phase === "failed") cancel.current?.focus(); }, [phase]);
  useEffect(() => {
    const trigger = action.trigger;
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    if (element) positionPreviews(element);
    mounted.current = true;
    return () => {
      mounted.current = false;
      element?.close();
      // Strict Mode replays visual effect cleanup; only explicit dismissal/navigation
      // may discard the pending action. The owning hook handles real unmounts.
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [action, onClose]);

  const execute = async () => {
    if (!action.execute || executing.current || action.controller.signal.aborted || phase !== "confirm" || !ready) return;
    executing.current = true;
    setPhase("running");
    try {
      await action.execute(action.controller.signal);
      if (mounted.current) onClose();
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
        setPhase("failed");
      }
    }
    // No implicit retry: after failure the user must inspect state and open a fresh confirmation.
  };

  const useActionTitle = !action.execute || !!action.comparison;
  const information = <>
    {!useActionTitle && <p className="brand-kicker">{action.action}</p>}
    <h2 id="safety-dialog-title">{useActionTitle ? action.action : t("safety.title")}</h2>
    <p id="safety-dialog-description">
      {action.comparison?.note && <strong className="safety-comparison-note">{action.comparison.note}</strong>}
      {action.description}
    </p>
    {action.targets && <div className="safety-targets">
      <strong>{t("safety.targets", { count: action.targets.length })}</strong>
      <ul>{action.targets.map((target, index) => <li key={index}><code>{target}</code></li>)}</ul>
    </div>}
    {action.details && <dl className="safety-details">{action.details.map((detail, index) => <div key={index}>
      <dt>{detail.label}</dt><dd>{detail.value}
        {detail.sha256 && <span className="safety-fingerprint">SHA-256 <code dir="ltr">{detail.sha256}</code></span>}
      </dd>
    </div>)}</dl>}
    {action.preview && <details><summary>{action.preview.label}</summary><pre>{action.preview.text}</pre></details>}
    {action.textPreviews?.map(renderTextPreview)}
    {action.comparison && <details className="safety-comparison" onToggle={event => {
      if (event.currentTarget.open) openComparison(event.currentTarget);
    }}>
      <summary>{action.comparison.label}</summary>
      {action.comparison.previews.map(renderTextPreview)}
    </details>}
  </>;
  // Scroll long comparisons independently of the initially focused cancel button.
  const fileReview = action.fileSha256 || action.comparison;
  return <dialog ref={dialog} className={fileReview ? "safety-dialog safety-file-review" : "safety-dialog"}
    aria-labelledby="safety-dialog-title" aria-describedby="safety-dialog-description" onCancel={event => {
      event.preventDefault();
      if (!executing.current || phase === "failed") onClose();
    }}>
    {fileReview
      ? <div className="safety-file-info" tabIndex={0} role="region" aria-label={action.action}>{information}</div>
      : information}
    {action.execute && action.fileSha256 && phase === "confirm" && (expected === null
      ? <button type="button" className="button-secondary safety-check-sha256" data-testid="safety-check-sha256"
        onClick={() => setExpected("")}>{t("safety.checkSha256")}</button>
      : <div className="field-label safety-phrase safety-sha256">
        <label htmlFor="safety-expected-sha256">{t("safety.checkSha256")}</label>
        <textarea id="safety-expected-sha256" data-testid="safety-expected-sha256" dir="ltr" rows={3}
          aria-describedby="safety-sha256-result" aria-invalid={!!expected && !checksumMatches}
          autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} value={expected}
          onChange={event => setExpected(event.currentTarget.value)} />
        <span id="safety-sha256-result" role="status" data-match={checksumMatches}>
          {t(!expected ? "safety.sha256Hint" : checksumMatches ? "safety.sha256Match" : "safety.sha256Mismatch")}
        </span>
      </div>)}
    {action.execute && action.phrase && phase === "confirm" && <label className="field-label safety-phrase">
      <span>{t("safety.typePhrase", { phrase: action.phrase })}</span>
      <input aria-label={t("safety.phrase")} autoComplete="off" spellCheck={false} value={phrase}
        onChange={event => setPhrase(event.target.value)} />
    </label>}
    {phase === "running" && <p role="status">{t("safety.running")}</p>}
    {phase === "failed" && <div className="error" role="alert"><p>{t("safety.failed")}</p><p>{error}</p></div>}
    <div className="safety-actions">
      <button ref={cancel} type="button" className="button-secondary" disabled={phase === "running"} onClick={onClose}>
        {!action.execute || phase === "failed" ? t("safety.close") : t("safety.cancel")}
      </button>
      {action.execute && phase !== "failed" && <button type="button" className={action.dangerous === false ? "button-primary" : "button-danger"}
        disabled={phase === "running" || !ready} onClick={event => {
          if (!action.trustedOnly || event.nativeEvent.isTrusted) void execute();
        }}>
        {t("safety.confirm", { action: action.action })}
      </button>}
    </div>
  </dialog>;
}
