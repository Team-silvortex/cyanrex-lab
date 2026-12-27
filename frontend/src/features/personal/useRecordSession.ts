import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { EditorAction, RecordCoordinator, RecordState } from "./coordinator";

type Options<T, Code extends string> = {
  create: () => RecordCoordinator<T>;
  classify: (error: unknown) => Code;
  dismiss: () => void;
  clear: () => void;
  page: "hide-document" | "clear" | "retain-unsaved";
};

/** Storage owns the record and its live handle. This hook owns the current screen's work,
 * including local reads and copies which can outlive a lock. Each mount gets its own coordinator. */
export function useRecordSession<T, Code extends string>(options: Options<T, Code>) {
  const [coordinator] = useState(options.create);
  // Changing a prompt, locale or callback must not tear down an unlocked record.
  const ui = useRef(options);
  useLayoutEffect(() => { ui.current = options; });

  const [session, setSession] = useState(coordinator.current);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Code>();
  const active = useRef<AbortController | null>(null);
  const idle = useCallback(() => !active.current && session === coordinator.current, [coordinator, session]);

  const start = useCallback(async <R,>(expected: RecordState<T>, work: (signal: AbortSignal) => Promise<R>,
    done?: (result: R) => void, failed?: (code: Code) => void) => {
    if (active.current || expected !== coordinator.current || expected.blocked) return;
    const owner = active.current = new AbortController();
    setBusy(true);
    setProblem(undefined);
    try {
      const result = await work(owner.signal);
      if (owner.signal.aborted) return;
      setSession(coordinator.current);
      ui.current.dismiss();
      done?.(result);
    } catch (error) {
      if (owner.signal.aborted) return;
      setSession(coordinator.current);
      if (coordinator.current.blocked) ui.current.dismiss();
      const code = ui.current.classify(error);
      setProblem(code);
      failed?.(code);
    } finally {
      if (active.current === owner) {
        active.current = null;
        setBusy(false);
      }
    }
  }, [coordinator]);

  const lock = useCallback(() => {
    active.current?.abort();
    active.current = null;
    return coordinator.lock();
  }, [coordinator]);
  const reset = useCallback(() => {
    const checking = lock();
    setSession(checking);
    setBusy(false);
    setProblem(undefined);
    ui.current.dismiss();
    ui.current.clear();
    return checking;
  }, [lock]);
  const inspect = useCallback(() => {
    if (active.current) return;
    const checking = reset();
    void start(checking, () => coordinator.perform(checking, { kind: "inspect" }));
  }, [coordinator, reset, start]);

  useLayoutEffect(() => {
    inspect();
    return () => { lock(); };
  }, [inspect, lock]);

  useLayoutEffect(() => {
    function hide() {
      const current = coordinator.current;
      const { page } = ui.current;
      if (page === "retain-unsaved" && !active.current && current === session &&
          current.stage === "editing" && !current.view && !current.blocked) return;
      if (page === "hide-document") document.documentElement.hidden = true;
      // Remove private DOM synchronously before the browser freezes the page.
      flushSync(() => { reset(); });
    }
    function show(event: PageTransitionEvent) {
      if (!event.persisted) return;
      const { page } = ui.current;
      if (page === "hide-document" || coordinator.current.stage === "checking") inspect();
      if (page === "hide-document") document.documentElement.hidden = false;
    }
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", show);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
    };
  }, [coordinator, inspect, reset, session]);

  const perform = useCallback((action: EditorAction<T>, done?: (result: RecordState<T>) => void,
    failed?: (code: Code) => void) => {
    void start(session, () => coordinator.perform(session, action), done, failed);
  }, [coordinator, session, start]);

  function readLocal<R>(read: () => Promise<R>, accept: (result: R) => void) {
    void start(session, read, accept);
  }
  function copySaved<R>(prepare: () => Promise<R>, download: (copy: R) => void) {
    void start(session, async signal => {
      const copy = await prepare();
      signal.throwIfAborted();
      // Check the original saved revision after preparation, immediately before delivery.
      await coordinator.perform(session, { kind: "verify" });
      return copy;
    }, download);
  }
  function reopen() {
    if (idle()) inspect();
  }

  return { session, busy, problem, setProblem, idle, perform, readLocal, copySaved, reopen };
}
