import { useRef } from "react";
import WorkspaceIcon from "../../components/WorkspaceIcon";
import { collectionMessages, type CollectionMessages } from "../../i18n/locales/localCollection";
import type { Edition } from "../personal/record";
import { useUnlockFeedback } from "../personal/formFeedback";
import type { CollectionDraft } from "./collection";
import { Shelf, type LibraryProps } from "./FileLibrary";
import { Review } from "./FileDialogs";
import { Popup } from "./FileParts";
import { useFileCollection, type Collection } from "./useFileCollection";
import { useCollectionStore, type CollectionSession } from "./useCollectionStore";

type Props = LibraryProps & { c: CollectionMessages; store: CollectionSession };
type Revision = Edition<CollectionDraft>;

function Problem({ c, store, alert }: Pick<Props, "c" | "store"> & {
  alert?: ReturnType<typeof useUnlockFeedback>["alert"];
}) {
  const code = store.problem;
  return code ? <p {...alert} role="alert" data-testid="files-local-error" data-code={code}>{c[code]}</p> : null;
}

function feedback({ c, store }: Props) {
  return { busy: store.busy, problemCode: store.problem, problem: store.problem && c[store.problem] };
}

function Unlock({ m, c, store }: Props) {
  const locked = store.session.stage === "locked";
  const retry = useUnlockFeedback(store.busy, locked && !!store.problem);
  function unlock() {
    const field = retry.input.ref.current;
    if (!field || store.busy) return;
    const phrase = field.value;
    field.value = "";
    retry.submitted();
    store.run({ kind: "unlock", phrase });
  }
  return <main>
    <section className="local-unlock" aria-labelledby="library-access">
      <WorkspaceIcon name="device" size={26} />
      <h1 id="library-access">{m.app}</h1>
      {locked && <>
        <p>{c.unlockHint}</p>
        <label>{c.key}
          <input type="password" {...retry.input} data-testid="files-key" autoComplete="off" maxLength={1024}
            disabled={store.busy} onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) unlock();
            }} />
        </label>
      </>}
      <Problem c={c} store={store} alert={retry.alert} />
      <div className="file-actions">
        {locked
          ? <button className="primary" data-testid="files-unlock" disabled={store.busy}
              onClick={unlock}>{store.busy ? c.working : c.unlock}</button>
          : <button data-testid="files-retry" disabled={store.busy} onClick={store.reopen}>{c.retry}</button>}
        <button className="quiet" data-testid="files-temporary" disabled={store.busy}
          onClick={store.useTemporary}>{c.temporary}</button>
      </div>
    </section>
  </main>;
}

function Save(props: Props & { state: Collection }) {
  const { store, state, m, c } = props;
  const key = useRef<HTMLInputElement>(null);
  const repeat = useRef<HTMLInputElement>(null);
  const first = store.prompt === "create";
  const label = first ? c.persist : c.again;
  function confirm() {
    const draft = { title: state.title.trim(), entries: state.items };
    if (!first) return store.run({ kind: "save", draft });
    if (!key.current || !repeat.current || store.busy) return;
    const phrase = key.current.value;
    const matched = repeat.current.value === phrase;
    key.current.value = repeat.current.value = "";
    if (!matched) return store.mismatch();
    store.run({ kind: "create", phrase, draft });
  }
  return <Popup {...feedback(props)} heading={label} cancelText={m.cancel} onCancel={() => store.ask()}
    positive={{ label: store.busy ? c.working : label, onClick: confirm }}>
    <strong dir="auto">{state.title.trim()} · {m.fileCount} {state.items.length}</strong>
    <p>{c.summary}</p>
    {first ? <>
      <p>{c.setup}</p>
      <label>{c.key}<input type="password" ref={key} maxLength={1024} autoComplete="new-password"
        data-testid="files-key" disabled={store.busy} /></label>
      <label>{c.repeat}<input type="password" ref={repeat} maxLength={1024} autoComplete="new-password"
        data-testid="files-repeat" disabled={store.busy} /></label>
    </> : <p>{c.update}</p>}
  </Popup>;
}

function Stamp({ entry, c, locale }: Pick<Props, "c" | "locale"> & { entry: Revision }) {
  return <small>
    {c.saved.replace("{n}", String(entry.revision))} · <time>{new Date(entry.savedAt).toLocaleString(locale)}</time>
  </small>;
}

