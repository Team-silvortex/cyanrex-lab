import { useMemo, useReducer, type RefObject } from "react";
import { flushSync } from "react-dom";

/** Keep the opener for focus return, but give each native choice its own
 * input. A second choice supersedes the first even when it is canceled. */
export function useFileChoice(owner: string | number) {
  const [attempt, renew] = useReducer((n: number) => n + 1, 0);
  return useMemo(() => ({
    key: attempt + ":" + owner,
    open(field: RefObject<HTMLInputElement | null>) {
      // Replace the input before the picker binds to it, within the user gesture.
      flushSync(renew);
      field.current?.click();
    },
  }), [attempt, owner]);
}
