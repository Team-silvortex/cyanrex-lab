import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const receipt = new URL("./monaco-assets.sha256", import.meta.url);

// Never use paths read from the manifest as filesystem inputs. Hash the complete
// directory, including workers, fonts, locales and upstream files we don't patch.
export async function assetManifest(directory) {
  const files = [];
  async function collect(dir, prefix) {
    if (!(await lstat(dir)).isDirectory()) throw new Error("Expected a real Monaco directory");
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (/[\r\n\\]/.test(entry.name)) throw new Error("Unsupported Monaco file name");
      const name = prefix + entry.name;
      if (entry.isDirectory()) await collect(join(dir, entry.name), name + "/");
      else if (entry.isFile()) files.push(name);
      else throw new Error("Unexpected link or special file in Monaco assets");
    }
  }
  await collect(directory, "");
  const lines = [];
  for (const name of files.sort()) {
    const hash = createHash("sha256").update(await readFile(join(directory, name))).digest("hex");
    lines.push(`${hash}  ${name}\n`);
  }
  return lines.join("");
}

export async function matchesMonacoAssets(directory) {
  const expected = (await readFile(receipt, "utf8")).replaceAll("\r\n", "\n");
  if (!expected.trim()) throw new Error("Empty Monaco manifest");
  try {
    return expected === await assetManifest(directory);
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

export async function verifyMonacoAssets(directory) {
  if (!await matchesMonacoAssets(directory)) throw new Error("Monaco assets do not match monaco-assets.sha256");
}
