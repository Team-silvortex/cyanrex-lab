import { useEffect, useRef, useState } from "react";
import Brand from "../../../components/Brand";
import WorkspaceIcon from "../../../components/WorkspaceIcon";
import { localDraftMessages, type LocalMessages } from "../../../i18n/locales/localDraft";
import type { Locale } from "../../../i18n/translations";
import { MAX_TASK_PAYLOAD_ITEMS } from "../taskDraft";
import { useLocalDraft, type LocalEditor } from "./useLocalDraft";
import { isPersonalLocale, languages, preferred } from "../../personal/language";

type Props = { state: LocalEditor; m: LocalMessages; locale: Locale };
const version = (m: LocalMessages, number: number) => m.version.replace("{n}", String(number));
const savedTime = (time: number, locale: Locale) => new Date(time).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

function KeyInput({ m, repeat = false, disabled }: { m: LocalMessages; repeat?: boolean; disabled: boolean }) {
  return <label className="local-key">{repeat ? m.repeat : m.key}
    <input type="password" name={repeat ? "repeat" : "phrase"} required autoComplete="off" maxLength={1024}
      spellCheck={false} disabled={disabled} data-testid={repeat ? "personal-repeat" : "personal-key"} />
  </label>;
}

function Review({ state: s, m }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    cancel.current?.focus();
    return () => dialog.close();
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
  const target = choice?.draft ?? s.incoming ?? s.draft;
  return <dialog ref={ref} aria-labelledby="review-label" aria-describedby="review-detail" onCancel={event => {
    event.preventDefault();
    if (!s.busy) s.close();
  }}>
    <form onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      event.currentTarget.reset();
      s.confirm(String(data.get("phrase") ?? ""), String(data.get("repeat") ?? ""));
    }}>
      <h2 id="review-label">{title}</h2>
      <p id="review-detail">{text}</p>
      <div className="local-target">
        <WorkspaceIcon name="file" size={17} />
        {choice && <span>{version(m, choice.revision)}</span>}
        <bdi>{copy ? copy.filename : target.title || m.title}</bdi>
        {copy && <bdi>{copy.language}</bdi>}
      </div>
      {copy && <pre className="local-copy-text" data-testid="personal-copy-preview" tabIndex={0} dir="auto">{copy.text}</pre>}
      {s.prompt === "first" && <><KeyInput m={m} disabled={s.busy} /><KeyInput repeat m={m} disabled={s.busy} /></>}
      {s.error && <p role="alert">{s.error}</p>}
      <div className="local-confirm">
        <button ref={cancel} type="button" data-testid="personal-cancel" disabled={s.busy} onClick={s.close}>{m.cancel}</button>
        <button type="submit" className={s.prompt === "first" || s.prompt === "export" || copy ? "solid" : "danger"}
          data-testid="personal-confirm" disabled={s.busy}>{s.busy ? m.wait : action}</button>
      </div>
    </form>
  </dialog>;
}

