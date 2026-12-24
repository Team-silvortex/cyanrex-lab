import { useCallback, useRef, useState } from "react";

/** Page-local presentation only. No copy of the document or its revision. */
export function useEditorInput() {
  // The editor is client-only. Rotation, the keyboard and a paired mouse must not swap surfaces.
  const [touch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const [nativeInput, setNativeInput] = useState(touch);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Only the mounted input surface knows how to receive focus. The handle
  // is released on a mode change, selection change or editor unmount.
  const focusBodyRef = useRef<(() => void) | null>(null);
  const showBody = useCallback(() => {
    if (!nativeInput || !window.matchMedia("(max-width: 900px)").matches) return;
    // A manual add or selection requests scrolling after React mounts the field. Don't open the IME.
    requestAnimationFrame(() => inputRef.current?.scrollIntoView({ block: "center" }));
  }, [nativeInput]);
  return { nativeInput, onInputModeChange: touch ? setNativeInput : undefined, inputRef, focusBodyRef, showBody };
}
