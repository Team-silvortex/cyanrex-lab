import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  addOriginals, checkName, estimateSnapshot, linkOriginal, MAX_SNAPSHOT_BYTES, openSnapshot, pendingBytes,
  prepareSnapshot, renameEntry, type Item, type Progress, type Snapshot,
} from "./snapshot";
import type { CollectionDraft } from "./collection";
import { imagePreview, makeCover, previewKind, readExcerpt } from "./preview";
import { createOperation, failureCode, type FileFailure } from "./operation";

type Sheet =
  | { kind: "replace"; incoming: Snapshot }
  | { kind: "link"; file: File }
  | { kind: "view"; image?: string; text?: string; partial?: boolean }
  | { kind: "prepared"; snapshot: File; shareable: boolean; selected: Item[] }
  | { kind: "copy"; file: File }
  | { kind: "edit" } | { kind: "remove" } | { kind: "review" } | { kind: "save" };
type Work = { done: number; total: number; stopping?: boolean; sharing?: boolean };
type Notice = "requested" | "snapshotRequested" | "handedOff";
export type Collection = ReturnType<typeof useFileCollection>;

function allowShare(snapshot: File) {
  try { return !!navigator.share && navigator.canShare?.({ files: [snapshot] }) === true; }
  catch { return false; }
}

