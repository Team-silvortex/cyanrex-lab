import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmedAction } from "../../components/useConfirmedAction";
import { downloadLocalJson } from "../../utils/downloadLocalJson";
import { safeEditorFilename } from "../editor/document";
import { useDraftWarning } from "../editor/useDraftWarning";
import { importTextFiles, preflightTextFiles } from "./textFileImport";
import {
  canExportTaskPayload, exportTaskPayload, prepareTaskPayload, taskPayloadExample, TASK_PAYLOAD_ADAPTERS,
  type PayloadDownload,
} from "./taskPayloadAdapters";
import { prepareTextPluginDraft } from "./taskTextPlugin";
import type { PayloadSource } from "./taskPluginAccess";
import { useTaskPlugins } from "./useTaskPlugins";
import { appendTextResult } from "./textJob";
import { useTextJob } from "./useTextJob";
import { useBodyRevision } from "./useBodyRevision";
import { useReviewedDraftRun } from "./useReviewedDraftRun";
import { assemblyReview } from "./assemblyReview";
import { readPayloadFile } from "./readPayloadFile";
import {
  addPayloadItem, createTaskDraft, createTextPayloadItem, MAX_TASK_DRAFT_BYTES, MAX_TASK_PAYLOAD_ITEMS,
  parseTaskDraft, removePayloadItem, serializeTaskDraft, updatePayloadItem, updateTaskTitle,
  type TaskDraft, type TextPayloadItem,
} from "./taskDraft";

const errorKeys = new Set(["taskDraft.invalid", "taskDraft.stale", "taskDraft.tooLarge", "taskDraft.tooMany", "taskDraft.readFailed"]);
const errorKey = (error: unknown) => error instanceof Error && errorKeys.has(error.message)
  ? error.message : "taskDraft.failed";
const localItemId = () => `text-${Array.from(crypto.getRandomValues(new Uint32Array(4)),
  part => part.toString(16).padStart(8, "0")).join("")}`;

