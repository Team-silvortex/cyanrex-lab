// Child of groupLink.mjs only. Local decisions arrive over fixture IPC. The
// connected peer socket carries a notice or a single text exchange and its receipt.
import { Socket } from "node:net";
import { groupClient } from "../../../engine/src/bin/cyanrex-platform/session_ui/groups/client.js";
import { unlockCredential } from "../../../engine/src/bin/cyanrex-platform/session_ui/groups/credential.js";
import { exchangeDesk } from "./groupExchange.mjs";

const fail = code => { throw new Error(code); };
if (!process.send) fail("fixture");
const counters = { bodies: 0, writes: 0, checks: 0 };
let local, desk, wire, fault, heldPost, running = false;

async function holdLocalPost() {
  heldPost = Promise.withResolvers();
  const timer = setTimeout(() => heldPost.resolve(false), 10000);
  try {
    process.send({ event: "signed" });
    if (!await heldPost.promise) fail("fixture");
  } finally {
    clearTimeout(timer);
    heldPost = null;
  }
}

function receiptStore() {
  const entries = new Map();
  return {
    get length() { return entries.size; },
    key: n => [...entries.keys()][n],
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  };
}

async function start({ origin, file, phrase, group }) {
  if (local || !/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(origin) || new URL(origin).origin !== origin) fail("fixture");
  const signer = await unlockCredential(file, phrase);
  let eligible = () => false;
  local = groupClient(signer, origin, receiptStore(), async (path, options) => {
    if (!["/platform/groups/challenge", "/platform/groups/request"].includes(path)) fail("fixture");
    const request = path.endsWith("/request") ? JSON.parse(JSON.parse(options.body).payload) : null;
    if (request && !["home", "open", "receipt", "change"].includes(request.kind)) fail("fixture");
    if (request?.kind === "change") {
      if (fault === "hold-local-post") await holdLocalPost();
      if (request.group !== group || request.action.type !== "post" || request.action.mandate !== null
        || !eligible()) fail("approval");
      counters.writes++;
    }
    if (request?.kind === "receipt") counters.checks++;
    const result = await fetch(origin + path, { ...options, headers: { ...options.headers, Origin: origin } });
    if (fault === "lose-local-reply" && request?.kind === "change" && result.status === 200) {
      await result.arrayBuffer();
      fail("unknown");
    }
    return result;
  });
  await local.home();
  desk = exchangeDesk({
    actor: local.actor, authority: local.authority,
    open: local.open, pending: local.pending, check: local.check,
    async change(command, active) {
      eligible = active;
      try { return await local.change(command); }
      finally { eligible = () => false; }
    },
  }, group);
}

async function* frames(socket) {
  let bytes = Buffer.alloc(0);
  for await (const chunk of socket) {
    // Even a fully escaped message is bounded. No multiplexing or pipelining.
    if (bytes.length + chunk.length > 6 * 4096 + 256) fail("frame");
    bytes = Buffer.concat([bytes, chunk]);
    const end = bytes.indexOf(10);
    if (end < 0) continue;
    if (end !== bytes.length - 1) fail("frame");
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, end));
    const value = JSON.parse(raw);
    if (JSON.stringify(value) !== raw) fail("frame");
    bytes = Buffer.alloc(0);
    yield value;
  }
}

async function transfer(type, input) {
  if (!wire || running) fail("fixture");
  running = true;
  fault = type === "receive" ? input : null;
  const socket = wire, stream = frames(socket);
  const read = async () => (await stream.next()).value || fail("link");
  const write = frame => new Promise((resolve, reject) => socket.write(JSON.stringify(frame) + "\n",
    error => error ? reject(new Error("link")) : resolve()));
  try {
    if (type === "offer") {
      const notice = await desk.offer();
      await write(notice);
      if (await read() !== notice.round) fail("frame");
      return notice.round;
    }
    if (type === "review") {
      const round = await desk.review(input.local, input.remote, await read());
      await write(round);
      return round;
    }
    if (type === "send") {
      const packet = await desk.release(await read());
      if (packet) {
        counters.bodies++;
        await write(packet);
        desk.confirm(await read());
      }
    } else {
      const response = await desk.ready();
      await write(response);
      if (!response.receipt) {
        const ack = await desk.record(await read());
        if (fault === "lose-peer-ack") fail("link");
        await write(ack);
      }
    }
    return desk.state;
  } finally {
    socket.destroy();
    await stream.return();
    running = false;
    fault = null;
    wire = null;
  }
}

async function dispatch(type, input, socket) {
  switch (type) {
    case "start": return start(input);
    case "scope": return desk.scope();
    case "stats": return { ...counters, state: desk.state };
    case "select": return (await desk.select(input.local, input.remote, input.message)).round;
    case "accept": return desk.accept(input);
    case "withdraw": return desk.withdraw();
    case "resume":
      if (!heldPost) fail("fixture");
      heldPost.resolve(input === true);
      return;
    case "attach":
      if (wire || !(socket instanceof Socket) || socket.localAddress !== "127.0.0.1"
        || socket.remoteAddress !== "127.0.0.1") fail("fixture");
      wire = socket;
      socket.on("error", () => socket.destroy());
      socket.setTimeout(15000, () => socket.destroy());
      return;
    case "detach": wire?.destroy(); wire = null; return;
    case "offer":
    case "review":
    case "send":
    case "receive": return transfer(type, input);
    default: fail("fixture");
  }
}

const codes = new Set(["owner", "scope", "approval", "selection", "withdrawn", "frame", "conflict",
  "changed", "fixture", "denied", "stale", "invalid", "proof", "unavailable", "storage", "unknown",
  "link", "busy", "full", "locked"]);
const disconnected = new Set(["ECONNRESET", "EPIPE", "ERR_STREAM_PREMATURE_CLOSE", "ERR_SOCKET_CLOSED"]);
process.on("message", async ({ id, type, input }, socket) => {
  try {
    const value = await dispatch(type, input, socket);
    if (process.connected) process.send({ id, value });
  } catch (e) {
    const error = codes.has(e?.message) ? e.message : disconnected.has(e?.code) ? "link" : "fixture";
    if (process.connected) process.send({ id, error });
  }
});
process.once("disconnect", () => {
  heldPost?.resolve(false);
  desk?.withdraw();
  local?.close();
  wire?.destroy();
});
// A terminal interrupt can reach an entire foreground process group.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, () => {
  if (process.connected) process.disconnect();
});
