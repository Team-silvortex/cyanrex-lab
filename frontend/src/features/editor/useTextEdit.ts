import { useLayoutEffect, useRef, type RefObject } from "react";
import { useComposedInput } from "../../components/useComposedInput";
import { textareaLineEndings } from "./document";

type Field = HTMLInputElement | HTMLTextAreaElement;
type Position = {
  start: number; end: number; direction: "forward" | "backward" | "none";
  top: number; left: number;
};

/** React restores a rejected controlled value, but that write moves the caret to the end. */
export function useTextEdit(ref: RefObject<Field | null>, accept: (value: string) => boolean,
  feedback: RefObject<HTMLElement | null>, owner: string | number, value: string, source?: string) {
  const prior = useRef<Position | null>(null);
  const endings = useRef<ReturnType<typeof textareaLineEndings> | null>(null);
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    // Native beforeinput also covers paste and replacements from a touch keyboard.
    const remember = (event: Event) => {
      const { selectionStart: start, selectionEnd: end, selectionDirection } = field;
      prior.current = start === null || end === null || (event as InputEvent).isComposing ? null
        : { start, end, direction: selectionDirection ?? "none", top: field.scrollTop, left: field.scrollLeft };
    };
    field.addEventListener("beforeinput", remember);
    return () => {
      field.removeEventListener("beforeinput", remember);
      prior.current = null;
      endings.current = null;
    };
  }, [ref, owner]);

  return useComposedInput(ref, value, (event, compositionStart) => {
    const field = event.currentTarget;
    const position = prior.current;
    prior.current = null;
    // A title has no multiline source. Each textarea owns just one separator history.
    let edit;
    if (source !== undefined) {
      endings.current ??= textareaLineEndings(source);
      const anchor = position && field.selectionStart !== null ? Math.min(position.start, field.selectionStart) : undefined;
      edit = endings.current(source, field.value, (event.nativeEvent as InputEvent).inputType, compositionStart ?? anchor);
    }
    if (accept(edit ? edit.text : field.value)) {
      edit?.commit?.();
      return true;
    }
    queueMicrotask(() => {
      if (field !== ref.current || field !== document.activeElement) return;
      if (position) {
        field.setSelectionRange(position.start, position.end, position.direction);
        field.scrollTo(position.left, position.top);
      }
      feedback.current?.scrollIntoView({ block: "nearest" });
    });
    return false;
  }, owner);
}