function Controls(props: Props & { state: Collection }) {
  const { store, state, m, c, locale } = props;
  const { session, prompt, busy } = store;
  const saved = session.view?.saved;
  const popup = { cancelText: m.cancel, onCancel: () => store.ask() };
  switch (prompt) {
    case "create":
    case "save":
      return <Save {...props} />;
    case "manage":
      return saved && <Popup {...popup} heading={c.manage} controls={
        <button className="quiet remove" data-testid="files-delete" onClick={() => store.ask("remove")}>{c.remove}</button>
      }>
        <strong dir="auto">{saved.draft.title}</strong>
        <Stamp entry={saved} c={c} locale={locale} />
        <p>{c.manageHint}</p>
      </Popup>;
    case "remove":
      return saved && <Popup {...popup} {...feedback(props)} heading={c.remove} positive={{
        label: busy ? c.working : c.remove, danger: true, onClick: () => store.run({ kind: "remove" }),
      }}>
        <strong dir="auto">{saved.draft.title}</strong>
        <Stamp entry={saved} c={c} locale={locale} />
        <p>{c.removeHint}</p>
      </Popup>;
    case "lock":
    case "reopen":
      return <Popup {...popup} heading={c[prompt]}
        positive={{ label: c[prompt], onClick: store.reopen, danger: state.modified }}>
        <p>{c.leave}</p>
      </Popup>;
    default:
      return null;
  }
}

function Editor(props: Props) {
  const { c, m, store } = props;
  const { session, temporary } = store;
  const saved = session.view?.saved;
  const state = useFileCollection(m.untitled, saved?.draft);
  const back = temporary || session.blocked;
  const status = back ? <button data-testid="files-reopen" onClick={() => {
    if (state.items.length || session.blocked) store.ask("reopen");
    else store.reopen();
  }}>{c.reopen}</button> : saved && <div className="local-status">
    <span data-testid="files-saved" data-revision={saved.revision} aria-live="polite">
      {state.modified ? c.dirty : c.saved.replace("{n}", String(saved.revision))}
    </span>
    <button data-testid="files-lock" onClick={() => store.ask("lock")}>{c.lock}</button>
    <button className="quiet" data-testid="files-manage" onClick={() => store.ask("manage")}>{c.manage}</button>
  </div>;
  const actions = !temporary && <button className="primary" data-testid="files-persist"
    disabled={!!session.blocked || state.invalid === "invalid" || (!!saved && !state.modified)}
    onClick={() => store.ask(saved ? "save" : "create")}>
    <WorkspaceIcon name="device" size={18} />{c.persist}
  </button>;

  return <>
    {session.blocked && <div className="local-alert"><Problem store={store} c={c} /></div>}
    <Shelf state={state} m={m} locale={props.locale} tip={temporary ? m.temporary : c.scope} actions={actions} status={status}
      paused={!!store.prompt || store.busy} />
    <Controls key={store.prompt} state={state} {...props} />
  </>;
}

function Recovery(props: Props) {
  const { store, c, m, locale } = props;
  const { session, busy, prompt } = store;
  const { saved, pending } = session.view!;
  const pick = prompt === "use" ? pending : prompt === "keep" ? saved : null;
  function detail(entry: Revision, key: "previous" | "candidate", choice: "use" | "keep") {
    return <section className="recovery-copy" data-testid={"files-" + key}>
      <h2>{c[key]}</h2>
      <strong dir="auto">{entry.draft.title}</strong>
      <small>#{entry.revision} · {new Date(entry.savedAt).toLocaleString(locale)}</small>
      <Review items={entry.draft.entries} compare={c.fingerprint} hideCovers={false} m={m} />
      <button data-testid={"files-" + choice} disabled={busy || !!session.blocked}
        onClick={() => store.ask(choice)}>{c[choice]}</button>
    </section>;
  }
  return <main>
    <div className="library-head"><h1>{m.app}</h1>
      <button data-testid="files-lock" onClick={store.reopen} disabled={busy}>{c.lock}</button>
    </div>
    <p>{c.pending}</p>
    {!prompt && <Problem c={c} store={store} />}
    <div className="recovery-copies">
      {saved && detail(saved, "previous", "keep")}
      {pending && detail(pending, "candidate", "use")}
    </div>
    {pick && (prompt === "use" || prompt === "keep") &&
      <Popup {...feedback(props)} heading={c[prompt]} onCancel={() => store.ask()} cancelText={m.cancel} positive={{
        label: busy ? c.working : c[prompt],
        onClick: () => store.run({ kind: "resolve", choice: prompt === "use" ? "use-pending" : "keep-saved" }),
      }}>
        <strong dir="auto">{pick.draft.title} · #{pick.revision}</strong>
        <p>{c.decide}</p>
      </Popup>}
  </main>;
}

export default function StoredFiles(props: LibraryProps) {
  const store = useCollectionStore();
  const c = collectionMessages[props.locale];
  const common = { ...props, store, c };
  if (store.temporary || store.session.stage === "editing") return <Editor {...common} key={store.generation} />;
  if (store.session.stage === "checking") return <main><span role="status">{c.working}</span></main>;
  if (store.session.stage === "recovery") return <Recovery {...common} />;
  return <Unlock {...common} />;
}
