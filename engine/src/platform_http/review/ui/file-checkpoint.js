// Opt-in only. A checkpoint directory is a user-kept plaintext copy of
// verified blocks, never a grant or a final file. Do not retain handles,
// follow remote names, enumerate a project or delete an unknown entry.
import { blockSize, valid, verifyBlock } from "./file-reference.js";
import { openSelected, progressFolder } from "./file-output.js";

const tag = "cyanrex-index.cyanrex-part";
const encoder = new TextEncoder();

async function lookup(directory, name, signal) {
  signal.throwIfAborted();
  let handle;
  try {
    handle=await directory.getFileHandle(name);
  } catch (error) {
    if (error?.name==="NotFoundError") return null;
    throw error;
  } finally { signal.throwIfAborted(); }
  valid(handle.name===name,"wrongProgress");
  const file=await handle.getFile();
  signal.throwIfAborted();
  return file;
}

async function create(directory, name, bytes, signal) {
  signal.throwIfAborted();
  // Treat the marker and every retained block like a new destination.
  // If the name appears between lookup and creation, leave it alone.
  const writer = await openSelected({target:directory,folder:directory.name,name},signal,bytes.length);
  try {
    await writer.write(bytes);
    signal.throwIfAborted();
    await writer.close();
  } catch (error) {
    try { await writer.abort(); } catch { throw Error("unconfirmed"); }
    throw error;
  }
  signal.throwIfAborted();
}

async function checkFolder(place, scope, manifest, signal) {
  signal.throwIfAborted();
  const {directory,target,name} = place;
  const child=await target.resolve(directory);
  valid(child?.length===1 && child[0]===progressFolder,"wrongProgress");
  // The selected basename participates in the binding. The browser does
  // not disclose an absolute path. Always require a fresh destination pick.
  const key = encoder.encode(JSON.stringify([1,scope,manifest.sha256,name]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",key));
  const marker = encoder.encode("Cyanrex parts v1\n"+Array.from(digest,n=>n.toString(16).padStart(2,"0")).join("")+"\n");
  const existing = await lookup(directory,tag,signal);
  if (existing) {
    valid(existing.size===marker.length,"wrongProgress");
    const bytes = new Uint8Array(await existing.arrayBuffer());
    valid(bytes.length===marker.length && marker.every((byte,i)=>bytes[i]===byte),"wrongProgress");
  } else {
    // Inspect only whether this is an empty directory. Never adopt an
    // unrelated tree, even if some files happen to match a block digest.
    valid((await directory.keys().next()).done,"wrongProgress");
    await create(directory,tag,marker,signal);
  }
  signal.throwIfAborted();
}

export async function openCheckpoints(place,scope,manifest,signal,verify) {
  const directory=place.directory;
  const chunks=manifest.chunk_sha256;
  valid(chunks.length>1 && chunks.length<=16384 && typeof verify==="function");
  await checkFolder(place,scope,manifest,signal);
  let next=0,reused=0;
  return {
    get reused(){ return reused; },
    async block(index,request) {
      signal.throwIfAborted();
      valid(index===next && index<chunks.length);
      next=-1; // one in flight, retire on any uncertain result
      // The last block is always freshly authorized and never checkpointed.
      if (index===chunks.length-1) return request();
      const name="cyanrex-"+String(index).padStart(5,"0")+".cyanrex-part";
      const existing=await lookup(directory,name,signal);
      let bytes;
      if (existing && existing.size!==0) {
        valid(existing.size===blockSize,"mismatch");
        await verify();
        signal.throwIfAborted();
        bytes=new Uint8Array(await existing.arrayBuffer());
      } else {
        bytes=await request();
      }
      // The assembler separately verifies its input and the full digest.
      await verifyBlock(bytes,blockSize,chunks[index],signal);
      // A crash can leave an empty entry. Fetch that block normally, without
      // overwriting anything found on disk. No auto-repair or implicit retry.
      if (!existing) await create(directory,name,bytes,signal);
      else if (existing.size) reused+=bytes.length;
      signal.throwIfAborted();
      next=index+1;
      return bytes;
    },
  };
}
