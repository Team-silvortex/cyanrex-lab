import { useEffect, useRef, type FocusEvent, type PointerEvent } from "react";
import { preloadMonacoAssets } from "../../utils/monacoLoader";

/** Give mouse and keyboard users a head start without loading Monaco on navigation or touch scroll. */
export function useEditorIntent(enabled: boolean) {
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => cancel, [enabled]);
  const schedule = (immediate = false) => {
    if (!enabled) return;
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (connection?.saveData) return;
    if (immediate) {
      cancel();
      preloadMonacoAssets();
    } else if (timer.current === undefined) {
      timer.current = window.setTimeout(preloadMonacoAssets, 180);
    }
  };
  return {
    onPointerEnter: (event: PointerEvent) => { if (event.pointerType === "mouse") schedule(); },
    onPointerDown: (event: PointerEvent) => { if (event.pointerType === "mouse" && event.button === 0) schedule(true); },
    onPointerLeave: cancel,
    onFocus: (event: FocusEvent) => { if (event.currentTarget.matches(":focus-visible")) schedule(); },
    onBlur: cancel,
  };
}
