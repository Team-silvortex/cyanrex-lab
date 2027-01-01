import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useComposedInput } from "../../components/useComposedInput";
import type { FileMessages } from "../../i18n/locales/localFiles";
import { estimateSnapshot, MAX_SNAPSHOT_BYTES, pendingBytes, validEntryName, validEntryNote, type Item } from "./snapshot";
import type { Collection } from "./useFileCollection";
import type { Locale } from "../../i18n/localeRegistry";
import OrganizeDialog from "./OrganizeDialog";
import TextPreview from "./TextPreview";
import { bytes, FileCover, Popup, Status } from "./FileParts";

type Props = { state: Collection; m: FileMessages; hideCovers: boolean };

const eligible = (item: Item) => !!(item.file || item.chunksSha256);

export function Review({ items, hideCovers, m, selection, compare }: Omit<Props, "state"> & {
  items: readonly Item[];
  compare?: string;
  selection?: { included: Set<Item>; toggle: (item: Item) => void };
}) {
  const id = useId();
  return <ol className="review-list">{items.map((item, index) => (
    <li key={index}>
      <div className="review-identity">
        {selection && <label className="include">
          <input type="checkbox" data-testid="files-include" disabled={!eligible(item)} checked={selection.included.has(item)}
            aria-label={m.include + " · " + (index + 1) + " · " + item.name}
            aria-describedby={id + "-size-" + index + (item.note ? " " + id + "-note-" + index : "")}
            onChange={() => selection.toggle(item)} />
        </label>}
        {item.cover && !hideCovers && <FileCover value={item.cover} label={m.cover} />}
        <div>
          {selection && (index + 1) + " · "}<bdi>{item.name}</bdi>
          <small id={id + "-size-" + index}>{bytes(item.bytes)}{item.cover && hideCovers && " · " + m.cover}</small>
        </div>
      </div>
      {item.note && <p id={id + "-note-" + index} dir="auto">{item.note}</p>}
      {compare && <>
        <Status item={item} m={m} />
        {item.chunksSha256 && <details>
          <summary>{compare}</summary>
          <code>{item.chunksSha256}</code>
        </details>}
      </>}
    </li>
  ))}</ol>;
}

function ReviewExport({ state, hideCovers, m }: Props) {
  const [included, change] = useState(() => new Set((state.exportSelection ?? state.items).filter(eligible)));
  const toggle = (item: Item) => {
    const next = new Set(included);
    if (next.has(item)) next.delete(item);
    else next.add(item);
    change(next);
  };
  // Keep the collection order even when individual choices were toggled out of order.
  const selected = state.items.filter(item => included.has(item));
  const total = selected.length ? estimateSnapshot(state.title.trim(), selected) : 0;
  const excessive = total > MAX_SNAPSHOT_BYTES;
  return <Popup heading={m.review} cancelText={m.cancel} onCancel={state.cancel}
    problem={excessive ? m.budget : undefined}
    positive={{ label: m.prepare, onClick: () => state.prepare(selected), disabled: excessive || !selected.length }}>
    <p>{m.reviewHint}</p>
    {state.items.some(item => !eligible(item)) && <small>{m.ineligible}</small>}
    <strong dir="auto">{state.title.trim()}</strong>
    <Review items={state.items} m={m} hideCovers={hideCovers} selection={{ included, toggle }} />
    <small>{m.include} · {selected.length} / {state.items.length} · {bytes(total)} / 64 KiB</small>
    <p className="read-size">{m.toRead}<strong>{bytes(pendingBytes(selected))}</strong></p>
  </Popup>;
}

