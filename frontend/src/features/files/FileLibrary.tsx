import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ComponentType, type DragEvent, type ReactNode, type RefObject } from "react";
import Brand from "../../components/Brand";
import WorkspaceIcon from "../../components/WorkspaceIcon";
import { fileMessages, type FileMessages } from "../../i18n/locales/localFiles";
import { isPersonalLocale, languages, preferred } from "../personal/language";
import type { Availability } from "../personal/offline";
import { useFileCollection, type Collection } from "./useFileCollection";
import { bytes, FileCover, Status } from "./FileParts";
import FileDialogs from "./FileDialogs";
import { previewKind } from "./preview";
import type { Item } from "./snapshot";

type Props = { state: Collection; m: FileMessages };
export type LibraryProps = { m: FileMessages; locale: ReturnType<typeof preferred> };
type ShelfOptions = { actions?: ReactNode; status?: ReactNode; tip?: string; paused?: boolean };
type Display = { hideCovers: boolean };

function chooser(handler: (files: File[]) => void) {
  return (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files || []);
    event.target.value = "";
    if (chosen.length && !event.currentTarget.matches(":disabled")) handler(chosen);
  };
}

function Toolbar({ state, m, actions }: Props & ShelfOptions) {
  const originals = useRef<HTMLInputElement>(null);
  const snapshot = useRef<HTMLInputElement>(null);
  return <div className="file-actions">
    <input key={"add-" + state.pickerGeneration} ref={originals} hidden multiple type="file" data-testid="files-original-input"
      onChange={chooser(state.add)} />
    <input key={"open-" + state.pickerGeneration} ref={snapshot} hidden type="file" data-testid="files-snapshot-input"
      onChange={chooser(files => state.open(files[0]))} />
    <button className={state.items.length ? "" : "primary"} onClick={() => originals.current?.click()}
      data-testid="files-add"><WorkspaceIcon name="plus" />{m.add}</button>
    <button data-testid="files-open" onClick={() => snapshot.current?.click()}>{m.open}</button>
    {actions}
    {state.items.length > 0 && <button className={actions ? "" : "primary"} data-testid="files-export"
      disabled={state.invalid === "invalid"} onClick={() => state.show({ kind: "review" })}>
      <WorkspaceIcon name="download" />{m.export}
    </button>}
  </div>;
}

function CoverTools({ state, m, hideCovers }: Props & Display) {
  const input = useRef<HTMLInputElement>(null);
  const { active } = state;
  const [shown, reveal] = useState<Item>();
  const image = active.file && previewKind(active.file) === "image" ? active.file : undefined;
  useEffect(() => { reveal(undefined); }, [hideCovers, active]);
  return <section className="cover-tools">
    <input key={state.pickerGeneration} hidden ref={input} type="file" accept=".jpg,.jpeg,.png" data-testid="files-cover-input"
      onChange={chooser(files => state.cover(files[0]))} />
    {active.cover ? <>
      <h3>{m.cover}</h3>
      {hideCovers && active !== shown ?
        <button data-testid="files-reveal" onClick={() => reveal(active)}>{m.reveal}</button> :
        <FileCover value={active.cover} label={m.cover} />}
      <button className="quiet" data-testid="files-remove-cover" onClick={state.removeCover}>{m.removeCover}</button>
    </> : <>
      <div className="file-actions">
        {image && <button data-testid="files-use-cover" onClick={() => state.cover(image)}>{m.useCover}</button>}
        <button data-testid="files-choose-cover" onClick={() => input.current?.click()}>{m.chooseCover}</button>
      </div>
      <small>{m.coverHint}</small>
    </>}
  </section>;
}

function Details({ state, m, hideCovers }: Props & Display) {
  const { active, items, index } = state;
  const input = useRef<HTMLInputElement>(null);
  return <section className="file-details" aria-labelledby="active-file">
    <div className="file-pair"><Status item={active} m={m} /><small>{bytes(active.bytes)}</small></div>
    <h2 id="active-file"><bdi>{active.name}</bdi></h2>
    {active.note && <p dir="auto">{active.note}</p>}
    {active.file ? <>
      {active.file.name !== active.name && <small><bdi>{active.file.name}</bdi></small>}
      {previewKind(active.file) === "none" && <p>{m.metadata}</p>}
      <div className="file-actions">
        {previewKind(active.file) !== "none" &&
          <button data-testid="files-preview" onClick={state.preview}>{m.previewLocal}</button>}
        <button data-testid="files-save-copy" onClick={() => state.show({ kind: "save" })}>
          <WorkspaceIcon name="download" size={17} />{m.saveCopy}
        </button>
        {active.chunksSha256 && <button className="quiet" data-testid="files-unlink" onClick={state.unlink}>
          {m.unlink}</button>}
      </div>
    </> : <>
      <p>{active.chunksSha256 ? m.missingHint : m.unverifiedHint}</p>
      <input key={state.pickerGeneration} ref={input} hidden type="file" data-testid="files-link-input"
        onChange={chooser(files => state.show({ kind: "link", file: files[0] }))} />
      <button className="primary" data-testid="files-link" onClick={() => input.current?.click()}>{m.link}</button>
    </>}
    <CoverTools state={state} m={m} hideCovers={hideCovers} />
    <div className="file-actions arrange">
      <button data-testid="files-edit" onClick={() => state.show({ kind: "edit" })}>{m.edit}</button>
      <button className="quiet" data-testid="files-up" disabled={!index} onClick={() => state.move(-1)}>{m.up}</button>
      <button className="quiet" data-testid="files-down" disabled={index === items.length - 1}
        onClick={() => state.move(1)}>{m.down}</button>
      <button className="quiet remove" data-testid="files-remove"
        onClick={() => state.show({ kind: "remove" })}>{m.remove}</button>
    </div>
  </section>;
}

