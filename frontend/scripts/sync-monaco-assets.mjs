import { lstat, readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assetManifest, matchesMonacoAssets, verifyMonacoAssets } from "./monaco-manifest.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const source = resolve(root, "node_modules/monaco-editor/min/vs");
const target = resolve(root, "public/monaco/vs");

async function readScripts(directory, prefix = "", files = new Map()) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = `${prefix}${entry.name}`, absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) await readScripts(absolute, `${relative}/`, files);
    else if (entry.name.endsWith(".js")) files.set(relative, await readFile(absolute, "utf8"));
  }
  return files;
}

async function prepare(prepareMonacoSanitizer) {
  const [monaco, dompurify, dompurifySource, files] = await Promise.all([
    readFile(resolve(root, "node_modules/monaco-editor/package.json"), "utf8").then(JSON.parse),
    readFile(resolve(root, "node_modules/dompurify/package.json"), "utf8").then(JSON.parse),
    readFile(resolve(root, "node_modules/dompurify/dist/purify.es.mjs"), "utf8"),
    readScripts(source),
  ]);
  // Verify and prepare everything before touching generated output. Never patch node_modules.
  return prepareMonacoSanitizer({
    files, dompurifySource, monacoVersion: monaco.version, dompurifyVersion: dompurify.version,
  });
}

async function main() {
  const args = process.argv.slice(2);
  const flag = args[0];
  if (args.length > 1 || (args.length && !["--check", "--ensure", "--print-manifest"].includes(flag))) {
    throw new Error("Usage: sync-monaco-assets.mjs [--check|--ensure|--print-manifest]");
  }
  for (const path of [resolve(root, "public"), resolve(root, "public/monaco"), target]) {
    const info = await lstat(path).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (info && !info.isDirectory()) throw new Error("Expected a real Monaco output directory");
  }
  if (flag === "--check") return verifyMonacoAssets(target);
  if (flag === "--ensure" && await matchesMonacoAssets(target)) return;

  const { MONACO_SANITIZER, prepareMonacoSanitizer, publishMonacoAssets, withStagedMonacoAssets } =
    await import("./monaco-sanitizer.mjs");
  const build = () => prepare(prepareMonacoSanitizer);
  if (flag === "--print-manifest") {
    process.stdout.write(await withStagedMonacoAssets(root, build, assetManifest));
    return;
  }
  const { chunkFile } = await publishMonacoAssets(root, build);
  console.log(`[monaco] synced assets to ${target}`);
  console.log(`[monaco] DOMPurify ${MONACO_SANITIZER.dompurifyVersion} in ${chunkFile}`);
}

main().catch((err) => {
  console.error("[monaco] sync failed:", err);
  process.exit(1);
});
