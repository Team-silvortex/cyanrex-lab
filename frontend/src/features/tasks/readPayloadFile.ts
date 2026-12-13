/** Read one file selected in the local format picker. Discard late results on close or navigation. */
export function readPayloadFile(file: File, limit: number, signal: AbortSignal, grant?: AbortSignal): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const size = file.size;
    if (signal.aborted || grant?.aborted || !Number.isSafeInteger(size) || size < 0 || size > limit) {
      reject(new Error("taskDraft.readFailed"));
      return;
    }
    const reader = new FileReader();
    const stop = () => {
      cleanup();
      reader.abort();
      reject(new Error("taskDraft.readFailed"));
    };
    const timer = setTimeout(stop, 10_000);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      grant?.removeEventListener("abort", stop);
      reader.onload = reader.onerror = reader.onabort = null;
    }
    reader.onload = () => {
      const bytes = reader.result;
      if (signal.aborted || grant?.aborted || !(bytes instanceof ArrayBuffer) || bytes.byteLength !== size) return stop();
      cleanup();
      resolve(new Uint8Array(bytes));
    };
    reader.onerror = reader.onabort = stop;
    signal.addEventListener("abort", stop, { once: true });
    grant?.addEventListener("abort", stop, { once: true });
    try { reader.readAsArrayBuffer(file); }
    catch { stop(); }
  });
}
