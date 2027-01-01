import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type DragEvent, type ReactNode, type RefObject } from "react";
import Brand from "../../components/Brand";
import WorkspaceIcon from "../../components/WorkspaceIcon";
import { useComposedInput } from "../../components/useComposedInput";
import { useFileChoice } from "../../components/useFileChoice";
import { fileMessages, type FileMessages } from "../../i18n/locales/localFiles";
import { localLeseMessages } from "../../i18n/locales/localLese";
import type { Locale } from "../../i18n/localeRegistry";
import { preferred } from "../personal/language";
import type { Availability } from "../personal/offline";
import PersonalLanguage from "../personal/PersonalLanguage";
import { useFileCollection, type Collection } from "./useFileCollection";
import { bytes, FileCover, Status } from "./FileParts";
import FileDialogs from "./FileDialogs";
import { previewKind } from "./preview";
import { fileGroup } from "./organize";
import type { Item } from "./snapshot";

type Props = { state: Collection; m: FileMessages };
export type LibraryProps = { m: FileMessages; locale: Locale };
type ShelfOptions = { actions?: ReactNode; status?: ReactNode; tip?: string; paused?: boolean };
type Display = { hideCovers: boolean };

// Keep the button for focus return, but retire the native input whenever
// another selection, dialog or operation takes ownership of the shelf.
const PickerGeneration = createContext<ReturnType<typeof useFileChoice> | null>(null);
const inputNames = { add: "original", open: "snapshot", link: "link", "choose-cover": "cover" } as const;

// Opening any chooser retires all other pending choices on this shelf.
function PickerScope({ generation, children }: { generation: number | null; children: ReactNode }) {
  const choice = useFileChoice(generation ?? 0);
  return <PickerGeneration.Provider value={generation === null ? null : choice}>{children}</PickerGeneration.Provider>;
}

