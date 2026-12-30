import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// One 14-byte test file. The browser supplies the block but cannot pick a host
// path. An actual File chosen from disk feeds the application's normal readback.
function singleFileDirectory() {
  const input = document.createElement("input");
  input.id = "readback-fixture";
  input.type = "file";
  input.hidden = true;
  document.body.append(input);
  let created = false;
  return {
    name: "fixture",
    async getFileHandle(name, options) {
      if (name !== "received.txt" || (!created && !options?.create)) throw new DOMException("", "NotFoundError");
      if (options?.create && created) throw Error("duplicate creation");
      created = true;
      return {
        name,
        isSameEntry: async other => other.name === name,
        getFile: async () => input.files[0] ?? new File([], name),
        async createWritable() {
          let contents;
          return {
            async write(bytes) {
              if (contents) throw Error("unexpected extra write");
              contents = Array.from(bytes);
            },
            async abort() { contents = undefined; },
            async close() {
              window.committedBytes = contents;
              await new Promise(resolve => input.addEventListener("change", resolve, { once: true }));
            },
          };
        },
      };
    },
  };
}

export async function setupReadback(t, page, fault, bytes) {
  const expected = Buffer.from(bytes);
  if (fault === "corrupt") expected[expected.length - 1] ^= 1;
  // Choose the fixture before any file operations. Never retry a failed OPFS
  // assertion or silently change the Chromium/Firefox backend.
  const useDisk = page.context().browser().browserType().name() === "webkit" &&
    await page.evaluate(() => typeof navigator.storage?.getDirectory !== "function");
  t.diagnostic(useDisk ? "WebKit without OPFS · synthetic picker with host file" : "synthetic picker with OPFS");
  const directory = await page.evaluateHandle(useDisk ? singleFileDirectory : () => navigator.storage.getDirectory());
  await page.evaluate(({ dir, fault }) => {
    const get=dir.getFileHandle.bind(dir);
    window.localReads=0;
    window.showDirectoryPicker=async()=>dir;
    dir.getFileHandle=async(...args)=>{
      const file=await get(...args);
      const create=file.createWritable.bind(file);
      file.createWritable=async options=>{
        const stream=await create(options);
        const write=stream.write.bind(stream);
        stream.write=async bytes=>{
          const copy=bytes.slice();
          if (fault==="corrupt") copy[copy.length-1]^=1;
          return write(copy);
        };
        return stream;
      };
      const open=file.getFile.bind(file);
      file.getFile=async()=>{
        const saved=await open();
        const slice=saved.slice.bind(saved);
        saved.slice=(...range)=>{
          const piece=slice(...range);
          const read=piece.arrayBuffer.bind(piece);
          piece.arrayBuffer=async()=>{
            window.localReads++;
            if (fault==="stop") await new Promise(resolve=>{window.finishRead=resolve;});
            return read();
          };
          return piece;
        };
        return saved;
      };
      return file;
    };
  }, { dir: directory, fault });
  if (!useDisk) return {
    async commit() {},
    async verify() {
      const contents = await page.evaluate(async () => {
        const folder = await navigator.storage.getDirectory();
        const file = await (await folder.getFileHandle("received.txt")).getFile();
        return Array.from(new Uint8Array(await file.arrayBuffer()));
      });
      assert.deepEqual(Buffer.from(contents), expected);
    },
  };

  const temp = await mkdtemp(join(tmpdir(), "cyanrex-readback-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const file = join(temp, "received.txt");
  return {
    async commit() {
      await page.waitForFunction(() => Array.isArray(window.committedBytes));
      const block = await page.evaluate(() => window.committedBytes);
      assert.deepEqual(block, Array.from(expected));
      await writeFile(file, Buffer.from(block), { flag: "wx", mode: 0o600 });
      await page.locator("#readback-fixture").setInputFiles(file);
    },
    async verify() { assert.deepEqual(await readFile(file), expected); },
  };
}
