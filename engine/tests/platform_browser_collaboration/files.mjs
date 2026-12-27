// Synthetic fixtures only. Check bytes at a real browser download destination.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { part, original, digest, chosen, card, source, file } from "../../../scripts/tests/helpers/fileHandoff.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Cross the in-memory fallback limit, with a distinct digest for every block.
const largeName = "Recording.bin";
async function recording(directory) {
  const path = join(directory, largeName);
  const full = createHash("sha256"), parts = createHash("sha256");
  for (let i = 0; i < 9; i++) {
    const block = Buffer.alloc(i === 8 ? 19 : part, 40 + i);
    full.update(block);
    parts.update(digest(block));
    await writeFile(path, block, { flag: i ? "a" : "wx" });
  }
  const entry = { name: largeName, bytes: part*8 + 19, chunksSha256: parts.digest("hex"),
    note: "Recording", cover: Buffer.alloc(11520, 0x36).toString("base64") };
  return { path, entry, sum: full.digest() };
}
let report;
const last = new WeakMap();
const crashed = new WeakSet();
function observe(page,mark) {
  report=mark;
  page.on("crash",()=>crashed.add(page));
  page.on("response",response=>{
    const match=/^\/platform\/v1\/reviews\/files\/(list|send|status|reserve|upload|progress|publish|allow|revoke|manifest|chunk)$/.exec(new URL(response.url()).pathname);
    if (match) last.set(page,match[1]+"-"+response.status());
  });
}
async function describeFailure(page,status) {
  const actual=await page.locator("#files-state").getAttribute("data-state",{timeout:300}).catch(()=>null);
  const safe=["failed","uncertain","unknownBlock","denied","invalid","empty","occupied","mismatch","loading",
    "reading","writing","uploading","publishing","receiving","finishing","snapshot","published","reserved","available","revoked","handed",
    "storageLimit","folderDenied","busyFile","folderGone","savedParts","wrongProgress","badName","unconfirmed","confirm-progress","confirm-download",
    "checkingSaved","checkSavedFailed","stopped","saved"];
  const step=crashed.has(page)?"crashed":page.isClosed()?"closed":safe.includes(actual)?actual:"other";
  report("files-"+status+"-got-"+step+"-"+(last.get(page)??"none"));
}
async function state(page,status,options) {
  try { await page.locator('#files-state[data-state="' + status + '"]').waitFor(options); }
  catch(error) {
    await describeFailure(page,status);
    throw error;
  }
}
const count = (calls, action) => calls.filter(([, route]) => route === "files/" + action).length;
async function saved(page, id, path) {
  const download = page.waitForEvent("download");
  await page.click(id);
  await (await download).saveAs(path);
  return readFile(path);
}

