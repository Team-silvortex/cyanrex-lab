import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { localLeseMessages } from "../../i18n/locales/localLese";
import type { Locale } from "../../i18n/localeRegistry";
import { runLocalAction } from "../lese/localActions";
import type { Receipt } from "../lese/reviewedAction";
import { runFailure, useLocalRun } from "../lese/useLocalRun";
import { loadFileModule } from "./fileModule";
import { bytes, Popup } from "./FileParts";
import { fileGroup, orderedItems, sameOrder, type OrganizeMode } from "./organize";
import type { Item } from "./snapshot";
import type { Collection } from "./useFileCollection";

type Props = {
  state: Collection; locale: Locale; list: RefObject<HTMLOListElement | null>; close: string;
};
type Stage = "ready" | "running" | "verifying" | "verified" | "restored" | "stopped" | "retained" | "failed";
const modes = ["type", "name", "size"] as const;

function matchesRows(list: HTMLOListElement | null, items: readonly Item[], active: Item, original: readonly Item[]) {
  if (!list?.isConnected || list.children.length !== items.length) return false;
  return items.every((item, i) => {
    const row = list.children[i].querySelector("button");
    return row?.dataset.orderId === String(original.indexOf(item)) && row.getAttribute("aria-pressed") === String(item === active)
      && row.querySelector(".row-info > bdi")?.textContent === item.name;
  });
}

export default function OrganizeDialog({ state, locale, list, close }: Props) {
  const m = localLeseMessages[locale];
  const [from, setFrom] = useState(state);
  const [mode, setMode] = useState<OrganizeMode>("type");
  const [restore, setRestore] = useState<readonly Item[]>();
  const [stage, setStage] = useState<Stage>("ready");
  const [message, setMessage] = useState("");
  const [report, setReport] = useState<Receipt<"organize_files">>();
  const live = useRef(state);
  const preview = useRef<HTMLOListElement>(null);
  const continuing = useRef(false);
  const select = useRef<HTMLSelectElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const run = useLocalRun(state.cancel);
  useLayoutEffect(() => { live.current = state; });
  const ordered = useMemo(() => restore ?? orderedItems(from.items, mode, locale), [restore, from.items, mode, locale]);
  const positions = useMemo(() => new Map(from.items.map((item, i) => [item, i + 1])), [from.items]);
  const running = stage === "running" || stage === "verifying";
  const done = stage === "verified" || stage === "restored" || stage === "retained";
  const unchanged = sameOrder(from.items, ordered);
  const moved = () => !sameOrder(live.current.items, from.items);
  function label(item: Item) {
    const exact = item.bytes >= 1024 && (mode === "size" || from.items.some(other => other !== item && other.name === item.name));
    return m[fileGroup(item.name)] + " · " + bytes(item.bytes) + (exact ? " (" + item.bytes + " B)" : "")
      + " · " + m.originalPosition + " " + positions.get(item) + (item === from.active ? " · " + m.selected : "");
  }

  function next(undo: boolean) {
    continuing.current = !undo;
    setRestore(undo ? state.previousOrder : undefined);
    setFrom(state);
    setStage("ready"); setMessage(""); setReport(undefined);
  }
  function stop() {
    if (!run.active()) return state.cancel();
    run.retire();
    setStage(moved() ? "retained" : "stopped");
  }
  useLayoutEffect(() => {
    if (stage === "ready" && continuing.current) {
      continuing.current = false;
      select.current?.focus();
    } else if (stage === "ready" && restore) {
      preview.current?.focus({ preventScroll: true });
      status.current?.scrollIntoView({ block: "start" });
    } else if (done || stage === "stopped" || stage === "failed") {
      status.current?.focus({ preventScroll: true });
      status.current?.scrollIntoView({ block: done ? "start" : "nearest" });
    }
  }, [stage, done, restore]);

  async function confirm(event: MouseEvent) {
    if (!event.nativeEvent.isTrusted || running || done || unchanged) return;
    const signal = run.begin();
    if (!signal) return;
    const plan = preview.current, shelf = list.current;
    const original = from.dialog?.kind === "organize" ? from.dialog.original : undefined;
    setStage("running"); setMessage("");
    try {
      const result = await runLocalAction("organize_files", signal, loadFileModule, {
        surfaceMatches(applied) {
          return !signal.aborted && !!plan?.isConnected && preview.current === plan && shelf === list.current
            && !!plan.closest("dialog[open]") && (restore !== undefined || select.current?.value === mode)
            && plan.children.length === ordered.length && ordered.every((item, i) => {
              const row = plan.children[i];
              return row.querySelector("bdi")?.textContent === item.name
                && row.querySelector("small")?.textContent === label(item);
            }) && !!original && matchesRows(shelf, applied ? ordered : from.items, from.active, original);
        },
        modelMatches(applied) {
          const now = live.current;
          return !signal.aborted && now.dialog === from.dialog && !now.work && from.title === now.title
            && now.active === from.active && now.exportSelection === from.exportSelection
            && now.pickerGeneration === from.pickerGeneration + Number(applied)
            && (applied ? sameOrder(now.items, ordered) : now.items === from.items);
        },
        apply() {
          flushSync(() => { from.organize(ordered, signal); setStage("verifying"); });
        },
      });
      if (signal.aborted) return;
      setReport(result);
      setStage(restore ? "restored" : "verified");
    } catch (error) {
      if (signal.aborted) return;
      setMessage(m[runFailure(error)]);
      setStage(moved() ? "retained" : "failed");
    } finally { if (!signal.aborted) run.retire(); }
  }

  const summary = stage === "ready" ? (unchanged ? m.unchanged : m.preview)
    : stage === "failed" ? message : stage === "running" ? m.busy : stage === "verified" ? m.organized : m[stage];
  return <Popup heading={m.organize} reading cancelText={running ? m.stop : done ? close : m.cancel} onCancel={stop}
    controls={<>
      {!running && !restore && state.previousOrder && <button type="button" data-testid="files-order-undo"
        onClick={() => next(true)}>{m.undo}</button>}
      {done ? <button type="button" data-testid="files-order-next" onClick={() => next(false)}>{m.next}</button>
        : <button className="primary" type="button" data-testid="files-order-confirm" disabled={running || unchanged}
          onClick={confirm}>{restore ? m.confirmUndo : m.confirm}</button>}
    </>}>
    {!restore && !done && <label>{m.orderBy}
      <select ref={select} data-testid="files-order-mode" value={mode} disabled={running || done}
        onChange={event => {
          const value = modes.find(option => option === event.currentTarget.value);
          if (!run.active() && !done && value) { setMode(value); setStage("ready"); }
        }}>{modes.map(option => <option key={option} value={option}>{m[option]}</option>)}</select>
    </label>}
    {!done && <small>{m.localOnly}</small>}
    <p role="status" tabIndex={-1} ref={status} className="order-summary" data-testid="files-order-status" data-state={stage}>
      {done && !restore ? m[mode] + " · " : restore && !done ? m.undo + " · " : ""}{summary}
    </p>
    <ol ref={preview} className="order-preview" tabIndex={-1} aria-label={restore ? m.undo : m.after}
      data-testid="files-order-preview">
      {ordered.map((item, i) => <li key={i} aria-current={item === from.active || undefined}>
        <bdi>{item.name}</bdi><small>{label(item)}</small>
      </li>)}
    </ol>
    {!restore && mode === "type" && <small>{m.organizeHint}</small>}
    {report && <details className="local-run-report"><summary>{m.report}</summary>
      <pre data-testid="files-order-report">{JSON.stringify(report, null, 2)}</pre>
    </details>}
  </Popup>;
}