function FilePicker({ action, onChoose, children, className }: {
  action: keyof typeof inputNames; onChoose: (files: File[]) => void; children: ReactNode; className?: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  const picker = useContext(PickerGeneration);
  return <>
    {picker && <input key={picker.key} ref={field} hidden type="file" data-testid={"files-" + inputNames[action] + "-input"}
      multiple={action === "add"} accept={action === "choose-cover" ? ".jpg,.jpeg,.png" : undefined}
      onChange={event => {
        const target = event.currentTarget;
        const chosen = Array.from(target.files || []);
        target.value = "";
        if (chosen.length && field.current === target && !target.matches(":disabled")) onChoose(chosen);
      }} />}
    <button className={className} onClick={() => picker?.open(field)} data-testid={"files-" + action}>{children}</button>
  </>;
}

function Toolbar({ state, m, locale, actions }: Props & ShelfOptions & LibraryProps) {
  return <div className="file-actions">
    <FilePicker action="add" onChoose={state.add} className={state.items.length ? "" : "primary"}>
      <WorkspaceIcon name="plus" />{m.add}
    </FilePicker>
    <FilePicker action="open" onChoose={files => state.open(files[0])}>{m.open}</FilePicker>
    {state.items.length > 1 && <button type="button" data-testid="files-organize" aria-haspopup="dialog"
      onClick={() => state.show({ kind: "organize", original: state.items })}>{localLeseMessages[locale].organize}</button>}
    {actions}
    {state.items.length > 0 && <button className={actions ? "" : "primary"} data-testid="files-export"
      disabled={state.invalid === "invalid"} onClick={() => state.show({ kind: "review" })}>
      <WorkspaceIcon name="download" />{m.export}
    </button>}
  </div>;
}

function CoverTools({ state, m, hideCovers }: Props & Display) {
  const { active } = state;
  const [shown, reveal] = useState<Item>();
  const image = active.file && previewKind(active.file) === "image" ? active.file : undefined;
  useEffect(() => { reveal(undefined); }, [hideCovers, active]);
  return <section className="cover-tools">
    {active.cover ? <>
      <h3>{m.cover}</h3>
      {hideCovers && active !== shown ?
        <button data-testid="files-reveal" onClick={() => reveal(active)}>{m.reveal}</button> :
        <FileCover value={active.cover} label={m.cover} />}
      <button className="quiet" data-testid="files-remove-cover" onClick={state.removeCover}>{m.removeCover}</button>
    </> : <>
      <div className="file-actions">
        {image && <button data-testid="files-use-cover" onClick={() => state.cover(image)}>{m.useCover}</button>}
        <FilePicker action="choose-cover" onChoose={files => state.cover(files[0])}>{m.chooseCover}</FilePicker>
      </div>
      <small>{m.coverHint}</small>
    </>}
  </section>;
}

function Details({ state, m, locale, hideCovers, recovery }: Props & LibraryProps & Display & { recovery?: ReactNode }) {
  const { active, items, index } = state;
  const kind = active.file && previewKind(active.file);
  return <section className="file-details" aria-labelledby="active-file">
    <div className="file-pair"><Status item={active} m={m} /><small>{bytes(active.bytes)}</small></div>
    <h2 id="active-file"><bdi>{active.name}</bdi></h2>
    {active.note && <p dir="auto">{active.note}</p>}
    {active.file ? <>
      {active.file.name !== active.name && <small><bdi>{active.file.name}</bdi></small>}
      {kind === "none" && <p>{m.metadata}</p>}
      <div className="file-actions">
        {kind !== "none" &&
          <button data-testid="files-preview" onClick={() => state.preview()}>{m.previewLocal}</button>}
        {kind === "text" && <button type="button" data-testid="files-review-text" aria-haspopup="dialog"
          onClick={event => { if (event.nativeEvent.isTrusted) state.preview("review"); }}>{localLeseMessages[locale].review}</button>}
        <button data-testid="files-save-copy" onClick={() => state.show({ kind: "save" })}>
          <WorkspaceIcon name="download" size={17} />{m.saveCopy}
        </button>
        {active.chunksSha256 && <button className="quiet" data-testid="files-unlink" onClick={state.unlink}>
          {m.unlink}</button>}
      </div>
    </> : <>
      <p>{active.chunksSha256 ? m.missingHint : m.unverifiedHint}</p>
      {recovery}
      <FilePicker action="link" className="primary"
        onChoose={files => state.show({ kind: "link", file: files[0] })}>{m.link}</FilePicker>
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

function FileList({ state, m, locale, hideCovers, selected, list, children }: Props & LibraryProps & Display & {
  selected: RefObject<HTMLButtonElement | null>; list: RefObject<HTMLOListElement | null>; children: ReactNode;
}) {
  const { items, active, titleError } = state;
  const input = useRef<HTMLInputElement>(null);
  const title = useComposedInput(input, state.title, event => state.rename(event.currentTarget.value), state.titleGeneration);
  const titleHint = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const hint = titleHint.current;
    const field = document.activeElement;
    if (!hint || field?.getAttribute("aria-describedby") !== hint.id) return;
    hint.scrollIntoView({ block: "nearest" });
    field.scrollIntoView({ block: "nearest" });
  }, [titleError, m]);
  // Move the inner list, not the surrounding page or the toolbar under the user's finger.
  useLayoutEffect(() => {
    const container = list.current;
    if (!container || !selected.current) return;
    const row = selected.current.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    if (row.top < bounds.top || row.height > bounds.height) container.scrollTop += row.top - bounds.top - 6;
    else if (row.bottom > bounds.bottom) container.scrollTop += row.bottom - bounds.bottom + 6;
  }, [state.index, active, items, list, hideCovers, m]);
  const sum = items.reduce((n, file) => n + file.bytes, 0);
  return <>
    <div className="collection-bar">
      <label className="collection-title">
        <WorkspaceIcon name="draft" size={19} />
        <input key={state.titleGeneration} required aria-label={m.title} data-testid="files-title" autoComplete="off" placeholder={m.title}
          aria-invalid={titleError ? true : undefined} aria-describedby={titleError && "collection-title-error"}
          ref={input} maxLength={96} spellCheck={false} dir="auto" {...title} />
      </label>
      {titleError && <p ref={titleHint} role="alert" id="collection-title-error">{m[titleError]}</p>}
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
            data-order-id={state.dialog?.kind === "organize" ? state.dialog.original.indexOf(item) : undefined}
            data-testid="files-row" onClick={() => state.select(index)}>
            {item.cover && !hideCovers ? <FileCover value={item.cover} label={m.cover} /> :
              <FileMark item={item} />}
            <span className="row-info">
              <bdi>{item.name}</bdi>
              {item.note && <small dir="auto">{item.note}</small>}
              <small><span>{localLeseMessages[locale][fileGroup(item.name)]} · {bytes(item.bytes)}</span>
                <Status item={item} m={m} /></small>
            </span>
            <WorkspaceIcon name="next" size={17} />
          </button>
        </li>
      ))}</ol>
      {children}
    </div>
  </>;
}