export async function publishFiles({ owner, reviewer, other, phase, calls, directory, safety, mark, denied, exported }) {
  for (const page of [owner,reviewer]) observe(page,mark);
  mark("files-open");
  assert.ok(await owner.isVisible("html[data-files]"));
  await owner.fill("#message-text", "Draft survives file handoff");
  await owner.click("#thread-files");
  await state(owner, "empty");
  await owner.setInputFiles("#snapshot-input", exported ?? file("work.cyanrex", Buffer.from(JSON.stringify(source))));
  await state(owner, "select");
  await owner.selectOption("#snapshot-choice", "1");
  await owner.click("#snapshot-preview");
  await state(owner, "confirm-send");
  assert.ok(!(await owner.innerText("#files-panel")).includes("Private.bin"));
  assert.equal(count(calls, "send"), 0);
  const sent = owner.waitForRequest(r => r.url().endsWith("/files/send"));
  await owner.click("#files-confirm");
  await state(owner, "snapshot");
  const request = (await sent).postDataJSON();
  assert.equal(request.snapshot, JSON.stringify(card));
  await denied(other, "files/send", request);
  await owner.click("#files-close");
  assert.equal(await owner.inputValue("#message-text"), "Draft survives file handoff");

  mark("files-snapshot");
  const looked = reviewer.waitForRequest(r => r.url().endsWith("/files/status"));
  await reviewer.click("#thread-files");
  await state(reviewer, "snapshot");
  const status = (await looked).postDataJSON();
  await denied(other, "files/status", status);
  const copy = await saved(reviewer, "#save-snapshot", join(directory, "received.cyanrex"));
  assert.equal(copy.toString(), JSON.stringify(card));
  assert.ok(!(await reviewer.innerText("#files-panel")).includes("Private.bin"));
  assert.ok(await reviewer.isHidden("#download-original"));
  assert.equal(count(calls, "chunk"), 0);
  await safety();
  await phase("snapshot");

  mark("files-upload");
  await owner.click("#thread-files");
  await state(owner, "snapshot");
  await owner.setInputFiles("#original-input", file(chosen.name, original));
  await owner.click("#prepare-upload");
  await state(owner, "confirm-upload");
  assert.equal(count(calls, "upload"), 0);
  await owner.click("#files-confirm");
  await state(owner, "published");
  assert.equal(count(calls, "upload"), 2);
  await reviewer.click("#files-refresh");
  await state(reviewer, "snapshot");
  assert.equal(count(calls, "chunk"), 0);
  await phase("private");
  mark("files-allow");
  await owner.click("#allow-original");
  await state(owner, "confirm-allow");
  await owner.click("#files-confirm");
  await state(owner, "available");
  assert.equal(count(calls, "allow"), 1);
  await phase("small_granted");

  mark("files-recording");
  const large = await recording(directory);
  const description = { ...card, entries: [large.entry] };
  await owner.setInputFiles("#snapshot-input", file("large.cyanrex", Buffer.from(JSON.stringify(description))));
  await state(owner, "select");
  await owner.click("#snapshot-preview");
  await state(owner, "confirm-send");
  await owner.click("#files-confirm");
  await state(owner, "snapshot");
  assert.equal(await owner.textContent("#file-name"), largeName);
  await owner.setInputFiles("#original-input", large.path);
  // Block only a local File read on its second pass, never an HTTP request.
  await owner.evaluate(n => {
    const file = document.querySelector("#original-input").files[0];
    const slice = file.slice.bind(file);
    let visits = 0;
    file.slice = (...args) => {
      const blob = slice(...args);
      if (args[0] === n && ++visits === 2) {
        const read = blob.arrayBuffer.bind(blob);
        blob.arrayBuffer = async () => {
          await new Promise(resolve => { window.resumeFileRead = resolve; });
          return read();
        };
      }
      return blob;
    };
  }, part);
  await owner.click("#prepare-upload");
  await state(owner, "confirm-upload");
  await owner.click("#files-confirm");
  await owner.waitForFunction(() => typeof window.resumeFileRead === "function");
  assert.equal(count(calls, "upload"), 3);
  await owner.click("#files-cancel");
  await state(owner, "stopping");
  await owner.evaluate(() => window.resumeFileRead());
  await state(owner, "uncertain");
  assert.equal(count(calls, "upload"), 3);
  assert.equal(count(calls, "publish"), 1);
  for (const page of [owner, reviewer]) await page.click("#files-close");
  return large;
}

