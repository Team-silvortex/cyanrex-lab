import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { parseEnv } from "node:util";

// Called by the explicit OpenAI live check only. Do not source the file or populate process.env.
const limit = 128 * 1024;
const unavailable = () => { throw new Error("key-unavailable"); };

export async function readProjectKey(path) {
  let file;
  try {
    const before = await lstat(path);
    if (!before.isFile()) unavailable();
    file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || info.dev !== before.dev || info.ino !== before.ino
      || !info.size || info.size > limit) unavailable();
    if (process.platform !== "win32" && (info.uid !== process.geteuid() || (info.mode & 0o077))) unavailable();
    const bytes = Buffer.alloc(info.size + 1);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead !== info.size) unavailable();
    const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, bytesRead));
    if (source.includes("\0") || source.match(/^[ \t]*(?:export[ \t]+)?OPENAI_API_KEY[ \t]*=/gm)?.length !== 1) unavailable();
    const value = parseEnv(source).OPENAI_API_KEY;
    if (!value) unavailable();
    return value;
  } catch { unavailable(); }
  finally { await file?.close(); }
}