/** Local draft lifecycle only, not persistence, server authority or shared task state. */
export function useTaskDraftController(t: (key: string, vars?: Record<string, string | number>) => string) {
  const [draft, setDraft] = useState<TaskDraft>(createTaskDraft);
  const draftRef = useRef(draft);
  const revision = useRef(0);
  const generationRef = useRef(0);
  const [generation, setGeneration] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const selectionRef = useRef(0);
  const selection = selectionRef.current;
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<string | { key: "taskDraft.payloadTooLarge"; max: number }>("");
  const mounted = useRef(true);
  const safety = useConfirmedAction();
  const { controls: plugins, permit, reset: resetPlugins } = useTaskPlugins(safety, t);
  const selected = draft.payload.find(item => item.id === selectedId);
  useDraftWarning(dirty, t("taskDraft.leaveConfirm"));
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; revision.current++; };
  }, []);

  const choose = useCallback((id: string | null) => {
    if (selectedRef.current !== id) selectionRef.current++;
    selectedRef.current = id; setSelectedId(id);
  }, []);
  const commit = useCallback((next: TaskDraft, replace = false, empty = false) => {
    // Update authority refs before scheduling renders, including title-only edits.
    draftRef.current = next;
    revision.current++;
    if (replace) {
      generationRef.current++;
      resetPlugins();
      setGeneration(generationRef.current);
      choose(next.payload[0]?.id ?? null);
    }
    setDraft(next); setDirty(!empty); setNotice("");
  }, [choose, resetPlugins]);
  const checkReviewed = (expected: number, signal: AbortSignal) => {
    if (!mounted.current || signal.aborted || revision.current !== expected) throw new Error(t("taskDraft.stale"));
  };
  const changeTitle = useCallback((title: string) => {
    if (!mounted.current || safety.isBusy()) return false;
    try { commit(updateTaskTitle(draftRef.current, title)); return true; }
    catch (error) { setNotice(errorKey(error)); return false; }
  }, [commit, safety.isBusy]);
  const addText = useCallback(() => {
    if (!mounted.current || safety.isBusy()) return false;
    try {
      const item = createTextPayloadItem(localItemId());
      commit(addPayloadItem(draftRef.current, item)); choose(item.id);
      return true;
    } catch (error) { setNotice(errorKey(error)); return false; }
  }, [choose, commit, safety.isBusy]);
  // A grant captures one generation. Read the synchronous model ref even
  // when React has not yet re-rendered a replacement or an intervening edit.
  const readGrantedDraft = useCallback(() => {
    if (!mounted.current || generation !== generationRef.current || safety.isBusy()) throw new Error("taskDraft.stale");
    return draftRef.current;
  }, [generation, safety.isBusy]);
  const changeItem = useCallback((id: string, ownerGeneration: number, expectedRevision: number,
    patch: Partial<Pick<TextPayloadItem, "filename" | "language" | "text">>) => {
    if (!mounted.current || safety.isBusy() || generationRef.current !== ownerGeneration || selectedRef.current !== id) {
      throw new Error("taskDraft.stale");
    }
    try { commit(updatePayloadItem(draftRef.current, id, expectedRevision, patch)); }
    catch (error) {
      const key = errorKey(error); setNotice(key);
      // The controlled editor must restore its accepted value and surface the failure.
      throw new Error(key);
    }
  }, [commit, safety.isBusy]);
  const removeText = () => {
    if (!mounted.current || safety.isBusy()) return;
    const target = draftRef.current.payload.find(item => item.id === selectedRef.current);
    if (!target) return;
    const expected = revision.current;
    safety.request({ action: t("taskDraft.remove"), description: t("taskDraft.removeConfirm"),
      targets: [target.filename], details: [{ label: t("taskDraft.taskTitle"), value: draftRef.current.title || t("taskDraft.untitled") }],
    }, signal => {
      checkReviewed(expected, signal);
      let next: TaskDraft;
      try { next = removePayloadItem(draftRef.current, target.id, target.revision); }
      catch (error) { throw new Error(t(errorKey(error))); }
      commit(next); choose(next.payload[0]?.id ?? null);
    });
  };
  const reset = () => {
    if (!mounted.current || safety.isBusy()) return;
    const expected = revision.current;
    safety.request({ action: t("taskDraft.reset"), description: t("taskDraft.resetConfirm"),
      targets: [draftRef.current.title || t("taskDraft.untitled")],
      details: [{ label: t("taskDraft.payload"), value: t("taskDraft.payloadCount", { count: draftRef.current.payload.length, max: MAX_TASK_PAYLOAD_ITEMS }) }],
    }, signal => { checkReviewed(expected, signal); commit(createTaskDraft(), true, true); });
  };
  const importDraft = (file: File | undefined) => {
    if (!file || !mounted.current || safety.isBusy()) return;
    if (file.size > MAX_TASK_DRAFT_BYTES) { setNotice("taskDraft.tooLarge"); return; }
    const expected = revision.current;
    safety.request({ action: t("taskDraft.import"), description: t("taskDraft.importConfirm"),
      targets: [draftRef.current.title || t("taskDraft.untitled"), safeEditorFilename(file.name)],
      details: [{ label: t("taskDraft.fileSize"), value: t("taskDraft.bytes", { count: file.size }) }],
    }, async signal => {
      checkReviewed(expected, signal);
      let bytes: Uint8Array;
      try { bytes = new Uint8Array(await file.arrayBuffer()); }
      catch { throw new Error(t("taskDraft.readFailed")); }
      checkReviewed(expected, signal);
      let next: TaskDraft;
      try { next = parseTaskDraft(bytes); }
      catch (error) { throw new Error(t(errorKey(error))); }
      checkReviewed(expected, signal);
      commit(next, true);
    });
  };
  const importFiles = (selection: readonly File[]) => {
    if (!selection.length || !mounted.current || safety.isBusy()) return;
    const files = Object.freeze([...selection]);
    const expected = revision.current, currentDraft = draftRef.current;
    let reviewed;
    try { reviewed = preflightTextFiles(currentDraft, files); }
    catch (error) { setNotice(errorKey(error)); return; }
    safety.request({ action: t("taskDraft.importFiles"), description: t("taskDraft.importFilesConfirm"),
      targets: reviewed.map(file => file.name), dangerous: false,
      details: [
        { label: t("taskDraft.taskTitle"), value: currentDraft.title || t("taskDraft.untitled") },
        { label: t("taskDraft.selectedFiles"), value: String(reviewed.length) },
        { label: t("taskDraft.payload"), value: t("taskDraft.payloadCount", { count: currentDraft.payload.length + reviewed.length, max: MAX_TASK_PAYLOAD_ITEMS }) },
        { label: t("taskDraft.fileSize"), value: t("taskDraft.bytes", { count: reviewed.reduce((sum, file) => sum + file.size, 0) }) },
      ],
    }, async signal => {
      checkReviewed(expected, signal);
      let next: TaskDraft;
      try { next = await importTextFiles(currentDraft, files, localItemId, signal, () => checkReviewed(expected, signal)); }
      catch (error) {
        const key = errorKey(error);
        throw new Error(t(key === "taskDraft.readFailed" ? "taskDraft.importReadFailed" : key));
      }
      checkReviewed(expected, signal);
      commit(next);
      if (!selectedRef.current) choose(next.payload[currentDraft.payload.length]?.id ?? null);
      setNotice("taskDraft.filesAdded");
    });
  };
  const exportDraft = () => {
    if (!mounted.current || safety.isBusy()) return;
    try {
      // Serialization validates the expanded JSON size before creating a download.
      const text = serializeTaskDraft(draftRef.current);
      downloadLocalJson("cyanrex-task-draft.json", text);
      setNotice("taskDraft.downloadStarted");
    } catch (error) { setNotice(errorKey(error)); }
  };
  const downloadFor: PayloadDownload = adapter => {
    if (!canExportTaskPayload(adapter, draft)) return;
    return () => {
      if (!mounted.current || generation !== generationRef.current || safety.isBusy()) return;
      const expected = revision.current;
      setNotice("");
      try {
        const snapshot = exportTaskPayload(adapter, draftRef.current);
        safety.request({
          action: t("taskDraft.payloadDownload"), description: t("taskDraft.payloadDownloadNote"), dangerous: false,
          details: [{ label: t("taskDraft.taskTitle"), value: snapshot.draft.title },
            { label: t("taskDraft.payloadFormat"), value: adapter.name + " v" + adapter.version }],
          textPreviews: snapshot.draft.payload.map(item => ({ label: item.filename, text: item.text })),
        }, signal => {
          checkReviewed(expected, signal);
          downloadLocalJson(snapshot.filename, snapshot.json);
          setNotice("taskDraft.downloadStarted");
        });
      } catch { setNotice("taskDraft.payloadExportInvalid"); }
    };
  };
  const importPayload = async (source: PayloadSource, file: File | "example", reading: AbortSignal) => {
    if (!mounted.current || generation !== generationRef.current || safety.isBusy() || reading.aborted) return;
    const entry = "plugin" in source ? source : undefined;
    const grant = entry && permit(entry);
    if (entry && !grant) { setNotice("taskDraft.pluginExpired"); return; }
    if (!("plugin" in source) && !TASK_PAYLOAD_ADAPTERS.includes(source)) return;
    const adapter = "plugin" in source ? source.plugin : source;
    if (file !== "example" && file.size > adapter.maxInputBytes) {
      setNotice({ key: "taskDraft.payloadTooLarge", max: adapter.maxInputBytes / 1024 });
      return;
    }
    const expected = revision.current;
    setNotice("");
    // Reading for preview leaves the editor usable. A later edit invalidates this selection.
    let bytes: Uint8Array;
    try {
      if (file === "example") {
        if ("plugin" in source) return;
        bytes = taskPayloadExample(source, t);
      } else bytes = await readPayloadFile(file, adapter.maxInputBytes, reading, grant);
    }
    catch {
      if (mounted.current && !reading.aborted && !grant?.aborted && !safety.isBusy() && revision.current === expected) {
        setNotice("taskDraft.readFailed");
      }
      return;
    }
    if (!mounted.current || safety.isBusy() || reading.aborted || grant?.aborted) return;
    if (revision.current !== expected) { setNotice("taskDraft.stale"); return; }
    let next: TaskDraft;
    try {
      next = entry ? prepareTextPluginDraft(entry.plugin, bytes) : prepareTaskPayload(adapter.name, adapter.version, bytes);
    }
    catch { setNotice("taskDraft.payloadInvalid"); return; }
    const format = { label: t(entry ? "taskDraft.pluginThirdParty" : "taskDraft.payloadFormat"),
      value: `${adapter.name} v${adapter.version}` };
    const after = { label: t("taskDraft.payloadAfter"), value: next.title };
    const textPreviews = next.payload.map(item => ({ label: item.filename, text: item.text }));
    if (entry && !permit(entry, "replace")) {
      safety.inspect({
        lifetime: grant, action: t("taskDraft.pluginReview"), description: t("taskDraft.pluginPreviewNote"),
        details: [format, after], textPreviews,
      });
      return;
    }
    safety.request({
      lifetime: grant,
      action: t("taskDraft.payloadReplace"), description: t("taskDraft.payloadConfirm"),
      details: [format, { label: t("taskDraft.payloadBefore"), value: draftRef.current.title || t("taskDraft.untitled") }, after],
      textPreviews,
    }, signal => {
      checkReviewed(expected, signal);
      if (entry && (!grant || grant.aborted || permit(entry, "replace") !== grant)) throw new Error(t("taskDraft.pluginExpired"));
      commit(next, true);
    });
  };
  const reviewRevision = revision.current;
  const reviews = useReviewedDraftRun({
    appendAssembly: (next, signal) => {
      checkReviewed(reviewRevision, signal);
      commit(next);
    },
    selected, draft, generation, selection, safety, t, readGrantedDraft,
    isCurrent: expected => mounted.current && generationRef.current === generation
      && selectionRef.current === selection && selectedRef.current === selectedId && draftRef.current === expected,
  });
  const { reviewModel, controls } = useBodyRevision(reviews);
  const bodyRevision = { editorRef: reviews.editorRef, controls };
  const assembly = assemblyReview(reviews, localItemId);
  const textJob = useTextJob({
    selected, generation, revision: revision.current, safety, t,
    reviewModel, isCurrent: () => mounted.current && generationRef.current === generation && selectionRef.current === selection
      && selectedRef.current === selectedId && draftRef.current === draft,
    prepare: text => {
      const id = localItemId(), expected = revision.current;
      const next = appendTextResult(draft, text, id);
      return { filename: next.payload[next.payload.length - 1].filename, append: signal => {
        checkReviewed(expected, signal);
        commit(next); choose(id);
        return id;
      } };
    },
  });
  const selectItem = (id: string | null) => {
    if (mounted.current && !safety.isBusy()) choose(id);
  };
  const selectPayload = useCallback(selectItem, [choose, safety.isBusy]);

  return {
    draft, generation, selectedId, selected, dirty, notice, plugins, downloadFor, textJob, bodyRevision, assembly, busy: safety.busy, dialog: safety.dialog,
    readGrantedDraft, changeTitle, addText, changeItem, removeText, reset, importDraft, importFiles, importPayload, exportDraft, selectItem: selectPayload,
  };
}