// The native system picker cannot be driven headlessly. Substitute only that
// selection with an origin-private file in this test's disposable context.
// Real Chrome writes, commits or discards its temporary file. Pause after one
// actual write so cancellation or revocation can occur between HTTP requests.
async function streamToFile(page, calls, mode, expectedFile = { bytes: original.length, sum: digest(original) }) {
  const before = count(calls, "chunk");
  const keep = ["pauseSmall","pauseLarge","changed","resume"].includes(mode);
  const folder = mode === "pauseSmall" ? "old" : keep ? "resume" : "ordinary";
  const name = (keep && mode !== "changed" ? "received" : mode) + ".bin";
  const pause = { revoke:1, cancel:1, pauseSmall:1, pauseLarge:2 }[mode] ?? 0;
  await page.evaluate(async ({folder,name,pause}) => {
    const root = await navigator.storage.getDirectory();
    const target = await root.getDirectoryHandle(folder, { create:true });
    const log = { written:0, aborted:0, closed:0, requested:0 };
    const barrier = new Promise(resolve => { log.release = resolve; });
    window.fileEvidence = log;
    const get = target.getFileHandle.bind(target);
    target.getFileHandle = async (label,options) => {
      if (label !== name) throw Error("unexpected-output");
      const file = await get(label,options);
      const create = file.createWritable.bind(file);
      file.createWritable = async options => {
        const writer = await create(options);
        return {
          async write(bytes) {
            await writer.write(bytes);
            log.written += bytes.byteLength;
            if (++log.requested === pause) await barrier;
          },
          async abort() { await writer.abort(); log.aborted++; },
          async close() { await writer.close(); log.closed++; },
        };
      };
      return file;
    };
    window.showDirectoryPicker = async options => {
      if (options.mode !== "readwrite") throw Error("unexpected-mode");
      return target;
    };
  }, {folder,name,pause});
  if (!(await page.isVisible("#output-name"))) await page.click("#file-settings summary");
  await page.fill("#output-name",name);
  assert.ok(!await page.isChecked("#keep-progress"));
  if (keep) await page.check("#keep-progress");
  await page.click("#pick-destination");
  await state(page, keep ? "confirm-progress" : "confirm-download");
  assert.ok((await page.textContent("#file-destination")).includes(folder+" / "+name));
  assert.equal(count(calls,"chunk"),before);
  await page.click("#files-confirm");
  if (pause) {
    await page.waitForFunction(n => window.fileEvidence.written === n, part*pause);
    assert.equal(count(calls,"chunk"),before+pause);
  }
  return async (expected, requests) => {
    await page.evaluate(() => window.fileEvidence.release());
    await state(page, expected, mode === "large" || mode === "resume" ? { timeout: 32000 } : undefined);
    assert.equal(count(calls, "chunk"), before + requests);
    if (mode === "changed") {
      assert.deepEqual(await page.evaluate(() => {
        const { written, closed } = window.fileEvidence;
        return [written, closed];
      }), [0,0]);
      return;
    }
    const result = await page.evaluate(async ({folder,name}) => {
      const { written, aborted, closed } = window.fileEvidence;
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(folder);
      const file = await (await dir.getFileHandle(name)).getFile();
      const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
      return { written, aborted, closed, size: file.size, hash: Array.from(sum) };
    }, {folder,name});
    assert.deepEqual(result, mode === "success" || mode === "large" || mode === "resume"
      ? { written: expectedFile.bytes, aborted: 0, closed: 1, size: expectedFile.bytes, hash: [...expectedFile.sum] }
      : { written: part*pause, aborted: 1, closed: 0, size: 0, hash: [...digest(Buffer.alloc(0))] });
  };
}

async function held(page,folder,blocks,expectedSize=0) {
  const preserved=await page.evaluate(async folder=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle(folder);
    const output=await (await dir.getFileHandle("received.bin")).getFile();
    const parts=await dir.getDirectoryHandle("Cyanrex-parts");
    let receipt=0,count=0,bad=0;
    for await (const [name,handle] of parts.entries()) {
      const file=await handle.getFile();
      if (name==="cyanrex-index.cyanrex-part" && file.size<=128) receipt++;
      else if (/^cyanrex-\d{5}\.cyanrex-part$/.test(name) && file.size===4194304) count++;
      else bad++;
    }
    return [receipt,count,bad,output.size];
  },folder);
  assert.deepEqual(preserved,[1,blocks,0,expectedSize]);
}

async function pauseToDisk(page,calls,small) {
  const n=small?1:2;
  const check=await streamToFile(page,calls,small?"pauseSmall":"pauseLarge");
  await page.click("#files-cancel");
  await state(page,"stopping");
  await check("stopped",n);
  await held(page,small?"old":"resume",n);
}

