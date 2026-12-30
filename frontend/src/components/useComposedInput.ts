import { useLayoutEffect, useRef, useState, type ChangeEvent, type CompositionEvent, type RefObject } from "react";

type Field = HTMLInputElement | HTMLTextAreaElement;
type Owner = string | number;
type Edit = (event: ChangeEvent<Field> | CompositionEvent<Field>, start?: number) => boolean | void;

/** Hold the IME preview in this field. A canceled or rejected conversion
 * must not replace the selection or advance the document revision. */
export function useComposedInput(ref: RefObject<Field | null>, value: string, edit: Edit, owner: Owner = 0) {
  const [preview, setPreview] = useState<{ owner: Owner; value: string }>();
  const selection = useRef<{
    field: Field; start: number; end: number; direction: "forward" | "backward" | "none"; top: number; left: number;
  } | null>(null);
  function clear() {
    selection.current = null;
    setPreview(undefined);
  }
  useLayoutEffect(clear, [owner]);
  return {
    value: preview?.owner === owner ? preview.value : value,
    onCompositionStart(event: CompositionEvent<Field>) {
      const field = event.currentTarget;
      selection.current = { field, start: field.selectionStart!, end: field.selectionEnd!,
        direction: field.selectionDirection ?? "none", top: field.scrollTop, left: field.scrollLeft };
    },
    onChange(event: ChangeEvent<Field>) {
      if (selection.current?.field === event.currentTarget) setPreview({ owner, value: event.currentTarget.value });
      else edit(event);
    },
    onCompositionEnd(event: CompositionEvent<Field>) {
      const prior = selection.current;
      if (!prior || prior.field !== event.currentTarget) return;
      clear();
      if (event.data && edit(event, prior.start) !== false) return;
      // Cancellation can delete the selected text in the native field. React puts it back first.
      queueMicrotask(() => {
        if (prior.field !== ref.current || prior.field !== document.activeElement || selection.current) return;
        prior.field.setSelectionRange(prior.start, prior.end, prior.direction);
        prior.field.scrollTo(prior.left, prior.top);
      });
    },
    onBlur: clear,
  };
}
