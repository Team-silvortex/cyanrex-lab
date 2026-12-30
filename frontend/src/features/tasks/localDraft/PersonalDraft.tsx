import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Brand from "../../../components/Brand";
import WorkspaceIcon from "../../../components/WorkspaceIcon";
import { useFileChoice } from "../../../components/useFileChoice";
import { localDraftMessages, type LocalMessages } from "../../../i18n/locales/localDraft";
import type { Locale } from "../../../i18n/localeRegistry";
import { MAX_TASK_PAYLOAD_ITEMS } from "../taskDraft";
import { useTextEdit } from "../../editor/useTextEdit";
import { useDialogFeedback, useUnlockFeedback } from "../../personal/formFeedback";
import { preferred } from "../../personal/language";
import type { Availability } from "../../personal/offline";
import PersonalLanguage from "../../personal/PersonalLanguage";
import { useLocalDraft, type LocalEditor } from "./useLocalDraft";
import DraftComparison from "./DraftComparison";

type Props = { state: LocalEditor; m: LocalMessages; locale: Locale };
const version = (m: LocalMessages, number: number) => m.version.replace("{n}", String(number));
const savedTime = (time: number, locale: Locale) => new Date(time).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

function KeyInput({ m, repeat = false, disabled, input }: {
  m: LocalMessages; repeat?: boolean; disabled: boolean; input?: ReturnType<typeof useUnlockFeedback>["input"];
}) {
  return <label className="local-key">{repeat ? m.repeat : m.key}
    <input {...input} type="password" name={repeat ? "repeat" : "phrase"} required autoComplete="off" maxLength={1024}
      spellCheck={false} disabled={disabled} data-testid={repeat ? "personal-repeat" : "personal-key"} />
  </label>;
}

function Review({ state: s, m }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const { attempt, submitted, feedback, headingProps, actionId } = useDialogFeedback(s.error, s.busy);
  // Close before unmount so the browser can restore the opener. Some browsers
  // reset the selection on refocus. Keep only coordinates for the title or body.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const field = document.activeElement;
    const selection = field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type === "text")
      ? { field, start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection,
        top: field.scrollTop, left: field.scrollLeft } : null;
    dialog.showModal();
    cancel.current?.focus();
    return () => {
      dialog.close();
      if (selection && document.activeElement === selection.field) {
        selection.field.setSelectionRange(selection.start, selection.end, selection.direction ?? undefined);
        selection.field.scrollTo(selection.left, selection.top);
      }
    };
  }, []);
  const labels = {
    first: [m.first, m.setup, m.save], remove: [m.remove, m.removeNote, m.remove],
    lock: [m.lock, m.lockNote, s.blocked ? m.back : m.lock],
    replace: [m.replace, m.importNote, m.replace], export: [m.export, m.exportNote, m.export],
    handoff: [m.copyAction, m.copyNote, m.copyDownload],
    keep: [m.keep, m.chooseNote, m.keep], use: [m.use, m.chooseNote, m.use],
  };
  const [title, text, action] = labels[s.prompt!];
  const choice = s.edition;
  const copy = s.prompt === "handoff" ? s.handoffItem : undefined;
  const incoming = s.prompt === "replace" && s.incoming;
  const target = choice?.draft ?? s.draft;
  return <dialog ref={ref} className={incoming ? "draft-import" : undefined} aria-labelledby="review-label"
    aria-describedby="review-detail" aria-busy={s.busy || undefined} onCancel={event => {
      event.preventDefault();
      if (!s.busy) s.close();
    }}>
    <h2 {...headingProps} id="review-label">{title}</h2>
    <p id="review-detail">{text}</p>
    {/* Reading controls stay outside the form. Enter on a checkbox can submit a form implicitly. */}
    {incoming ? <DraftComparison before={s.draft} after={incoming} left={m.currentDraft} right={m.incomingDraft} m={m} />
      : <div className="local-target" id="review-target">
        <WorkspaceIcon name="file" size={17} />
        {choice && <span>{version(m, choice.revision)}</span>}
        <bdi>{copy ? copy.filename : target.title || m.title}</bdi>
        {copy && <bdi>{copy.language}</bdi>}
      </div>}
    {copy && <pre className="local-copy-text" data-testid="personal-copy-preview" tabIndex={0} dir="auto"
      role="region" aria-labelledby="review-target">{copy.text}</pre>}
    <form onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      event.currentTarget.reset();
      submitted();
      s.confirm(String(data.get("phrase") ?? ""), String(data.get("repeat") ?? ""));
    }}>
      {s.prompt === "first" && <><KeyInput m={m} disabled={s.busy} /><KeyInput repeat m={m} disabled={s.busy} /></>}
      {s.error && <p key={attempt} ref={feedback} tabIndex={-1} role="alert">{s.error}</p>}
      <div className="local-confirm">
        <button ref={cancel} type="button" data-testid="personal-cancel" disabled={s.busy} onClick={s.close}>{m.cancel}</button>
        <button type="submit" className={s.prompt === "first" || s.prompt === "export" || copy ? "solid" : "danger"}
          id={actionId} data-testid="personal-confirm" disabled={s.busy}>{s.busy ? m.wait : action}</button>
      </div>
    </form>
  </dialog>;
}

