import { closeSync, openSync, readdirSync, readSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const block = Buffer.allocUnsafe(64 * 1024);

// Count LF bytes exactly like wc -l, including across buffer boundaries.
function countLines(file) {
  const fd = openSync(file, "r");
  let lines = 0;
  try {
    for (;;) {
      const size = readSync(fd, block);
      if (!size) return lines;
      for (let i = 0; i < size; i++) if (block[i] === 10) lines++;
    }
  } finally {
    closeSync(fd);
  }
}

function visit(directory) {
  for (const entry of readdirSync(path.join(root, directory), { withFileTypes: true })) {
    const relative = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) {
      // Prune before traversal. Include untracked sources and never follow symlinks.
      if (relative === ".git" || /\/(?:node_modules|public\/monaco|target|\.next|dist|build)$/.test(relative)) continue;
      visit(relative);
      continue;
    }
    if (!entry.isFile()) continue;
    let limit;
    if (/\.(?:md|mdx|rst)$/.test(entry.name)) limit = 2000;
    else if (/\.(?:rs|ts|tsx|js|jsx|mjs|c|h|cpp|hpp|py|sh|css|scss)$/.test(entry.name)) limit = 600;
    else continue;
    const lines = countLines(path.join(root, relative));
    if (lines > limit) {
      console.error(relative + ": " + lines + " lines (limit: " + limit + ")");
      process.exitCode = 1;
    }
  }
}

visit("");
if (!process.exitCode) console.log("File length limits passed.");
