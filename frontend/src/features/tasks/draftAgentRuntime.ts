import pin from "../../../vendor/lese/pin.json";

export async function loadDraftAgentModule(signal: AbortSignal) {
  signal.throwIfAborted();
  const response = await fetch("/lese/registered.wasm", {
    signal, mode: "same-origin", credentials: "omit", redirect: "error", integrity: pin.wasmIntegrity,
  });
  if (!response.ok) throw new Error("lese_module_unavailable");
  const module = await WebAssembly.compile(await response.arrayBuffer());
  signal.throwIfAborted();
  return module;
}