function Recovery({ state: s, m, locale }: Props) {
  const saved = s.view?.saved, pending = s.view?.pending;
  return <section className="local-recovery" data-testid="personal-recovery">
    <h1>{m.recover}</h1>
    <p>{m.pending}</p>
    {saved && pending && <DraftComparison before={saved.draft} after={pending.draft} m={m} showTitles={false}
      left={version(m, saved.revision)} right={version(m, pending.revision)} />}
    <div className="local-editions">
      {[saved, pending].map((edition, i) => edition && <article key={edition.revision}>
        <span id={"edition-" + i} className="local-stamp">{i ? m.candidate : m.saved} · {version(m, edition.revision)}</span>
        <time>{savedTime(edition.savedAt, locale)}</time>
        <h2 dir="auto">{edition.draft.title || m.title}</h2>
        <div className="local-contents" tabIndex={0} role="region" aria-labelledby={"edition-" + i}>
          {edition.draft.payload.length === 0 && <p>{m.noItem}</p>}
          {edition.draft.payload.map(item => <div key={item.id}><strong dir="auto">{item.filename}</strong>
            <pre dir="auto">{item.text}</pre></div>)}
        </div>
        <div className="local-copies">
          <button type="button" disabled={s.busy} data-testid={i ? "personal-export-pending" : "personal-export-saved"}
            aria-label={m.export + " · " + version(m, edition.revision)}
            onClick={() => s.ask(i ? "export-pending" : "export-saved")}><WorkspaceIcon name="download" size={16} />{m.export}</button>
          <button type="button" disabled={s.busy || !!s.blocked} data-testid={i ? "personal-use-pending" : "personal-keep-saved"}
            onClick={() => s.ask(i ? "use" : "keep")}>{i ? m.use : m.keep}</button>
        </div>
      </article>)}
    </div>
    <button data-testid="personal-lock" disabled={s.busy} onClick={() => s.ask("lock")}>{s.blocked ? m.back : m.lock}</button>
  </section>;
}