function initialSaver() {
  const browser = navigator as Navigator & { connection?: { saveData?: boolean } };
  return browser.connection?.saveData === true;
}

function TemporaryShelf({ m, locale }: LibraryProps) {
  const state = useFileCollection(m.untitled);
  return <Shelf state={state} m={m} locale={locale} />;
}

export function Shelf({ state, m, locale, actions, status, tip, paused }: Props & ShelfOptions & LibraryProps) {
  const { items, work, dialog, error, notice, invalid } = state;
  const [hideCovers, setHide] = useState(initialSaver);
  const [dragging, drag] = useState(false);
  const warning = error ?? (state.titleError ? undefined : invalid);
  const alert = useRef<HTMLParagraphElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const intro = useRef<HTMLHeadingElement>(null);
  const opener = useRef<{
    button: HTMLButtonElement; count: number; keyboard: boolean; previousAlert: HTMLParagraphElement | null;
  } | null>(null);
  useLayoutEffect(() => {
    // Preparing a preview or a stored-list dialog disables the whole fieldset.
    // Wait through chained dialogs, and respect focus moved by the user.
    if (paused || work || dialog || !opener.current) return;
    const { button, count, keyboard, previousAlert } = opener.current;
    opener.current = null;
    if (document.activeElement !== document.body && document.activeElement !== button) return;
    // The first add replaces the empty toolbar. Removal can leave the same
    // button acting on a different file, and a move can disable its own button.
    // An unrelated local save prompt can leave an older warning on the shelf.
    if (keyboard && state.failedSource && alert.current !== previousAlert) {
      alert.current?.focus();
    } else if (items.length < count || (keyboard && (!button.isConnected || button.disabled))) {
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
  const feedback = !dialog && warning && <p ref={alert} role="alert" tabIndex={-1}
    data-testid="files-error" data-code={warning}>
    {state.failedSource && <>{state.index + 1} · <bdi>{state.failedSource}</bdi> — </>}{m[warning]}
  </p>;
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
      if (button) opener.current = { button, count: items.length, keyboard: event.detail === 0, previousAlert: alert.current };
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
      {!state.failedSource && feedback}
      {!dialog && notice && <p role="status">
        {notice === "snapshotRequested" ? <>{m.requested}{" "}
          <span data-testid="files-handoff-hint">{m.handoffHint}</span></> : m[notice]}
      </p>}
      <PickerScope generation={work || paused || dialog ? null : state.pickerGeneration}>
        {empty ? <section className="empty">
          <div className="folder" aria-hidden="true"><span /><i /><b /></div>
          <h2 ref={intro} tabIndex={-1}>{m.intro}</h2>
          <Toolbar locale={locale} state={state} m={m} />
          <small>{m.drop}</small>
        </section> : <>
          <Toolbar locale={locale} state={state} m={m} actions={actions} />
          <FileList locale={locale} list={list} state={state} m={m} hideCovers={hideCovers} selected={selected}>
            <Details state={state} m={m} locale={locale} hideCovers={hideCovers} recovery={state.failedSource && feedback} />
          </FileList>
        </>}
      </PickerScope>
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
    <FileDialogs key={dialog?.kind} locale={locale} list={list} state={state} m={m} hideCovers={hideCovers} />
  </main>;
}

export default function FileLibrary({ availability, refreshBookmark, Content = TemporaryShelf }: {
  Content?: ComponentType<LibraryProps>;
  availability: Availability | "file"; refreshBookmark?: () => void;
}) {
  const [locale, setLocale] = useState(preferred);
  const m = fileMessages[locale];
  return <>
    <header><div>
      <Brand />
      {availability !== "unsupported" && <span className="availability" data-testid="files-availability"
        data-state={availability}>{m[availability]}</span>}
      <PersonalLanguage page="files" locale={locale} setLocale={setLocale} m={m} refreshBookmark={refreshBookmark} />
    </div></header>
    {availability === "unsupported" ? <main><p role="alert">{m.unsupported}</p></main> : <Content m={m} locale={locale} />}
  </>;
}
