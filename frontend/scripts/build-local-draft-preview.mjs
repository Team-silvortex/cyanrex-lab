import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import nextWebpack from "next/dist/compiled/webpack/webpack.js";

// All personal pages load independently of Next, its session, and the Engine.
const local = relative => fileURLToPath(new URL(relative, import.meta.url));
const hash = text => "'sha256-" + createHash("sha256").update(text).digest("base64") + "'";

async function compile(directory, entry) {
  nextWebpack.init();
  const compiler = nextWebpack.webpack({
    mode: "production", devtool: false, context: local("../"),
    entry: local(entry),
    output: { path: directory, filename: "local.js" },
    optimization: { minimize: false },
    // Keep module IDs and webpack comments relative to this entry even when
    // node_modules points to a shared installation outside the project.
    resolve: { symlinks: false, extensions: [".ts", ".tsx", ".js", ".mjs"] },
    module: { rules: [{ test: /\.tsx?$/, use: local("../config/typescript-loader.cjs") }] },
  });
  try {
    await new Promise((resolve, reject) => compiler.run((error, stats) => {
      if (error || stats.hasErrors()) return reject(error || new Error(stats.toString({ all: false, errors: true })));
      if (stats.compilation.getAssets().length !== 1) return reject(new Error("Expected one self-contained script"));
      resolve();
    }));
    return await readFile(join(directory, "local.js"), "utf8");
  } finally { await new Promise((resolve, reject) => compiler.close(error => error ? reject(error) : resolve())); }
}

const standalone = { entry: "./local-draft-entry.tsx", css: "local-draft", page: "cyanrex-local-draft.html" };
const portable = { entry: "./local-files-entry.tsx", css: "local-files", page: "cyanrex-local-files.html" };
const draft = { entry: "./web-draft-entry.tsx", css: "local-draft", page: "draft.html", worker: "offline.js" };
const files = { entry: "./web-files-entry.tsx", css: "local-files", page: "files.html", worker: "files-offline.js" };

async function build(directory, { entry, css: sheet, page, worker: workerName }) {
  await mkdir(directory, { recursive: true });
  const staging = await mkdtemp(join(directory, ".cyanrex-local-"));
  try {
    const [js, css, icon, license] = await Promise.all([
      compile(staging, entry), readFile(local("../styles/" + sheet + ".css"), "utf8"),
      readFile(local("../public/cyanrex.svg"), "base64"), readFile(local("../node_modules/react/LICENSE"), "utf8"),
    ]);
    const script = js.replace(/\r\n?/g, "\n").replace(/<\/script/gi, "<\\/script");
    const logo = "data:image/svg+xml;base64," + icon;
    const styles = css.replace(/\r\n?/g, "\n").replace('url("/cyanrex.svg")', 'url("' + logo + '")');
    const policy = ["default-src 'none'", "base-uri 'none'", "form-action 'none'", "connect-src 'none'",
      ...(workerName ? ["worker-src 'self'"] : []),
      "img-src data:", "style-src " + hash(styles), "script-src " + hash(script)].join("; ");
    const html = [
      "<!doctype html>", '<html lang="en"><head><meta charset="utf-8">',
      '<meta http-equiv="Content-Security-Policy" content="' + policy + '">',
      '<meta name="viewport" content="width=device-width,initial-scale=1,interactive-widget=resizes-content">',
      '<title>Cyanrex</title><link rel="icon" href="' + logo + '">',
      "<style>" + styles + "</style></head><body><div id=\"root\"></div>",
      "<!-- React, React DOM and Scheduler\n" + license + "\n-->",
      "<script>" + script + "</script></body></html>",
    ].join("\n");
    const output = join(directory, page);
    await writeFile(join(staging, "preview.html"), html);
    if (workerName) {
      // Pack only the public shell. No authenticated response or browser cache is an input.
      const source = await readFile(local("./personal-offline-worker.js"), "utf8");
      const worker = ['"use strict";',
        "const pagePath = " + JSON.stringify("/personal/" + page) + ";",
        "const scriptPath = " + JSON.stringify("/personal/" + workerName) + ";",
        "const editorDocument = " + JSON.stringify(html) + ";",
        "const editorPolicy = " + JSON.stringify(policy + "; frame-ancestors 'none'") + ";", source].join("\n");
      await writeFile(join(staging, workerName), worker);
      await rename(join(staging, workerName), join(directory, workerName));
    }
    await rename(join(staging, "preview.html"), output);
    return output;
  } finally { await rm(staging, { recursive: true, force: true }); }
}

export const buildLocalDraftPreview = directory => build(directory, standalone);
export const buildPersonalEntry = directory => build(directory, draft);
export const buildFilesEntry = directory => build(directory, files);
export const buildPortableFiles = directory => build(directory, portable);

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length === 2) console.log(await buildLocalDraftPreview(local("../../out")));
  else if (process.argv.length === 3 && process.argv[2] === "--web") {
    const directory = local("../public/personal");
    console.log(await buildPersonalEntry(directory));
    console.log(await buildFilesEntry(directory));
  } else if (process.argv.length === 3 && process.argv[2] === "--files") {
    console.log(await buildPortableFiles(local("../../out")));
  } else throw new Error("Usage: node scripts/build-local-draft-preview.mjs [--web|--files]");
}