function Editor({ state: s, m, locale }: Props) {
  const title = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const warning = useRef<HTMLParagraphElement>(null);
  const receipt = useRef<HTMLDivElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const returnAfterSave = useRef(false);
  const [shortcutError, setShortcutError] = useState(false);
  // A new document can have the same text, IDs and revisions. Keep the implicit
  // first item on the original textarea so its first keystroke doesn't lose focus.
  const bodyOwner = s.generation + ":" + (s.current === s.draft.payload[0] ? "" : s.current?.id);
  useLayoutEffect(() => {
    // Let the native field populate first. Setting auto direction before a long
    // initial value makes Chrome re-evaluate direction at every inserted break.
    if (body.current) body.current.dir = "auto";
  }, [bodyOwner]);
  const display = (s.current?.text ?? "").replace(/\r\n?/g, "\n");
  const editTitle = useTextEdit(title, s.title, warning, s.generation, s.draft.title);
  const editBody = useTextEdit(body, s.body, warning, bodyOwner, display, s.current?.text ?? "");
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const fileActions = useRef<HTMLDivElement>(null);
  const returnToMore = useRef<"actions" | "import" | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const choice = useFileChoice(bodyOwner + ":" + more);
  const paused = s.busy || !!s.blocked || !!s.prompt;
  useLayoutEffect(() => {
    if (!returnAfterSave.current || s.busy || s.prompt) return;
    returnAfterSave.current = false;
    // Only follow the save button. A shortcut or a new selection owns its own focus.
    if (document.activeElement !== document.body && document.activeElement !== saveButton.current) return;
    const target = s.error ? warning.current : s.dirty ? saveButton.current : receipt.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [s.busy, s.prompt, s.dirty, s.error]);
  useLayoutEffect(() => {
    if (more) fileActions.current?.focus();
  }, [more]);
  useLayoutEffect(() => {
    // The file picker can leave the opener disabled while a draft is loading.
    // Return only after the dialog closes, without stealing a new selection.
    if (!returnToMore.current || s.busy || s.prompt) return;
    const source = returnToMore.current;
    returnToMore.current = null;
    if (document.activeElement === document.body || fileActions.current?.contains(document.activeElement)) {
      moreButton.current?.focus();
      if (source === "import") warning.current?.scrollIntoView({ block: "nearest" });
    }
  }, [more, s.busy, s.prompt]);
  function closeMore(source: "actions" | "import" = "actions") {
    returnToMore.current = source;
    setMore(false);
  }
  function escapeMore(event: ReactKeyboardEvent) {
    if (more && event.key === "Escape" && !event.nativeEvent.isComposing && !event.defaultPrevented) {
      event.preventDefault();
      closeMore();
    }
  }
  const saved = s.view?.saved;
  const showWarning = !!s.error && !s.prompt;
  const fieldWarning = showWarning && (s.sizeWarning || shortcutError);
  const issue = showWarning && <p ref={warning} tabIndex={-1} id="local-warning" role="alert">{s.error}</p>;
  const characters = display.length - (display.match(/[\uDC00-\uDFFF]/g)?.length ?? 0);
  useEffect(() => {
    const save = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      if (event.repeat || event.isComposing) return;
      const field = event.target;
      s.save(() => {
        if (field === document.activeElement && (field === title.current || field === body.current)) setShortcutError(true);
      });
    };
    window.addEventListener("keydown", save);
    return () => window.removeEventListener("keydown", save);
  }, [s.save]);
  useLayoutEffect(() => {
    if (!shortcutError) return;
    // Reveal the failure once. Translating it later must not move the reader back.
    if (showWarning) warning.current?.scrollIntoView({ block: "nearest" });
    else setShortcutError(false);
  }, [shortcutError, showWarning]);
  return <>
    {!fieldWarning && issue}
    <div className="local-tools">
      <div className="local-status" role="status" ref={receipt} tabIndex={-1} aria-labelledby="personal-save-state">
        <span id="personal-save-state" data-dirty={s.dirty} data-testid={s.dirty || !saved ? "personal-status" : "personal-saved"}
          data-revision={saved?.revision}>
          {s.dirty ? m.dirty : saved ? m.saved : m.fresh}
          {saved && " · " + version(m, saved.revision)}
        </span>
        {saved && <time>{savedTime(saved.savedAt, locale)}</time>}
      </div>
      <div className="local-actions">
        {(saved || s.blocked) && <button type="button" data-testid="personal-lock" disabled={s.busy} onClick={() => s.ask("lock")}>
          {s.blocked ? m.back : m.lock}</button>}
        <button type="button" ref={moreButton} id="more-actions" data-testid="personal-more" disabled={s.busy}
          aria-expanded={more} aria-controls="file-actions" onKeyDown={escapeMore} onClick={() => setMore(!more)}>
          {m.more}<WorkspaceIcon name="next" size={15} /></button>
        <button type="button" className="solid" ref={saveButton} data-testid="personal-save"
          disabled={s.busy || !s.dirty || !!s.blocked} onClick={event => {
            returnAfterSave.current = document.activeElement === event.currentTarget;
            s.save();
          }}>{s.busy ? m.wait : m.save}</button>
      </div>
    </div>
    <input key={paused ? "paused" : choice.key} ref={picker} data-testid="personal-import" type="file" accept="application/json,.json" hidden
      disabled={paused} onChange={event => {
        if (picker.current !== event.currentTarget || paused) return;
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        closeMore("import");
        s.load(file);
      }} />
    <div className="local-more" hidden={!more} id="file-actions" ref={fileActions} tabIndex={-1}
      role="group" aria-labelledby="more-actions" onKeyDown={escapeMore}>
      <button type="button" disabled={paused} onClick={() => choice.open(picker)}>
        <WorkspaceIcon name="file" size={16} />{m.import}</button>
      <button type="button" data-testid="personal-handoff" disabled={s.busy || !s.handoffItem}
        onClick={() => { closeMore(); s.ask("handoff"); }}>
        <WorkspaceIcon name="download" size={16} />{m.copyAction}</button>
      <button type="button" data-testid="personal-export" disabled={s.busy} onClick={() => { closeMore(); s.ask("export"); }}>
        <WorkspaceIcon name="download" size={16} />{m.export}</button>
      <button type="button" disabled={s.busy || s.draft.payload.length >= MAX_TASK_PAYLOAD_ITEMS}
        onClick={() => { closeMore(); s.add(); }}><WorkspaceIcon name="plus" size={16} />{m.add}</button>
      {saved && <button type="button" data-testid="personal-remove" className="danger"
        disabled={s.busy || s.dirty || !!s.blocked} onClick={() => { closeMore(); s.ask("remove"); }}>{m.remove}</button>}
      {!s.handoffItem && !s.blocked && <p className="local-copy-hint">{m.copyNeedsSave}</p>}
    </div>
    <section className="local-paper">
      <input key={s.generation} className="local-title" data-testid="personal-title" dir="auto" aria-label={m.titleLabel} placeholder={m.title}
        aria-describedby={fieldWarning ? "local-warning" : undefined}
        ref={title} readOnly={s.busy} autoComplete="off" spellCheck={false} {...editTitle} />
      {s.draft.payload.length > 1 && <select aria-label={m.item} data-testid="personal-items" value={s.current?.id}
        disabled={s.busy || !!s.prompt} onChange={event => s.select(event.target.value)}>
        {s.draft.payload.map((item, i) => <option key={item.id} value={item.id}>{i + 1} · {item.filename}</option>)}
      </select>}
      {fieldWarning && issue}
      <textarea key={bodyOwner} data-testid="personal-body" spellCheck={false} autoComplete="off" aria-label={m.bodyLabel} placeholder={m.body}
        aria-describedby={fieldWarning ? "local-warning" : undefined}
        ref={body} readOnly={s.busy} {...editBody} />
      <div className="local-foot">
        <span><WorkspaceIcon name="device" size={16} />{s.current?.filename ?? m.noItem}</span>
        <span>{m.chars.replace("{n}", characters.toLocaleString(locale))}</span>
      </div>
    </section>
    <p className="local-scope">{saved && location.protocol !== "file:" ? m.handoff : m.scope}</p>
  </>;
}

