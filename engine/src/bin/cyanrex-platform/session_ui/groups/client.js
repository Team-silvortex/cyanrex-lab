import { id, hex, validHome, validRoom, validMessages, validLink } from "./projection.js";

// One proof per read or write. Only a per-operation check may persist after locking.
// A write response can be lost after the host committed. No automatic resubmission.
const errors = new Map([[400,"invalid"],[401,"proof"],[403,"denied"],[409,"stale"],
  [429,"busy"],[507,"full"],[503,"unavailable"]]);
const fail = code => { throw new Error(code); };
const encoder = new TextEncoder();
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256",encoder.encode(value));
  return Array.from(new Uint8Array(bytes),b => b.toString(16).padStart(2,"0")).join("");
}

export function groupClient(signer, origin, storage, send = globalThis.fetch.bind(globalThis), active = () => true) {
  const { actor } = signer;
  const viewer = crypto.randomUUID();
  const controller = new AbortController();
  const outstanding = new Map();
  let authority = null, prefix = null;
  const live = () => { if (controller.signal.aborted || !active()) return fail("locked"); };

  async function post(path, body, cancel) {
    live();
    const signal = AbortSignal.any([controller.signal, cancel, AbortSignal.timeout(20000)].filter(Boolean));
    signal.throwIfAborted();
    const reply = await send("/platform/groups/" + path, {
      method:"POST", credentials:"omit", mode:"same-origin", cache:"no-store", redirect:"error",
      referrerPolicy:"no-referrer", headers:{"Content-Type":"application/json"}, signal, body:JSON.stringify(body),
    });
    live();
    signal.throwIfAborted();
    if (reply.redirected || reply.headers.get("Content-Type") !== "application/json") return fail("unavailable");
    const raw = await reply.text();
    live();
    signal.throwIfAborted();
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data) || JSON.stringify(data) !== raw) return fail("unavailable");
    return { status:reply.status, data };
  }
  function pending() {
    live();
    if (!prefix) return [];
    const checks = new Map(outstanding);
    try {
      for (let n=0; n<storage.length; n++) {
        const key = storage.key(n);
        if (!key?.startsWith(prefix)) continue;
        const operation = key.slice(prefix.length);
        const digest = storage.getItem(key);
        if (!id(operation) || !hex(digest)) return fail("storage");
        if (checks.has(operation) && checks.get(operation)!==digest) return fail("storage");
        checks.set(operation,digest);
      }
      return Array.from(checks,([operation,digest])=>({operation,digest}));
    } catch { return fail("storage"); }
  }
  function remember(check) {
    if (!prefix || !id(check.operation)) return fail("invalid");
    const key = prefix + check.operation;
    try {
      if (outstanding.has(check.operation) || storage.getItem(key) !== null) return fail("storage");
      storage.setItem(key,check.digest);
      if (storage.getItem(key) !== check.digest) return fail("storage");
      outstanding.set(check.operation,check.digest);
    } catch { return fail("storage"); }
  }
  function forget(check) {
    live();
    if (!prefix || !id(check.operation) || !hex(check.digest)) return fail("invalid");
    const key = prefix + check.operation;
    try {
      if (storage.getItem(key) === check.digest) storage.removeItem(key);
      if (outstanding.get(check.operation)===check.digest) outstanding.delete(check.operation);
    } catch { return fail("storage"); }
  }
  function matches(check, data) {
    return data.operation === check.operation && data.digest === check.digest &&
      Object.keys(data).sort().join() === "digest,operation,result";
  }
  async function exchange(command, cancel) {
    live();
    const payload = JSON.stringify(command);
    if (!authority && command.kind !== "home") return fail("unavailable");
    const challenge = await post("challenge",{actor},cancel).catch(() => fail("unavailable"));
    live();
    cancel?.throwIfAborted();
    const proof = challenge.data;
    if (challenge.status !== 200) return fail("unavailable");
    if (proof.actor !== actor || proof.origin !== origin || !id(proof.authority)
      || (authority && proof.authority !== authority)) return fail("changed");
    const signed = await signer.sign(proof,payload).catch(() => fail("proof"));
    const check = command.kind === "change" ? {operation:command.operation,digest:await digest(payload)} : null;
    live();
    if (check) remember(check);
    // A signed send can release text even if its local reply never arrives.
    // It has no local ledger operation. The sender reconciles the original instead.
    const uncertain=check ? "unknown" :
      command.kind==="exchange" && command.step.type==="send" ? "linkSendUnknown" : "unavailable";
    const {status, data} = await post("request",signed,cancel).catch(() => fail(uncertain));
    live();
    if (status !== 200) {
      if (errors.has(status) && data.error === errors.get(status) && Object.keys(data).length === 1) {
        if (check) forget(check);
        return fail(data.error);
      }
      return fail(uncertain);
    }
    if (check) {
      if (!matches(check,data) || data.result !== "committed") return fail("unknown");
      try { forget(check); } catch { return fail("unknown"); }
    }
    if (command.kind === "home") {
      if (!validHome(data,actor)) return fail("unavailable");
      const owner = await digest(JSON.stringify(["cyanrex.group-check",1,origin,proof.authority,actor]));
      live();
      if (authority && authority !== proof.authority) return fail("changed");
      authority = proof.authority;
      prefix = "cyanrex.group.v1." + owner + ".";
    }
    return data;
  }
  return Object.freeze({
    actor,
    get authority() { return authority; },
    pending, forget,
    async home() { return exchange({kind:"home"}); },
    async open(group) {
      const data = await exchange({kind:"open",group});
      if (!validRoom(data,group,actor)) return fail("unavailable");
      return data;
    },
    async sync(room, cancel) {
      const {group,me:term,version,messages}=room;
      const after=messages.at(-1)?.message || null;
      const data=await exchange({kind:"sync",group,term,version,after},cancel);
      if (data.group!==group || data.term!==term || data.after!==after || data.version!==version
        || typeof data.changed!=="boolean"
        || (data.changed ? "messages" in data : !validMessages(data.messages,messages))) return fail("unavailable");
      return data;
    },
    async link(room, step, cancel) {
      if (!room.exchange || room.me!==room.owner || room.delivery_paused) return fail("denied");
      const data=await exchange({
        kind:"exchange",group:room.group,term:room.me,audience:room.audience,viewer,step,
      },cancel);
      const releasing=step.type==="send";
      const invalid=releasing?"linkSendUnknown":"unavailable";
      if (!validLink(data,room,actor,authority) || (releasing && data.phase!=="sending")) return fail(invalid);
      if (data.phase==="preview" && await digest(data.text)!==data.note.digest) return fail("unavailable");
      if (["offered","approved","sending","sent","checking","unknown","confirmed"].includes(data.phase)) {
        const original=room.messages.find(p=>p.message===data.note.message && p.sender.term===room.me
          && !p.on_behalf && !p.source);
        if (!original || encoder.encode(original.text).length!==data.note.bytes
          || await digest(original.text)!==data.note.digest) return fail(invalid);
      }
      live();
      cancel?.throwIfAborted();
      return data;
    },
    async read(room, archive) {
      const data = await exchange({kind:"read",group:room.group,term:room.me,archive});
      if (data.group !== room.group || data.term !== room.me || data.archive !== archive) return fail("unavailable");
      if (data.trial !== null && !id(data.trial)) return fail("unavailable");
      return { copy:data.copy, trial:data.trial };
    },
    async change(command) {
      if (command.kind !== "change" || !id(command.operation)) return fail("invalid");
      return command.action.type==="quote"
        ? exchange({...command,action:{...command.action,viewer}}) : exchange(command);
    },
    async check(check) {
      const data = await exchange({kind:"receipt",operation:check.operation,digest:check.digest});
      if (!matches(check,data)) return fail("unavailable");
      if (data.result !== "committed") return "unknown";
      forget(check);
      return data.result;
    },
    close() { controller.abort(); outstanding.clear(); signer.close(); },
  });
}