function FileMark({ item }: { item: Item }) {
  // This badge only describes the label. Eligibility for a preview always uses the local File.
  const suffix = /\.([a-z0-9]{1,4})$/i.exec(item.name)?.[1].toUpperCase();
  const tone = suffix === "PDF" ? "paper" : /^(JPG|JPEG|PNG|WEBP|HEIC)$/.test(suffix ?? "") ? "picture" :
    /^(WAV|MP3|M4A|MP4|MOV|MKV)$/.test(suffix ?? "") ? "media" : "";
  return <span aria-hidden="true" className={"file-icon " + tone}>
    {suffix ?? <WorkspaceIcon name="file" size={23} />}
  </span>;
}

function FileList({ state, m, hideCovers, selected }: Props & Display & { selected: RefObject<HTMLButtonElement | null> }) {
  const { items, active } = state;
  const list = useRef<HTMLOListElement>(null);
  // Move the inner list, not the surrounding page or the toolbar under the user's finger.
  useLayoutEffect(() => {
    const container = list.current;
    if (!container || !selected.current) return;
    const row = selected.current.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    if (row.top < bounds.top || row.height > bounds.height) container.scrollTop += row.top - bounds.top - 6;
    else if (row.bottom > bounds.bottom) container.scrollTop += row.bottom - bounds.bottom + 6;
  }, [state.index, active, hideCovers, m]);
  const sum = items.reduce((n, file) => n + file.bytes, 0);
  return <>
    <div className="collection-bar">
      <label className="collection-title">
        <WorkspaceIcon name="draft" size={19} />
        <input key={state.titleGeneration} aria-label={m.title} data-testid="files-title" autoComplete="off" placeholder={m.title}
          value={state.title} maxLength={96} spellCheck={false} dir="auto" onChange={event => state.rename(event.target.value)} />
      </label>
      <div className="totals">
        <span>{m.fileCount} <strong>{items.length}</strong></span>
        <span>{m.originals} <strong>{bytes(sum)}</strong></span>
        <span>{m.snapshot} <strong>{state.size ? bytes(state.size) : "–"}</strong> / 64 KiB</span>
      </div>
    </div>
    <div className="collection-grid">
      <ol className="file-list" ref={list}>{items.map((item, index) => (
        <li key={index}>
          <button ref={active === item ? selected : null} aria-pressed={active === item}
            data-testid="files-row" onClick={() => state.select(index)}>
            {item.cover && !hideCovers ? <FileCover value={item.cover} label={m.cover} /> :
              <FileMark item={item} />}
            <span className="row-info">
              <bdi>{item.name}</bdi>
              {item.note && <small dir="auto">{item.note}</small>}
              <small>{bytes(item.bytes)}<Status item={item} m={m} /></small>
            </span>
            <WorkspaceIcon name="next" size={17} />
          </button>
        </li>
      ))}</ol>
      <Details state={state} m={m} hideCovers={hideCovers} />
    </div>
  </>;
}

function initialSaver() {
  const browser = navigator as Navigator & { connection?: { saveData?: boolean } };
  return browser.connection?.saveData === true;
}

function TemporaryShelf({ m }: LibraryProps) {
  const state = useFileCollection(m.untitled);
  return <Shelf state={state} m={m} />;
}

