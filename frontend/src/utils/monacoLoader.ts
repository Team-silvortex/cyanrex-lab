import { loader } from "@monaco-editor/react";

// Configure before init, including direct visits to non-eBPF editor pages. Never use a CDN.
const vs = "/monaco/vs";
loader.config({ paths: { vs } });
export { loader };

// Monaco 0.55.1 disposes the cursor highlighter's pending Delayer without
// handling its rejection. Keep model changes safe without filtering errors.
export const transientEditorOptions = { occurrencesHighlight: "off" } as const;

let hinted = false;

// AMD discovers the core after two scripts and the CSS only while evaluating the core.
// Fetch in parallel, leaving execution, language workers and errors to the normal loader.
export function preloadMonacoAssets() {
  if (hinted || typeof document === "undefined") return;
  hinted = true;
  for (const file of [process.env.CYANREX_MONACO_CORE!, "editor/editor.main.js", "editor/editor.main.css"]) {
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = file.endsWith(".css") ? "style" : "script";
    link.href = vs + "/" + file;
    document.head.appendChild(link);
  }
}