function DraftContent({ locale, m }: Omit<Props, "state">) {
  const s = useLocalDraft(m);
  const locked = s.stage === "locked";
  const retry = useUnlockFeedback(s.busy, locked && !!s.error);
  const props = { state: s, m, locale };
  return <>
    {s.error && !s.prompt && !locked && s.stage !== "editing" && <p role="alert">{s.error}</p>}
    {s.stage === "checking" && <p role="status">{m.wait}</p>}
    {s.stage === "blocked" && <button type="button" data-testid="personal-check" onClick={s.check}>{m.check}</button>}
    {locked && <form className="local-locked" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      event.currentTarget.reset();
      retry.submitted();
      s.unlock(String(data.get("phrase") ?? ""));
    }}>
      <div className="local-seal" aria-hidden="true"><WorkspaceIcon name="device" size={28} /></div>
      <h1>{m.resume}</h1>
      <p>{m.unlockHint}</p>
      <KeyInput m={m} disabled={s.busy} input={retry.input} />
      {s.error && <p {...retry.alert} role="alert">{s.error}</p>}
      <button type="submit" data-testid="personal-unlock" className="solid" disabled={s.busy}>{s.busy ? m.wait : m.unlock}</button>
    </form>}
    {s.stage === "editing" && <Editor {...props} />}
    {s.stage === "recovery" && <Recovery {...props} />}
    {s.prompt && <Review {...props} />}
  </>;
}

export default function PersonalDraft({ availability, refreshBookmark }: {
  availability: Availability | "file"; refreshBookmark?: () => void;
}) {
  const [locale, setLocale] = useState(preferred);
  const [expanded, setExpanded] = useState(false);
  const m = localDraftMessages[locale];
  const status = { file: m.offline, preparing: m.preparing, ready: m.ready, online: m.online, unsupported: m.unsupportedLabel };
  const web = availability === "ready" || availability === "online";
  return <div className="personal" data-testid="personal-app">
    <header className="local-header"><div>
      <Brand />
      <span className="local-name">{m.app}</span>
      <span className="local-label" role="status" data-testid="personal-availability" data-state={availability}>
        {web ? <button type="button" data-testid="personal-info" aria-expanded={expanded}
          aria-controls={availability === "online" ? "offline-info" : "offline-panel"}
          onClick={() => setExpanded(!expanded)}>{status[availability]}<WorkspaceIcon name="next" size={14} /></button>
          : status[availability]}
      </span>
      <PersonalLanguage page="draft" locale={locale} setLocale={setLocale} m={m} refreshBookmark={refreshBookmark} />
    </div></header>
    <main className="local-main">
      {web && <aside id="offline-panel" hidden={!expanded && availability === "ready"}>
        <p id="offline-summary" hidden={expanded}>{m.onlineSummary}</p>
        <div id="offline-info" hidden={!expanded}>
          <p>{availability === "ready" ? m.bookmark : m.onlineHelp}</p>
          <p id="offline-transfer">{m.downloadNote}</p>
        </div>
        <a data-testid="personal-download" href="/personal/draft.html" download="cyanrex-local-draft.html" rel="noreferrer"
          aria-describedby={expanded ? "offline-transfer" : "offline-summary"}>
          <WorkspaceIcon name="download" size={16} />{expanded ? m.downloadApp : m.downloadOnly}
        </a>
      </aside>}
      {availability === "unsupported" ? <p role="alert">{m.secure}</p> : <DraftContent locale={locale} m={m} />}
    </main>
  </div>;
}