function requestDownload(file: File) {
  // No sender-supplied path, URL, filename or MIME type can initiate a download.
  const url = URL.createObjectURL(file.slice(0, file.size, "application/octet-stream"));
  try {
    const link = document.createElement("a");
    link.download = file.name;
    link.href = url;
    link.rel = "noopener";
    link.click();
  } finally {
    // Give the browser time to take ownership of the Blob. It provides no "saved to disk" event.
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

export function useFileCollection(initialTitle: string, saved?: CollectionDraft) {
  const [title, setTitle] = useState(saved?.title ?? initialTitle);
  const [titleGeneration, setTitleGeneration] = useState(0);
  const [items, setItems] = useState<Item[]>(() => Array.from(saved?.entries ?? []));
  const [index, setIndex] = useState(0);
  const [pickerGeneration, retirePickers] = useReducer((n: number) => n + 1, 0);
  function selectIndex(position: number) {
    // The same index can refer to another file after removal or shelf replacement.
    setIndex(position);
    retirePickers();
  }
  const [dialog, setDialog] = useState<Sheet>();
  const [error, setError] = useState<FileFailure>();
  const [notice, setNotice] = useState<Notice>();
  const [work, setWork] = useState<Work>();
  const [jobs] = useState(createOperation);
  const [dirty, setDirty] = useState(false);
  const mounted = useRef(true);
  const active = items[index];
  const normalized = title.trim();
  // A download request cannot confirm a local save. Live File links are never durable.
  const modified = saved ? normalized !== saved.title || items.length !== saved.entries.length ||
    items.some((item, i) => {
      const prior = saved.entries[i];
      return prior.name !== item.name || prior.bytes !== item.bytes || prior.note !== item.note ||
        prior.cover !== item.cover || prior.chunksSha256 !== item.chunksSha256;
    }) : dirty;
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
      retirePickers();
      setDialog(undefined);
      setNotice(undefined);
      setError(undefined);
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
    setError(undefined);
  }

  function show(sheet?: Sheet) {
    if (jobs.busy()) return;
    clear();
    if (sheet?.kind === "link") {
      try { checkName(sheet.file.name); }
      catch { setError("invalid"); return; }
    }
    setDialog(sheet);
  }

  function cancel() {
    if (!jobs.busy()) return show();
    jobs.cancel();
    setWork(current => current && { ...current, stopping: true });
  }

  function start<T>(
    total: number,
    read: (signal: AbortSignal, progress: Progress) => Promise<T>,
    publish: (result: T) => void,
    { sharing, source }: { sharing?: boolean; source?: File } = {},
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
      // An inaccessible verified source must stop looking usable. A separate cover failure
      // must never displace the actual original or drop its pinned reference.
      if (source && active?.file === source && active.chunksSha256 && (code === "mismatch" || code === "read")) {
        replace({ ...active, file: undefined }, false);
      }
      setError(code);
    }, progress).then(() => {
      if (mounted.current) setWork(undefined);
    });
  }

  function replace(value: Item, changed = true) {
    setItems(items.map((item, i) => i === index ? value : item));
    if (changed) setDirty(true);
  }

  function load(doc: Snapshot) {
    // A matching display title must not carry the previous shelf's native undo stack.
    setTitleGeneration(value => value + 1);
    setItems(doc.entries);
    setTitle(doc.title);
    setDirty(false);
    selectIndex(0);
    setDialog(undefined);
  }

  function add(files: File[]) {
    if (!files.length || jobs.busy() || dialog) return;
    clear();
    try {
      setItems(addOriginals(items, files));
      if (!items.length) setTitle(initialTitle);
      selectIndex(items.length);
      setDirty(true);
    } catch (err) { setError(failureCode(err)); }
  }

  function open(file: File) {
    if (dialog) return;
    start(0, signal => openSnapshot(file, signal), incoming => {
      if (items.length) setDialog({ kind: "replace", incoming });
      else load(incoming);
    });
  }

  function move(step: -1 | 1) {
    const position = index + step;
    if (jobs.busy() || dialog || !items[position]) return;
    clear();
    const next = items.slice();
    next[index] = next[position];
    next[position] = active;
    setItems(next);
    selectIndex(position);
    setDirty(true);
  }

  function edit(name: string, note: string) {
    try {
      const updated = { ...renameEntry(active, name.trim()), note };
      estimateSnapshot("title", [updated]);
      replace(updated);
      show();
    } catch (err) { setError(failureCode(err)); }
  }

  function remove() {
    const next = items.filter((_, i) => i !== index);
    selectIndex(Math.max(0, Math.min(index, next.length - 1)));
    setItems(next);
    setDirty(next.length > 0);
    if (!next.length) setTitle(initialTitle);
    show();
  }

  function verify() {
    const file = dialog?.kind === "link" ? dialog.file : active.file;
    if (!file || (dialog?.kind !== "link" && dialog?.kind !== "save")) return;
    start(file.size, (signal, progress) => linkOriginal(active, file, signal, progress), verified => {
      replace(verified, false);
      if (dialog.kind === "save") setDialog({ kind: "copy", file });
    }, { source: file });
  }

  function prepare(selected: Item[]) {
    start(pendingBytes(selected), (signal, progress) => prepareSnapshot(normalized, selected, signal, progress), ready => {
      const snapshot = new File([ready.data], "collection.cyanrex", { type: "application/octet-stream" });
      const verified = new Map(selected.map((item, i) => [item, ready.entries[i]]));
      setItems(items.map(item => verified.get(item) ?? item));
      setTitle(normalized);
      setDialog({ kind: "prepared", snapshot, shareable: allowShare(snapshot), selected: ready.entries });
    });
  }

  function save() {
    if (jobs.busy() || (dialog?.kind !== "prepared" && dialog?.kind !== "copy")) return;
    try {
      requestDownload(dialog.kind === "prepared" ? dialog.snapshot : dialog.file);
      setDialog(undefined);
      setNotice(dialog.kind === "prepared" ? "snapshotRequested" : "requested");
    } catch { setError("download"); }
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

  function preview() {
    const file = active.file;
    if (!file || dialog) return;
    if (previewKind(file) === "text") {
      start(0, signal => readExcerpt(file, signal), result => setDialog({ kind: "view", ...result }), { source: file });
    } else if (previewKind(file) === "image") {
      start(0, signal => imagePreview(file, signal), image => setDialog({ kind: "view", image }), { source: file });
    }
  }

  function cover(file: File) {
    if (dialog) return;
    start(0, signal => makeCover(file, signal), raster => replace({ ...active, cover: raster }), { source: file });
  }

  return {
    title, titleGeneration, items, index, pickerGeneration, active, dialog, error, notice, work, invalid, size, modified,
    select(position: number) { clear(); selectIndex(position); },
    rename(text: string) { clear(); setTitle(text); setDirty(true); },
    add, open, move, show, cancel, load, edit, remove, verify, prepare, save, share, preview, cover,
    removeCover() { clear(); replace({ ...active, cover: undefined }); },
    unlink() { clear(); replace({ ...active, file: undefined }, false); },
  };
}