function Recovery({ state: s, m, locale }: Props) {
  return <section className="local-recovery" data-testid="personal-recovery">
    <h1>{m.recover}</h1>
    <p>{m.pending}</p>
    <div className="local-editions">
      {([s.view?.saved, s.view?.pending] as const).map((edition, i) => edition && <article key={edition.revision}>
        <span className="local-stamp">{i ? m.candidate : m.saved} · {version(m, edition.revision)}</span>
        <time>{savedTime(edition.savedAt, locale)}</time>
        <h2 dir="auto">{edition.draft.title || m.title}</h2>
        <div className="local-contents" tabIndex={0}>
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
  const [more, setMore] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const saved = s.view?.saved;
  const display = (s.current?.text ?? "").replace(/\r\n?/g, "\n");
  const characters = display.length - (display.match(/[\uDC00-\uDFFF]/g)?.length ?? 0);
  useEffect(() => {
    const save = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      if (!event.repeat && !event.isComposing) s.save();
    };
    window.addEventListener("keydown", save);
    return () => window.removeEventListener("keydown", save);
  }, [s.save]);
  return <>
    <div className="local-tools">
      <div className="local-status" role="status">
        <span data-dirty={s.dirty} data-testid={s.dirty || !saved ? "personal-status" : "personal-saved"}
          data-revision={saved?.revision}>
          {s.dirty ? m.dirty : saved ? m.saved : m.fresh}
          {saved && " · " + version(m, saved.revision)}
        </span>
        {saved && <time>{savedTime(saved.savedAt, locale)}</time>}
      </div>
      <div className="local-actions">
        {(saved || s.blocked) && <button type="button" data-testid="personal-lock" disabled={s.busy} onClick={() => s.ask("lock")}>
          {s.blocked ? m.back : m.lock}</button>}
        <button type="button" data-testid="personal-more" disabled={s.busy} aria-expanded={more}
          aria-controls="file-actions" onClick={() => setMore(!more)}>{m.more}<WorkspaceIcon name="next" size={15} /></button>
        <button type="button" className="solid" data-testid="personal-save" disabled={s.busy || !s.dirty || !!s.blocked}
          onClick={s.save}>{s.busy ? m.wait : m.save}</button>
      </div>
    </div>
    <input ref={picker} data-testid="personal-import" type="file" accept="application/json,.json" hidden
      disabled={s.busy || !!s.blocked} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        setMore(false);
        s.load(file);
      }} />
    <div className="local-more" hidden={!more} id="file-actions">
      <button type="button" disabled={s.busy || !!s.blocked} onClick={() => picker.current?.click()}>
        <WorkspaceIcon name="file" size={16} />{m.import}</button>
      <button type="button" data-testid="personal-handoff" disabled={s.busy || !s.handoffItem}
        onClick={() => { setMore(false); s.ask("handoff"); }}>
        <WorkspaceIcon name="download" size={16} />{m.copyAction}</button>
      <button type="button" data-testid="personal-export" disabled={s.busy} onClick={() => { setMore(false); s.ask("export"); }}>
        <WorkspaceIcon name="download" size={16} />{m.export}</button>
      <button type="button" disabled={s.busy || s.draft.payload.length >= MAX_TASK_PAYLOAD_ITEMS}
        onClick={() => { setMore(false); s.add(); }}><WorkspaceIcon name="plus" size={16} />{m.add}</button>
      {saved && <button type="button" data-testid="personal-remove" className="danger"
        disabled={s.busy || s.dirty || !!s.blocked} onClick={() => { setMore(false); s.ask("remove"); }}>{m.remove}</button>}
      {!s.handoffItem && !s.blocked && <p className="local-copy-hint">{m.copyNeedsSave}</p>}
    </div>
    <section className="local-paper">
      <input className="local-title" data-testid="personal-title" dir="auto" aria-label={m.title} placeholder={m.title}
        value={s.draft.title} readOnly={s.busy} autoComplete="off" spellCheck={false} onChange={event => s.title(event.target.value)} />
      {s.draft.payload.length > 1 && <select aria-label={m.item} data-testid="personal-items" value={s.current?.id}
        disabled={s.busy || !!s.prompt} onChange={event => s.select(event.target.value)}>
        {s.draft.payload.map((item, i) => <option key={item.id} value={item.id}>{i + 1} · {item.filename}</option>)}
      </select>}
      <textarea data-testid="personal-body" spellCheck={false} autoComplete="off" dir="auto" aria-label={m.body} placeholder={m.body}
        value={display} readOnly={s.busy} onChange={event => s.body(event.currentTarget.value)} />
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
  const props = { state: s, m, locale };
  return <>
    {s.error && !s.prompt && <p role="alert">{s.error}</p>}
    {s.stage === "checking" && <p role="status">{m.wait}</p>}
    {s.stage === "blocked" && <button type="button" data-testid="personal-check" onClick={s.check}>{m.check}</button>}
    {s.stage === "locked" && <form className="local-locked" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      event.currentTarget.reset();
      s.unlock(String(data.get("phrase") ?? ""));
    }}>
      <div className="local-seal" aria-hidden="true"><WorkspaceIcon name="device" size={28} /></div>
      <h1>{m.resume}</h1>
      <p>{m.unlockHint}</p>
      <KeyInput m={m} disabled={s.busy} />
      <button type="submit" data-testid="personal-unlock" className="solid" disabled={s.busy}>{s.busy ? m.wait : m.unlock}</button>
    </form>}
    {s.stage === "editing" && <Editor {...props} />}
    {s.stage === "recovery" && <Recovery {...props} />}
    {s.prompt && <Review {...props} />}
  </>;
}

type Availability = "file" | "preparing" | "ready" | "online" | "unsupported";
export default function PersonalDraft({ availability, refreshBookmark }: {
  availability: Availability; refreshBookmark?: () => void;
}) {
  const [locale, setLocale] = useState<Locale>(preferred);
  const [showInfo, setShowInfo] = useState<boolean>();
  const m = localDraftMessages[locale];
  const status = { file: m.offline, preparing: m.preparing, ready: m.ready, online: m.online, unsupported: m.unsupportedLabel };
  const web = availability === "ready" || availability === "online";
  const expanded = showInfo ?? availability === "online";
  function chooseLanguage(value: string) {
    if (!isPersonalLocale(value)) return;
    setLocale(value);
    // A bookmark can retain this preference without reading or changing the account's locale.
    if (refreshBookmark && location.pathname === "/personal/draft.html" && !location.search) {
      try { history.replaceState(null, "", location.pathname + "#" + value); }
      catch { /* A browser may restrict history updates. The language still applies to this tab. */ }
      refreshBookmark();
    }
  }
  useEffect(() => {
    if (!refreshBookmark) return;
    const change = () => {
      if (isPersonalLocale(location.hash.slice(1)) || !location.hash) setLocale(preferred());
      refreshBookmark();
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, [refreshBookmark]);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = m.app + " · Cyanrex";
  }, [locale, m.app]);
  return <div className="personal" data-testid="personal-app">
    <header className="local-header"><div>
      <Brand />
      <span className="local-name">{m.app}</span>
      <span className="local-label" role="status" data-testid="personal-availability" data-state={availability}>
        {web ? <button type="button" data-testid="personal-info" aria-expanded={expanded} aria-controls="offline-info"
          onClick={() => setShowInfo(!expanded)}>{status[availability]}<WorkspaceIcon name="next" size={14} /></button>
          : status[availability]}
      </span>
      <select aria-label={m.language} data-testid="personal-locale" value={locale}
        onChange={event => chooseLanguage(event.target.value)}>
        {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
    </div></header>
    <main className="local-main">
      {web && <aside id="offline-info" hidden={!expanded}>
        <p>{availability === "ready" ? m.bookmark : m.onlineHelp}</p>
        <p>{m.downloadNote}</p>
        <a data-testid="personal-download" href="/personal/draft.html" download="cyanrex-local-draft.html" rel="noreferrer">
          <WorkspaceIcon name="download" size={16} />{m.downloadApp}
        </a>
      </aside>}
      {availability === "unsupported" ? <p role="alert">{m.secure}</p> : <DraftContent locale={locale} m={m} />}
    </main>
  </div>;
}