export async function receiveFiles({ owner, reviewer, other, phase, calls, directory, safety, mark, denied, large }) {
  for (const page of [owner,reviewer]) observe(page,mark);
  mark("files-reopened");
  await owner.click("#thread-files");
  await state(owner, "reserved");
  await reviewer.click("#thread-files");
  await state(reviewer, "snapshot");
  assert.equal(await reviewer.textContent("#file-name"), largeName);
  assert.equal(await reviewer.locator("#files-list option").count(), 2);
  assert.ok(await reviewer.isVisible("#file-cover"));
  assert.equal(count(calls, "upload"), 3);
  for (const page of [owner, reviewer]) {
    await page.selectOption("#files-list", { index: 0 });
    await state(page, "available");
    assert.equal(await page.textContent("#file-name"), chosen.name);
  }
  assert.equal(count(calls, "chunk"), 0);
  await reviewer.click("#download-original");
  await state(reviewer, "confirm-download");
  assert.equal(count(calls, "chunk"), 0);
  await reviewer.click("#files-cancel");
  await state(reviewer, "available");
  assert.equal(count(calls, "chunk"), 0);
  await reviewer.click("#download-original");
  await state(reviewer, "confirm-download");
  await safety();
  mark("files-confirm");
  const chunk = reviewer.waitForRequest(r => r.url().endsWith("/files/chunk"));
  const bytes = await saved(reviewer, "#files-confirm", join(directory, "received.bin"));
  assert.ok(bytes.equals(original));
  assert.equal(count(calls, "chunk"), 2);
  const selection = (await chunk).postDataJSON();
  await denied(other, "files/chunk", selection);
  await phase("received");

  mark("files-save");
  const savedToFile = await streamToFile(reviewer, calls, "success");
  await savedToFile("saved", 2);
  mark("files-cancel");
  const cancelled = await streamToFile(reviewer, calls, "cancel");
  await reviewer.click("#files-cancel");
  await state(reviewer, "stopping");
  await cancelled("stopped", 1);
  mark("files-keep-small");
  await pauseToDisk(reviewer,calls,true);
  mark("files-revoke");
  const revoked = await streamToFile(reviewer, calls, "revoke");
  await owner.click("#revoke-original");
  await state(owner, "confirm-revoke");
  await owner.click("#files-confirm");
  await state(owner, "revoked");
  await revoked("denied", 2);
  await denied(reviewer, "files/chunk", selection);
  await reviewer.click("#files-refresh");
  await state(reviewer, "revoked");
  assert.ok(await reviewer.isHidden("#download-original"));
  assert.ok(await reviewer.isVisible("#save-snapshot"));
  await phase("small_revoked");

  mark("files-resume");
  await owner.selectOption("#files-list", { index: 1 });
  await state(owner, "reserved");
  await owner.setInputFiles("#original-input", large.path);
  await owner.click("#prepare-upload");
  await state(owner, "confirm-upload");
  assert.equal(count(calls, "progress"), 0);
  await owner.click("#files-confirm");
  await state(owner, "published", { timeout: 32000 });
  assert.equal(count(calls, "upload"), 11);
  assert.equal(count(calls, "progress"), 9);
  assert.equal(count(calls, "publish"), 2);
  await phase("resumed");
  mark("files-allow-large");
  await owner.click("#allow-original");
  await state(owner, "confirm-allow");
  await owner.click("#files-confirm");
  await state(owner, "available");
  const initial = count(calls, "chunk");
  await reviewer.selectOption("#files-list", { index: 1 });
  await state(reviewer, "available");
  assert.equal(count(calls, "chunk"), initial);
  assert.ok(await reviewer.isHidden("#download-original"));
  await safety();
  mark("files-stream-large");
  const largeRequest = reviewer.waitForRequest(r => r.url().endsWith("/files/chunk"));
  const stored = await streamToFile(reviewer, calls, "large", { bytes: large.entry.bytes, sum: large.sum });
  await stored("saved", 9);
  await phase("streamed");
  mark("files-hold-large");
  await pauseToDisk(reviewer,calls,false);
  for (const page of [owner, reviewer]) await page.click("#files-close");
  return { coordinate:(await largeRequest).postDataJSON(), selection, before:count(calls,"chunk") };
}

