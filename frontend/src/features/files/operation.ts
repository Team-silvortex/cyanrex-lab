const failures = ["invalid", "read", "budget", "size", "count", "mismatch", "preview", "download"] as const;
export type FileFailure = typeof failures[number];
export function failureCode(error: unknown): FileFailure {
  return failures.find(code => error instanceof Error && error.message === code) ?? "read";
}

/** Invalidation is immediate. A blocked native read keeps its slot until it really settles. */
export function createOperation() {
  let active: AbortController | undefined;
  return {
    busy: () => !!active,
    cancel: () => active?.abort(),
    async run<T>(
      read: (signal: AbortSignal, progress: (bytes: number) => void) => Promise<T>,
      publish: (result: T) => void, fail: (code: FileFailure) => void,
      report?: (bytes: number) => void,
    ) {
      if (active) return false;
      const owner = active = new AbortController();
      const current = () => owner === active && !owner.signal.aborted;
      try {
        const result = await read(owner.signal, bytes => { if (current()) report?.(bytes); });
        if (current()) publish(result);
      } catch (error) {
        if (current()) fail(failureCode(error));
      } finally {
        if (active === owner) active = undefined;
      }
      return true;
    },
  };
}