export function Shelf({ state, m, actions, status, tip, paused }: Props & ShelfOptions) {
  const { items, work, dialog, error, notice, invalid } = state;
  const [hideCovers, setHide] = useState(initialSaver);
  const [dragging, drag] = useState(false);
  const warning = error ?? invalid;
  const alert = useRef<HTMLParagraphElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const intro = useRef<HTMLHeadingElement>(null);
  const opener = useRef<{ button: HTMLButtonElement; count: number; keyboard: boolean } | null>(null);
  useLayoutEffect(() => {
    // Preparing a preview or a stored-list dialog disables the whole fieldset.
    // Wait through chained dialogs, and respect focus moved by the user.
    if (paused || work || dialog || !opener.current) return;
    const { button, count, keyboard } = opener.current;
    opener.current = null;
    if (document.activeElement !== document.body && document.activeElement !== button) return;
    // After removal the same button acts on a different file. At the ends of
    // the list a move button disables itself. Neither should receive Enter.
    if (items.length < count || (keyboard && button.disabled)) {
      (selected.current ?? intro.current)?.focus({ preventScroll: !keyboard });
    } else if (document.activeElement === document.body && button.isConnected && !button.matches(":disabled")) {
      button.focus();
    }
  });
  useEffect(() => {
    if (error && !dialog) alert.current?.scrollIntoView({ block: "nearest" });
  }, [error, dialog]);
  useEffect(() => {
    // A miss just outside the drop area must not replace the page with a local file.
    const preventNavigation = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    window.addEventListener("dragover", preventNavigation);
    window.addEventListener("drop", preventNavigation);
    return () => {
      window.removeEventListener("dragover", preventNavigation);
      window.removeEventListener("drop", preventNavigation);
    };
  }, []);
  const empty = items.length === 0;
  function drop(event: DragEvent) {
    event.preventDefault();
    drag(false);
    if (work || dialog || paused) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 1 && /\.cyanrex$/i.test(files[0].name)) state.open(files[0]);
    else state.add(files);
  }
  return <main onDragOver={event => {
    event.preventDefault();
    if (!work && !dialog && !paused && event.dataTransfer.types.includes("Files")) drag(true);
  }} onDragLeave={event => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) drag(false);
  }} onDrop={drop} className={dragging ? "dragging" : ""}>
    <fieldset disabled={!!work || paused} onClickCapture={event => {
      const button = event.target instanceof Element && event.target.closest("button");
      if (button) opener.current = { button, count: items.length, keyboard: event.detail === 0 };
    }}>
      <div className="library-head">
        <h1>{m.app}</h1>
        {status}
        <label className="saver">
          <input type="checkbox" data-testid="files-saver" checked={hideCovers}
            onChange={event => setHide(event.target.checked)} />
          {m.saver}
        </label>
      </div>
      {!dialog && warning && <p ref={alert} role="alert" data-testid="files-error" data-code={warning}>{m[warning]}</p>}
      {!dialog && notice && <p role="status">
        {notice === "snapshotRequested" ? <>{m.requested}{" "}
          <span data-testid="files-handoff-hint">{m.handoffHint}</span></> : m[notice]}
      </p>}
      {empty ? <section className="empty">
        <div className="folder" aria-hidden="true"><span /><i /><b /></div>
        <h2 ref={intro} tabIndex={-1}>{m.intro}</h2>
        <Toolbar state={state} m={m} />
        <small>{m.drop}</small>
      </section> : <>
        <Toolbar state={state} m={m} actions={actions} />
        <FileList state={state} m={m} hideCovers={hideCovers} selected={selected} />
      </>}
      <p className="temporary"><WorkspaceIcon name="device" size={17} />{tip ?? m.temporary}</p>
    </fieldset>
    {work && <div className="work" role="status" data-testid="files-work">
      <span>{work.stopping ? m.canceling : work.sharing ? m.share : m.busy}</span>
      {work.total > 0 && <>
        <progress value={work.done} max={work.total} aria-label={m.toRead} />
        <small>{bytes(work.done)} / {bytes(work.total)}</small>
      </>}
      {!work.sharing && <button disabled={work.stopping} onClick={state.cancel} data-testid="files-stop">{m.cancel}</button>}
    </div>}
    <FileDialogs key={dialog?.kind} state={state} m={m} hideCovers={hideCovers} />
  </main>;
}

export default function FileLibrary({ availability, refreshBookmark, Content = TemporaryShelf }: {
  Content?: ComponentType<LibraryProps>;
  availability: Availability | "file"; refreshBookmark?: () => void;
}) {
  const [locale, setLocale] = useState(preferred);
  const m = fileMessages[locale];
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = m.app + " · Cyanrex";
  }, [locale, m]);
  useEffect(() => {
    const change = () => { setLocale(preferred()); refreshBookmark?.(); };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, [refreshBookmark]);
  function chooseLanguage(value: string) {
    if (!isPersonalLocale(value)) return;
    setLocale(value);
    if (location.pathname !== "/personal/files.html" || location.search) return;
    try { history.replaceState(null, "", location.pathname + "#" + value); }
    catch { /* The selected language still applies to this tab. */ }
    refreshBookmark?.();
  }
  return <>
    <header><div>
      <Brand />
      {availability !== "unsupported" && <span className="availability" data-testid="files-availability"
        data-state={availability}>{m[availability]}</span>}
      <select data-testid="files-language" aria-label={m.language} value={locale}
        onChange={event => chooseLanguage(event.target.value)}>
        {Object.entries(languages).map(([lang, text]) => <option key={lang} value={lang}>{text}</option>)}
      </select>
    </div></header>
    {availability === "unsupported" ? <main><p role="alert">{m.unsupported}</p></main> : <Content m={m} locale={locale} />}
  </>;
}