// An intentional zero-byte original is valid. Only a checked, authorized
// empty manifest can produce it. A stopped nonempty download left at zero
// bytes is covered independently by the checks above.
async function emptyFile({owner,reviewer,directory,calls,phase,safety,mark}) {
  mark("files-empty");
  const upload=count(calls,"upload"), chunk=count(calls,"chunk"), manifest=count(calls,"manifest");
  const empty=Buffer.alloc(0);
  const entry={name:"Empty.txt",bytes:0,chunksSha256:digest(empty).toString("hex"),note:"Deliberately blank"};
  const doc={...card,entries:[entry]};
  await owner.click("#thread-files");
  await state(owner,"available");
  await owner.setInputFiles("#snapshot-input",file("empty.cyanrex",Buffer.from(JSON.stringify(doc))));
  await state(owner,"select");
  await owner.click("#snapshot-preview");
  await state(owner,"confirm-send");
  await owner.click("#files-confirm");
  await state(owner,"snapshot");
  await owner.setInputFiles("#original-input",file(entry.name,empty));
  await owner.click("#prepare-upload");
  await state(owner,"confirm-upload");
  assert.match(await owner.textContent("#file-bytes"),/^0 B/);
  await owner.click("#files-confirm");
  await state(owner,"published");
  assert.equal(count(calls,"upload"),upload);
  await reviewer.click("#thread-files");
  await state(reviewer,"snapshot");
  assert.equal(await reviewer.textContent("#file-name"),entry.name);
  assert.ok(await reviewer.isHidden("#download-original"));
  await owner.click("#allow-original");
  await state(owner,"confirm-allow");
  await owner.click("#files-confirm");
  await state(owner,"available");
  await reviewer.click("#files-refresh");
  await state(reviewer,"available");
  await reviewer.click("#download-original");
  await state(reviewer,"confirm-download");
  assert.equal(count(calls,"manifest"),manifest);
  const result=await saved(reviewer,"#files-confirm",join(directory,"empty.txt"));
  assert.equal(result.length,0);
  await state(reviewer,"handed");
  assert.equal(count(calls,"manifest"),manifest+1);
  assert.equal(count(calls,"chunk"),chunk);
  for(const page of [owner,reviewer]) await page.click("#files-close");
  await safety();
  await phase("empty_received");
}

export async function resumeFiles({owner,reviewer,previous,phase,calls,large,withdraw,denied,mark,safety,directory,scale}) {
  for(const page of [owner,reviewer]) observe(page,mark);
  const {coordinate,selection,before}=previous;
  mark("files-cold-restart");
  await held(reviewer,"old",1);
  await held(reviewer,"resume",2);
  await reviewer.click("#thread-files");
  await state(reviewer,"available");
  await reviewer.selectOption("#files-list",{index:0});
  await state(reviewer,"revoked");
  for (const button of ["#pick-destination","#download-original","#file-settings"])
    assert.ok(await reviewer.isHidden(button));
  const {index,...old}=selection;
  assert.equal(index,0);
  await denied(reviewer,"files/manifest",old);
  await held(reviewer,"old",1);
  await reviewer.selectOption("#files-list",{index:1});
  await state(reviewer,"available");
  assert.equal(count(calls,"chunk"),before);
  mark("files-change-target");
  const changed=await streamToFile(reviewer,calls,"changed");
  await changed("wrongProgress",0);
  await held(reviewer,"resume",2);
  mark("files-recover");
  const first=reviewer.waitForRequest(r=>r.url().endsWith("/files/chunk"));
  const complete=await streamToFile(reviewer,calls,"resume",{bytes:large.entry.bytes,sum:large.sum});
  await complete("savedParts",7);
  assert.match(await reviewer.textContent("#files-state"),/8 MiB/);
  assert.equal((await first).postDataJSON().index,2);
  await held(reviewer,"resume",8,large.entry.bytes);
  await safety();
  await phase("recovered");
  await reviewer.click("#files-close");
  await emptyFile({owner,reviewer,directory,calls,phase,safety,mark});
  if (scale) {
    const { transfer }=await import("./fileScale.mjs");
    await transfer({owner,reviewer,directory,calls,count,state,phase,safety,mark,describeFailure,scale});
  }
  mark("files-withdraw");
  await withdraw();
  await denied(reviewer, "files/chunk", coordinate);
  await denied(reviewer, "files/status", { thread: coordinate.thread, snapshot_id: coordinate.snapshot_id });
  await denied(reviewer, "files/list", coordinate.thread);
}
