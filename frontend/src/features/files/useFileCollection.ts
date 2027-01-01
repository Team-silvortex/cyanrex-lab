import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  addOriginals, checkName, estimateSnapshot, linkOriginal, MAX_SNAPSHOT_BYTES, openSnapshot, pendingBytes,
  prepareSnapshot, renameEntry, validCollectionTitle, type Item, type Progress, type Snapshot,
} from "./snapshot";
import { requestDownload } from "../personal/requestDownload";
import type { CollectionDraft } from "./collection";
import { initialShelf, reduceShelf, shelfModified } from "./shelfState";
import { imagePreview, makeCover, previewKind, readExcerpt } from "./preview";
import { createOperation, failureCode, type FileFailure } from "./operation";

type Sheet =
  | { kind: "replace"; incoming: Snapshot }
  | { kind: "link"; file: File }
  | { kind: "view"; image?: string; text?: string; partial?: boolean; reviewText?: boolean }
  | { kind: "prepared"; snapshot: File; shareable: boolean; selected: Item[] }
  | { kind: "copy"; file: File }
  | { kind: "organize"; original: readonly Item[] } | { kind: "edit" } | { kind: "remove" } | { kind: "review" } | { kind: "save" };
type Work = { done: number; total: number; stopping?: boolean; sharing?: boolean };
type Notice = "requested" | "snapshotRequested" | "handedOff";
export type Collection = ReturnType<typeof useFileCollection>;

function allowShare(snapshot: File) {
  try { return !!navigator.share && navigator.canShare?.({ files: [snapshot] }) === true; }
  catch { return false; }
}

