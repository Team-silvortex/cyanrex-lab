// Bounded, same-origin file requests. No grant, credential or location in a URL.
// A transport failure never authorizes replay of a mutation.
import { openCheckpoints } from "./file-checkpoint.js";
import { blockSize, conversationCardLimit, lengthAt, oneSnapshot, parseSnapshot, valid } from "./file-reference.js";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hash = /^[0-9a-f]{64}$/;
const identifier = id => typeof id === "string" && uuid.test(id) && /[1-9a-f]/.test(id);
const fingerprint = id => typeof id === "string" && hash.test(id);
const positive = n => Number.isSafeInteger(n) && n > 0;
const exact = (value, keys) => valid(value && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key)));

export function threadKey(box, entry) {
  valid(box === "inbox" || box === "outbox");
  const { delegation_id, delegation_revision, task_id, task_revision } = entry;
  const peer_id = box === "outbox" ? entry.reviewer_id : entry.owner_id;
  valid([delegation_id,task_id,peer_id].every(identifier) && delegation_revision===1 && positive(task_revision));
  return Object.freeze({schema_version:1,box,delegation_id,delegation_revision,task_id,task_revision,peer_id});
}

async function bounded(response, limit, signal) {
  const reader = response.body.getReader();
  // Bound work even if a stream yields only tiny frames. Copy each frame
  // directly into one buffer so a tiny view cannot pin a large backing store.
  const bytes = new Uint8Array(limit);
  let size = 0, frames = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      valid(++frames <= 16384 && value instanceof Uint8Array && value.length > 0
        && value.length <= limit-size);
      bytes.set(value,size);
      size += value.length;
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  return bytes.subarray(0,size);
}

function checkChunk(response,expected) {
  const {index,manifest,length,pins} = expected;
  const headers = response.headers;
  const file = headers.get("x-cyanrex-file-id"), version = headers.get("x-cyanrex-file-version-id");
  valid(headers.get("content-disposition") === 'attachment; filename="chunk.bin"'
    && headers.get("content-type") === "application/octet-stream" && !headers.has("content-range")
    && !headers.has("content-encoding") && headers.get("content-length") === String(length)
    && headers.get("x-cyanrex-file-transfer-version") === "1"
    && headers.get("x-cyanrex-chunk-index") === String(index)
    && headers.get("x-cyanrex-file-sha256") === manifest.sha256
    && headers.get("x-cyanrex-chunk-sha256") === manifest.chunk_sha256[index]
    && identifier(file) && identifier(version)
    && file === pins.file && version === pins.version);
}

async function call(send,route,payload,signal,bytes,expected) {
  signal.throwIfAborted();
  const headers = { "X-Cyanrex-Platform-Request":"1", "Content-Type":bytes ? "application/octet-stream" : "application/json" };
  if (bytes) headers["X-Cyanrex-Transfer"] = JSON.stringify(payload);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort",abort,{once:true});
  // Final publication rereads all staged bytes and may outlive this client.
  const timer = setTimeout(abort,route === "publish" ? 1800000 : 60000);
  let response;
  try {
    // Firefox and WebKit can also suppress the required POST Origin with
    // no-referrer. Send at most the site origin, never the document path.
    response = await send("/platform/v1/reviews/files/"+route,{
      method:"POST",headers,body:bytes ?? JSON.stringify(payload),signal:controller.signal,
      mode:"same-origin",credentials:"same-origin",referrerPolicy:"strict-origin",redirect:"error",cache:"no-store",
    });
    controller.signal.throwIfAborted();
    if ([401,403,404].includes(response.status)) throw Error("denied");
    if (response.status === 409) throw Error("conflict");
    if (response.status === 503 && !response.redirected && response.headers.get("cache-control") === "no-store")
      throw Error("unavailable");
    valid(response.status === 200 && !response.redirected && response.headers.get("cache-control") === "no-store");
    if (expected) {
      checkChunk(response, expected);
      const data = await bounded(response,expected.length,controller.signal);
      valid(data.length === expected.length);
      return data;
    }
    valid(response.headers.get("content-type") === "application/json");
    const limit = ["list","send","manifest"].includes(route) ? 1152*1024 : 4096;
    const text = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true})
      .decode(await bounded(response,limit,controller.signal));
    const value = JSON.parse(text);
    valid(JSON.stringify(value) === text);
    return value;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort",abort);
    if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
  }
}

