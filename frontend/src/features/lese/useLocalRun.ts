import { useCallback, useLayoutEffect, useRef } from "react";

// The owner is retired synchronously. A delayed compiler or Wasm callback may
// still return, but can no longer write or publish a receipt to this view.
export function useLocalRun(leave: () => void) {
  const controller = useRef<AbortController | null>(null);
  const live = useRef(false);
  const onLeave = useRef(leave);
  useLayoutEffect(() => { onLeave.current = leave; });
  const retire = useCallback(() => {
    const scope = controller.current;
    controller.current = null;
    scope?.abort();
  }, []);
  useLayoutEffect(() => {
    function enter() { live.current = true; }
    function exit() { live.current = false; retire(); }
    function hide() { exit(); onLeave.current(); }
    enter();
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", enter);
    return () => {
      exit();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", enter);
    };
  }, [retire]);
  function begin() {
    if (!live.current || controller.current) return;
    const scope = new AbortController();
    controller.current = scope;
    return scope.signal;
  }
  return { begin, retire, active: () => !!controller.current };
}

export function runFailure(error: unknown) {
  if (error instanceof Error) {
    if (error.message === "wasm_jspi_unavailable") return "unsupported";
    if (error.message === "localReview.stale") return "stale";
    if (error.message === "documentReview.query") return "invalidQuery";
  }
  return "failed";
}