export function useFileCollection(initialTitle: string, saved?: CollectionDraft) {
  const [shelf, dispatch] = useReducer(reduceShelf, { initialTitle, saved }, initialShelf);
  const { title, titleGeneration, items, index, pickerGeneration } = shelf;
  const [dialog, setDialog] = useState<Sheet>();
  const [failure, setFailure] = useState<{ code: FileFailure; source?: string }>();
  const [notice, setNotice] = useState<Notice>();
  const [work, setWork] = useState<Work>();
  const [jobs] = useState(createOperation);
  const mounted = useRef(true);
  const active = items[index];
  const normalized = title.trim();
  const titleError = !normalized ? "missingTitle" as const :
    !validCollectionTitle(normalized) ? "invalidTitle" as const : undefined;
  const modified = shelfModified(shelf, saved);
  const { size, invalid } = useMemo<{ size: number; invalid?: FileFailure }>(() => {
    if (!items.length) return { size: 0 };
    try {
      const size = estimateSnapshot(normalized, items);
      return { size, invalid: size > MAX_SNAPSHOT_BYTES ? "budget" : undefined };
    } catch { return { size: 0, invalid: "invalid" }; }
  }, [normalized, items]);

  useEffect(() => {
    mounted.current = true;
    const leave = () => {
      jobs.cancel();
      dispatch({ type: "retirePickers" });
      setDialog(undefined);
      setNotice(undefined);
      setFailure(undefined);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      mounted.current = false;
      jobs.cancel();
      window.removeEventListener("pagehide", leave);
    };
  }, [jobs]);

  useEffect(() => {
    if (!modified) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [modified]);

  function clear() {
    setNotice(undefined);
    setFailure(undefined);
  }

  function show(sheet?: Sheet) {
    if (jobs.busy() || (sheet && dialog)) return;
    clear();
    if (sheet?.kind === "link") {
      try { checkName(sheet.file.name); }
      catch { setFailure({ code: "invalid" }); return; }
    }
    setDialog(sheet);
  }

  function cancel() {
    if (!jobs.busy()) return show();
    jobs.cancel();
    setWork(current => current && { ...current, stopping: true });
  }

  // A separately chosen cover or replacement must not detach the current original.
  function original(file: File) {
    return { source: () => active?.file === file ? active : undefined };
  }

  function start<T>(
    total: number,
    read: (signal: AbortSignal, progress: Progress) => Promise<T>,
    publish: (result: T) => void,
    { sharing, source }: { sharing?: boolean; source?: () => Item | undefined } = {},
  ) {
    if (jobs.busy()) return;
    clear();
    setDialog(undefined);
    setWork({ total, done: 0, sharing });
    let nextUpdate = 0;
    const progress = (done: number) => {
      const now = performance.now();
      if (now < nextUpdate && done !== total) return;
      nextUpdate = now + 100;
      setWork({ done, total });
    };
    void jobs.run(read, publish, code => {
      const item = (code === "mismatch" || code === "read") ? source?.() : undefined;
      if (item) dispatch({ type: "unreadable", item });
      setFailure({ code, source: item?.name });
    }, progress).then(() => {
      if (mounted.current) setWork(undefined);
    });
  }

  function load(doc: Snapshot) {
    dispatch({ type: "load", snapshot: doc });
    setDialog(undefined);
  }

  function add(files: File[]) {
    if (!files.length || jobs.busy() || dialog) return;
    clear();
    try {
      dispatch({ type: "add", items: addOriginals(items, files), initialTitle });
    } catch (err) { setFailure({ code: failureCode(err) }); }
  }

  function open(file: File) {
    if (dialog) return;
    start(0, signal => openSnapshot(file, signal), incoming => {
      if (items.length) setDialog({ kind: "replace", incoming });
      else load(incoming);
    });
  }

  function move(step: -1 | 1) {
    if (jobs.busy() || dialog || !items[index + step]) return;
    clear();
    dispatch({ type: "move", step });
  }

  function organize(ordered: readonly Item[], signal: AbortSignal) {
    signal.throwIfAborted();
    if (!mounted.current || jobs.busy() || dialog?.kind !== "organize") throw new Error("localReview.stale");
    dispatch({ type: "organize", expected: items, ordered, index, generation: pickerGeneration });
  }

  function edit(name: string, note: string) {
    try {
      const updated = { ...renameEntry(active, name.trim()), note };
      estimateSnapshot("title", [updated]);
      dispatch({ type: "edit", item: updated });
      show();
    } catch (err) { setFailure({ code: failureCode(err) }); }
  }

  function remove() {
    dispatch({ type: "remove", initialTitle });
    show();
  }

  function verify() {
    const file = dialog?.kind === "link" ? dialog.file : active.file;
    if (!file || (dialog?.kind !== "link" && dialog?.kind !== "save")) return;
    start(file.size, (signal, progress) => linkOriginal(active, file, signal, progress), verified => {
      dispatch({ type: "link", item: verified });
      if (dialog.kind === "save") setDialog({ kind: "copy", file });
    }, original(file));
  }

  function prepare(selected: Item[]) {
    if (jobs.busy()) return;
    dispatch({ type: "preparing", selected });
    // Only the operation owner can publish a failure, after cancellation checks.
    let failed: Item | undefined;
    start(pendingBytes(selected), (signal, progress) =>
      prepareSnapshot(normalized, selected, signal, progress, item => { failed = item; }), ready => {
      const snapshot = new File([ready.data], "collection.cyanrex", { type: "application/octet-stream" });
      dispatch({ type: "prepared", selected, verified: ready.entries });
      setDialog({ kind: "prepared", snapshot, shareable: allowShare(snapshot), selected: ready.entries });
    }, { source: () => failed });
  }

  function save() {
    if (jobs.busy() || (dialog?.kind !== "prepared" && dialog?.kind !== "copy")) return;
    try {
      requestDownload(dialog.kind === "prepared" ? dialog.snapshot : dialog.file);
      setDialog(undefined);
      setNotice(dialog.kind === "prepared" ? "snapshotRequested" : "requested");
    } catch { setFailure({ code: "download" }); }
  }

  function share() {
    if (dialog?.kind !== "prepared" || !dialog.shareable) return;
    start(0, async () => {
      try {
        await navigator.share({ files: [dialog.snapshot] });
        return true;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return false;
        throw new Error("download");
      }
    }, sent => {
      if (sent) setNotice("handedOff");
      else setDialog(dialog);
    }, { sharing: true });
  }

  function preview(mode: "read" | "review" = "read") {
    const file = active.file;
    if (!file || dialog) return;
    if (previewKind(file) === "text") {
      start(0, signal => readExcerpt(file, signal), result => setDialog({ kind: "view", reviewText: mode === "review", ...result }), original(file));
    } else if (mode === "read" && previewKind(file) === "image") {
      start(0, signal => imagePreview(file, signal), image => setDialog({ kind: "view", image }), original(file));
    }
  }

  function cover(file: File) {
    if (dialog) return;
    start(0, signal => makeCover(file, signal), raster => {
      dispatch({ type: "edit", item: { ...active, cover: raster } });
    }, original(file));
  }

  return {
    title, titleError, titleGeneration, items, index, pickerGeneration, active, dialog, notice, work, invalid, size, modified,
    previousOrder: shelf.previousOrder, exportSelection: shelf.exportSelection, error: failure?.code, failedSource: failure?.source,
    select(index: number) { clear(); dispatch({ type: "select", index }); },
    rename(title: string) { clear(); dispatch({ type: "rename", title }); },
    add, open, move, organize, show, cancel, load, edit, remove, verify, prepare, save, share, preview, cover,
    removeCover() { clear(); dispatch({ type: "edit", item: { ...active, cover: undefined } }); },
    unlink() { clear(); dispatch({ type: "link", item: { ...active, file: undefined } }); },
  };
}
