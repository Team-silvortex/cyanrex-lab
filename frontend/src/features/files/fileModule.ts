// Only the two self-contained library builds provide these pinned bytes.
// Decoding and compilation start on an explicit local action, never on page load.
declare const CYANREX_LIBRARY_WASM: string;

export async function loadFileModule(signal: AbortSignal) {
  signal.throwIfAborted();
  const bytes = Uint8Array.from(atob(CYANREX_LIBRARY_WASM), ch => ch.charCodeAt(0));
  const module = await WebAssembly.compile(bytes);
  signal.throwIfAborted();
  return module;
}
