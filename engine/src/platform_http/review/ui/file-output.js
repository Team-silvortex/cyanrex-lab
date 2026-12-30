// Bound the in-memory option on phones. Bigger originals require a streaming
// destination. A link click is only a browser handoff, never a disk receipt.
import { blockSize, readBlock, valid } from "./file-reference.js";

export const browserLimit = 32*1024*1024;
export function handoff(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  link.rel = "noopener";
  try { link.click(); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 30000); }
}

export function browserOutput(entry, save = handoff) {
  valid(entry.bytes <= browserLimit, "needsPicker");
  const name=browserName(entry);
  const parts = [];
  let total = 0, done = false;
  return {
    async write(bytes) {
      valid(!done && total + bytes.length <= entry.bytes);
      parts.push(new Blob([bytes]));
      total += bytes.length;
    },
    async close() {
      valid(!done && total === entry.bytes);
      done = true;
      const output = new Blob(parts,{type:"application/octet-stream"});
      parts.length = 0;
      save(output,name);
    },
    async abort() { done = true; parts.length = 0; },
  };
}

// A save picker can clear an existing file before returning the handle.
// Ask for a user-selected directory instead. Never use a remote basename or
// treat a subdirectory supplied in a snapshot as a target.
const common = /\.(?:pdf|txt|md|csv|json|png|jpg|jpeg|heic|webp|gif|avif|mov|mp4|mkv|webm|m4a|mp3|wav|flac|ogg|zip|tar|gz|7z|bin)$/i;
export const progressFolder="Cyanrex-parts";
export function localName(input,entry,sha256) {
  valid(typeof input==="string" && /^[a-f0-9]{64}$/.test(sha256),"badName");
  if (!input) return "Cyanrex-"+sha256.slice(0,12)+(entry.name.match(common)?.[0].toLowerCase()??".bin");
  valid(input.trim()===input && input.length<=128 && new TextEncoder().encode(input).length<=240 &&
    !/^[.]|[.]$|[\\/:<>"|?*\x00-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff\ud800-\udfff]/u.test(input) &&
    !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(input) &&
    input.toLowerCase()!==progressFolder.toLowerCase(),"badName");
  return common.test(input) ? input : input+".bin";
}

// The name suggested to browser downloads follows the same extension
// rules as a manual direct save. Unusable display names stay on the card.
export function browserName(entry) {
  try { return localName(entry.name,entry,entry.chunksSha256); }
  catch (error) {
    if (error?.message!=="badName") throw error;
    return localName("",entry,entry.chunksSha256);
  }
}

export async function outputFile(target,name,signal,{create=false,collision="occupied"}={}) {
  signal.throwIfAborted();
  try { return await target.getFileHandle(name,create ? {create:true} : undefined); }
  catch (error) {
    if (!create && error?.name==="NotFoundError") return null;
    // The name may belong to a subdirectory, including one created while
    // the user was reading the confirmation. Do not treat it as absent.
    if (error?.name==="TypeMismatchError") throw Error(collision);
    throw error;
  } finally { signal.throwIfAborted(); }
}

export async function pickDestination(name,keep,signal,pick=options=>window.showDirectoryPicker(options)) {
  signal.throwIfAborted();
  const target=await pick({mode:"readwrite"});
  const file=await outputFile(target,name,signal);
  if (file) valid(file.name===name && (await file.getFile()).size===0,"occupied");
  signal.throwIfAborted();
  return {target,folder:target.name,name,keep,file};
}

// Writing and committing the expected byte count is insufficient evidence
// for a direct save. Reopen exactly the selected file and compare each local
// block to the same checked manifest. No remote requests or whole-file buffer.
export function openOriginal(place,signal,entry,manifest,progress) {
  const chunks=manifest.chunk_sha256;
  valid(chunks.length===Math.ceil(entry.bytes/blockSize));
  return openSelected(place,signal,entry.bytes,async file=>{
    progress(0);
    for (let i=0;i<chunks.length;i++) {
      await readBlock(file,entry,i,signal,chunks[i]);
      signal.throwIfAborted();
      progress(Math.min((i+1)*blockSize,entry.bytes));
    }
  });
}

export async function openSelected(place,signal,length,readback) {
  const {target,name,folder}=place;
  valid(Number.isSafeInteger(length) && length>=0);
  valid(target.name===folder,"occupied");
  const current=await outputFile(target,name,signal);
  valid(place.file ? current && await place.file.isSameEntry(current) : current===null,"occupied");
  signal.throwIfAborted();
  const file=current ?? await outputFile(target,name,signal,{create:true});
  const writer=await openDestination({file,name},signal);
  let committed=false;
  async function reopen() {
    const saved=await outputFile(target,name,signal,{collision:"unconfirmed"});
    valid(target.name===folder && saved?.name===name && await file.isSameEntry(saved),"unconfirmed");
    const snapshot=await saved.getFile();
    signal.throwIfAborted();
    valid(snapshot.size===length,"unconfirmed");
    return snapshot;
  }
  return {
    write:bytes=>writer.write(bytes),
    // A late read error cannot roll back or delete the user's committed file.
    async abort(){ if (!committed) await writer.abort(); },
    async close(){
      const latest=await outputFile(target,name,signal);
      valid(target.name===folder && latest && await file.isSameEntry(latest) &&
        (await file.getFile()).size===0,"occupied");
      signal.throwIfAborted();
      await writer.close();
      committed=true;
      const saved=await reopen();
      if (readback) {
        await readback(saved);
        valid((await reopen()).lastModified===saved.lastModified,"unconfirmed");
      }
    },
  };
}

export async function openDestination(place, signal) {
  signal.throwIfAborted();
  const {file,name} = place;
  valid(file.name === name && (await file.getFile()).size === 0, "occupied");
  signal.throwIfAborted();
  const writer = await file.createWritable({keepExistingData:false,mode:"exclusive"});
  // Some providers can change a selected entry while permission UI is open.
  try {
    signal.throwIfAborted();
    valid(file.name === name && (await file.getFile()).size === 0, "occupied");
    signal.throwIfAborted();
    return writer;
  } catch (error) {
    try { await writer.abort(); } catch { throw Error("unconfirmed"); }
    throw error;
  }
}