function EditItem({ state, m }: Pick<Props, "state" | "m">) {
  const [name, changeName] = useState(state.active.name);
  const [note, changeNote] = useState(state.active.note);
  const input = useRef<HTMLInputElement>(null);
  const noteField = useRef<HTMLInputElement>(null);
  const [attempt, setAttempt] = useState(0);
  const displayName = useComposedInput(input, name, event => changeName(event.currentTarget.value));
  const description = useComposedInput(noteField, note, event => changeNote(event.currentTarget.value));
  const trimmed = name.trim();
  const invalidName = !validEntryName(trimmed);
  const invalidNote = !validEntryNote(note);
  const nameWarning = attempt && invalidName ? (trimmed ? m.invalidName : m.missingName) : undefined;
  const noteWarning = attempt && invalidNote ? m.invalidNote : undefined;
  function apply() {
    if (invalidName || invalidNote) setAttempt(n => n + 1);
    else state.edit(name, note);
  }
  // Move only on Apply. Correcting one field must not take the cursor to the other.
  useLayoutEffect(() => {
    if (!attempt) return;
    const field = [input.current, noteField.current].find(el => el?.getAttribute("aria-invalid") === "true");
    const message = field?.getAttribute("aria-describedby");
    if (!field || !message) return;
    field.focus({ preventScroll: true });
    document.getElementById(message)?.scrollIntoView({ block: "nearest" });
    field.scrollIntoView({ block: "nearest" });
  }, [attempt]);
  return <Popup heading={m.edit} onCancel={state.cancel} cancelText={m.cancel}
    problem={state.error && m[state.error]} positive={{ label: m.apply, onClick: apply }}>
    <label>{m.name}
      <input ref={input} required autoComplete="off" spellCheck={false} dir="auto" maxLength={255} {...displayName}
        aria-invalid={nameWarning ? true : undefined} aria-describedby={nameWarning && "file-name-error"}
        data-testid="files-name" />
    </label>
    {nameWarning && <p role="alert" id="file-name-error">{nameWarning}</p>}
    <label>{m.note}
      <input ref={noteField} autoComplete="off" spellCheck={false} dir="auto" maxLength={512}
        aria-invalid={noteWarning ? true : undefined} aria-describedby={noteWarning && "file-note-error"}
        data-testid="files-note" {...description} />
    </label>
    {noteWarning && <p role="alert" id="file-note-error">{noteWarning}</p>}
  </Popup>;
}

export default function FileDialogs({ state, m, hideCovers, locale, list }: Props & {
  locale: Locale; list: RefObject<HTMLOListElement | null>;
}) {
  const { dialog, active } = state;
  if (!dialog) return null;
  const props = { onCancel: state.cancel, cancelText: m.cancel, problem: state.error && m[state.error] };
  const label = <p className="detail-name"><bdi>{active.name}</bdi> · {bytes(active.bytes)}</p>;
  switch (dialog.kind) {
    case "organize": return <OrganizeDialog key={locale} state={state} locale={locale} list={list} close={m.close} />;
    case "edit": return <EditItem state={state} m={m} />;
    case "remove": return <Popup {...props} heading={m.remove}
      positive={{ label: m.remove, onClick: state.remove, danger: true }}>
      {label}<p>{m.removeHint}</p>
    </Popup>;
    case "replace": return <Popup {...props} reading heading={m.replace}
      positive={{ label: m.replace, onClick: () => state.load(dialog.incoming) }}>
      <p>{m.replaceHint}</p>
      <strong dir="auto">{dialog.incoming.title}</strong>
      <Review items={dialog.incoming.entries} m={m} hideCovers={hideCovers} />
    </Popup>;
    case "link":
    case "save": {
      const file = dialog.kind === "save" ? active.file! : dialog.file;
      const baseline = dialog.kind === "link" && !active.chunksSha256;
      return <Popup {...props} heading={dialog.kind === "save" ? m.saveCopy : m.link}
        positive={{ label: baseline ? m.establish : m.check, onClick: state.verify }}>
        {label}
        {baseline ? <p data-testid="files-baseline">{m.baseline}</p>
          : <p>{dialog.kind === "save" ? m.saveHint : m.linkHint}</p>}
        <p className="read-size">{m.toRead}<strong><bdi>{file.name}</bdi> · {bytes(file.size)}</strong></p>
      </Popup>;
    }
    case "review": return <ReviewExport state={state} m={m} hideCovers={hideCovers} />;
    case "prepared": return <Popup {...props} reading heading={m.export} controls={<>
      {dialog.shareable && <button onClick={state.share} data-testid="files-share">{m.share}</button>}
      <button className="primary" onClick={state.save} data-testid="files-download-snapshot">
        {m.downloadSnapshot}
      </button>
    </>}>
      <p className="detail-name"><bdi>{state.title}</bdi> · {bytes(dialog.snapshot.size)}</p>
      <p>{m.reviewHint}</p>
      <Review items={dialog.selected} m={m} hideCovers={hideCovers} />
    </Popup>;
    case "copy": return <Popup {...props} heading={m.saveCopy} controls={
      <button className="primary" data-testid="files-download-original" onClick={state.save}>{m.downloadCopy}</button>
    }>
      <p>{m.verified}</p>
      <p className="detail-name"><bdi>{dialog.file.name}</bdi> · {bytes(dialog.file.size)}</p>
    </Popup>;
    case "view": return dialog.image ? <Popup {...props} reading heading={m.previewLocal} cancelText={m.close}>
      {label}<img src={dialog.image} alt={active.name} data-testid="files-image" />
    </Popup> : <TextPreview key={locale} m={m} locale={locale} label={label} onCancel={state.cancel}
      text={dialog.text ?? ""} partial={!!dialog.partial} reviewText={!!dialog.reviewText} />;
  }
}
