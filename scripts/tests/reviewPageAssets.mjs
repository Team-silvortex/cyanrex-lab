import { readFile } from "node:fs/promises";
import { embeddedScripts } from "./helpers/embeddedScripts.mjs";

// Independent inventory for synthetic browser responses. A baseline receipt
// must not depend on any of the optional modules.
// The multi-session acceptance reopens the page several times in a bounded
// exchange. Count actual cold requests as well as the static import graph.
export const coldScriptLimits = Object.freeze({ receipt: 6, files: 7 });
export const receiptScripts = Object.freeze([
  "reviewers.js", "receipt.js", "receipt-labels.js", "receipt-flow.js",
  "receipt-live.js", "receipt-api.js", "receipt-contracts.js", "receipt-views.js",
]);
export const fileScripts = Object.freeze([
  "receipt-files.js", "file-api.js", "file-panel.js", "file-reference.js",
  "file-output.js", "file-checkpoint.js", "file-labels.js", "vendor/sha256.js",
]);

const root = new URL("../../engine/src/platform_http/review/ui/", import.meta.url);
const read = name => readFile(new URL(name, root), "utf8");
export const { scriptParts, scriptSource } = embeddedScripts(read, [
  "receipt-contracts.js", "receipt-views.js", "file-panel.js",
]);
