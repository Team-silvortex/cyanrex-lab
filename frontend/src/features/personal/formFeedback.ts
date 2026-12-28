import { useId, useLayoutEffect, useReducer, useRef } from "react";

/** Two confirmations can yield the same message after the user scrolled back to the fields. */
export function useDialogFeedback(problem?: string, busy = false) {
  const actionId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const wasBusy = useRef(false);
  const [attempt, submitted] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const pending = wasBusy.current;
    wasBusy.current = busy;
    if (!attempt) return;
    // A committed write disables every form control. Keep its progress and
    // any subsequent failure reachable without creating another tab stop.
    const active = document.activeElement;
    const dialog = heading.current?.closest("dialog");
    const lost = active === document.body || active === dialog ||
      (active?.matches(":disabled") && dialog?.contains(active));
    if (busy) {
      if (lost) {
        heading.current?.focus({ preventScroll: true });
        heading.current?.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    const message = feedback.current;
    if (!message) return;
    if (pending && (lost || active === heading.current)) message.focus({ preventScroll: true });
    // A validation message can push the focused button below the fold. Fit
    // both when possible and give the message priority on short screens.
    if (!pending && active?.id === actionId) active.scrollIntoView({ block: "nearest" });
    message.scrollIntoView({ block: "nearest" });
  }, [actionId, attempt, busy, problem]);
  const headingProps = { ref: heading, tabIndex: -1, "aria-describedby": busy ? actionId : undefined };
  return { attempt, submitted, feedback, headingProps, actionId };
}

/** An explicit unlock disables the input during the local read. Return only on failure. */
export function useUnlockFeedback(busy: boolean, failed: boolean) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const pending = useRef(false);
  useLayoutEffect(() => {
    if (!pending.current || busy) return;
    pending.current = false;
    const input = field.current;
    if (!failed || !input || !message.current) return;
    if (document.activeElement !== document.body && document.activeElement !== input) return;
    input.focus({ preventScroll: true });
    // Keep the two adjacent elements in view even with a short keyboard viewport.
    message.current.scrollIntoView({ block: "nearest" });
    input.scrollIntoView({ block: "nearest" });
  }, [busy, failed]);

  return {
    submitted() { pending.current = true; },
    input: { ref: field, "aria-describedby": failed ? id : undefined },
    alert: { ref: message, id },
  };
}