export function fileApi(thread, request = fetch, expire = () => {}) {
  const transfers = new WeakMap();
  const send = async (path,options) => {
    const response = await request(path,options);
    // Clear the conversation on loss of Session before waiting for a body
    // or an outstanding destination abort. A card-specific 404 is narrower.
    if (!options.signal.aborted && [401,403].includes(response.status)) expire();
    return response;
  };
  const read = async (route,payload,signal,bytes) => {
    const result = await call(send,route,payload,signal,bytes);
    signal.throwIfAborted();
    exact(result.thread,Object.keys(thread));
    valid(Object.keys(thread).every(key => result.thread[key] === thread[key]));
    if (payload.snapshot_id && route !== "send") valid(result.snapshot_id === payload.snapshot_id);
    return result;
  };
  const cards = async (route,payload,signal) => {
    const data = await read(route,payload,signal);
    exact(data,["thread","cards"]);
    valid(Array.isArray(data.cards) && data.cards.length <= conversationCardLimit);
    const ids = new Set();
    const result = data.cards.map(card => {
      exact(card,["snapshot_id","snapshot"]);
      const id = card.snapshot_id;
      valid(identifier(id) && id[14] === "4" && "89ab".includes(id[19]) && !ids.has(id));
      ids.add(id);
      const doc = parseSnapshot(card.snapshot);
      valid(doc.entries.length === 1 && oneSnapshot(doc,0) === card.snapshot);
      return { id, snapshot:card.snapshot, title:doc.title, entry:doc.entries[0] };
    });
    if (route === "send") valid(result.at(-1)?.id === payload.snapshot_id && result.at(-1).snapshot === payload.snapshot);
    return result;
  };
  const status = async (route,payload,signal) => {
    const result = await read(route,payload,signal);
    const owner = thread.box === "outbox";
    const states = owner ? ["snapshot","reserved","published","available","revoked"] : ["snapshot","available","revoked"];
    valid(states.includes(result.state) && positive(result.expires_at) && result.expires_at <= 253402300799);
    const digest = owner ? result.state !== "snapshot" : result.state === "available";
    exact(result,["thread","snapshot_id","state","expires_at",...digest ? ["sha256"] : []]);
    if (digest) valid(fingerprint(result.sha256));
    if (payload.sha256) valid(result.sha256 === payload.sha256);
    if (route !== "status") {
      const expected = { reserve:"reserved",publish:"published",allow:"available",revoke:"revoked" };
      valid(result.state === expected[route]);
    }
    return result;
  };
  const coordinate = (id,sha256) => ({thread,snapshot_id:id,sha256,confirm:true});
  const block = async (id,sha256,index,signal,data) => {
    const value = await read(data ? "upload" : "progress",{...coordinate(id,sha256),index},signal,data);
    exact(value,["thread","snapshot_id","sha256","index","progress"]);
    valid(value.index === index && value.sha256 === sha256);
    valid(data ? value.progress === "confirmed" : ["confirmed","unknown","missing"].includes(value.progress));
    return value.progress;
  };
  return {
    list: signal => cards("list",thread,signal),
    share: (id,snapshot,signal) => cards("send",{thread,snapshot_id:id,confirm:true,snapshot},signal),
    status: (id,signal) => status("status",{thread,snapshot_id:id},signal),
    reserve: (id,manifest,signal) => status("reserve",{
      ...coordinate(id,manifest.sha256),chunk_sha256:manifest.chunk_sha256,
    },signal),
    progress: (id,sha256,index,signal) => block(id,sha256,index,signal),
    async upload(id,sha256,index,data,signal) {
      signal.throwIfAborted();
      valid(data instanceof Uint8Array && data.byteLength>0 && data.byteLength<=blockSize);
      // Snapshot just this checked view. A binary Blob keeps the network
      // observer from retaining a second copy of every typed-array payload.
      const body=new Blob([data],{type:"application/octet-stream"});
      return block(id,sha256,index,signal,body);
    },
    publish: (id,sha256,signal) => status("publish",coordinate(id,sha256),signal),
    allow: (id,sha256,signal) => status("allow",coordinate(id,sha256),signal),
    revoke: (id,sha256,signal) => status("revoke",coordinate(id,sha256),signal),
    async manifest(id,sha256,signal,expires) {
      const value = await read("manifest",coordinate(id,sha256),signal);
      exact(value,["thread","snapshot_id","sha256","chunk_sha256","file_id","version_id","expires_at"]);
      valid(identifier(value.file_id) && identifier(value.version_id)
        && positive(expires) && expires<=253402300799 && value.expires_at===expires,"denied");
      valid(value.sha256 === sha256 && Array.isArray(value.chunk_sha256)
        && value.chunk_sha256.length <= 16384 && value.chunk_sha256.every(fingerprint));
      const manifest=Object.freeze({sha256,chunk_sha256:Object.freeze(value.chunk_sha256)});
      transfers.set(manifest,{id,next:0,file:value.file_id,version:value.version_id,expires});
      return manifest;
    },
    async prepareProgress(card,manifest,place,signal,verify) {
      const pins=transfers.get(manifest);
      valid(pins && pins.id===card.id && pins.next===0 && !pins.progress && thread.box==="inbox");
      transfers.delete(manifest);
      const scope=[location.origin,thread,pins.id,pins.file,pins.version,pins.expires,
        card.entry.bytes,card.entry.chunksSha256];
      pins.progress=await openCheckpoints(place,scope,manifest,signal,verify);
      signal.throwIfAborted();
      transfers.set(manifest,pins);
      return pins.progress;
    },
    async chunk(card,manifest,index,signal) {
      const pins=transfers.get(manifest);
      valid(pins && card.id===pins.id && index===pins.next && index<manifest.chunk_sha256.length);
      const length=lengthAt(card.entry,index);
      valid(Number.isSafeInteger(length) && length>0);
      // Only the next block of this manifest can be requested. A failed
      // request retires this attempt, including after cancellation.
      transfers.delete(manifest);
      const request=()=>call(send,"chunk",{...coordinate(card.id,manifest.sha256),index},
        signal,undefined,{manifest,index,length,pins});
      const data=await (pins.progress ? pins.progress.block(index,request) : request());
      signal.throwIfAborted();
      if (++pins.next < manifest.chunk_sha256.length) transfers.set(manifest,pins);
      return data;
    },
  };
}
