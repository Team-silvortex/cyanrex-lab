// Synthetic two-process fixture. The test connects *both* ends and retires
// the listener before handing off sockets. Neither desk accepts an address.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { createConnection, createServer } from "node:net";
import { phrase } from "./groupPages.mjs";

export async function groupPeer(t, host, owner, group) {
  const child = fork(new URL("./groupPeer.mjs", import.meta.url), [], {
    env: { LANG: "C" }, execArgv: [], stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const exit = once(child, "exit");
  const pending = new Map();
  let next = 0, closing, signed;
  function finish(id, error, value) {
    const wait = pending.get(id);
    if (!wait) return;
    pending.delete(id);
    clearTimeout(wait.timer);
    if (error) wait.reject(new Error(error));
    else wait.resolve(value);
  }
  child.on("message", ({ id, error, value, event }) => {
    if (event === "signed") signed?.resolve(true);
    else finish(id, error, value);
  });
  child.once("exit", () => { for (const id of pending.keys()) finish(id, "exit"); });
  function call(type, input, socket) {
    return new Promise((resolve, reject) => {
      if (closing || !child.connected) return reject(new Error("closed"));
      const id = ++next;
      const timer = setTimeout(() => { finish(id, "deadline"); child.kill("SIGKILL"); }, 30000);
      pending.set(id, { timer, resolve, reject });
      child.send({ id, type, input }, socket, error => { if (error) finish(id, "ipc"); });
    });
  }
  // Test-only barrier over local IPC. Never put a callback or a request
  // to change membership on the link between the two groups.
  async function receive(fault) {
    if (!fault?.beforeLocalPost) return call("receive", fault);
    assert.ok(!signed);
    signed = Promise.withResolvers();
    const done = call("receive", "hold-local-post");
    try {
      assert.ok(await Promise.race([signed.promise, done.then(() => false)]));
      let proceed = false;
      try {
        await fault.beforeLocalPost();
        proceed = true;
      } finally { await call("resume", proceed); }
      return await done;
    } finally { signed = null; }
  }
  async function stop() {
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    try {
      if (child.connected) child.disconnect();
      const [code, signal] = await exit;
      assert.equal(code, 0);
      assert.equal(signal, null);
      assert.equal(pending.size, 0);
    } finally { clearTimeout(timer); }
  }
  const close = () => closing ??= stop();
  t.after(close);
  await call("start", { origin: host.origin, file: owner.file, phrase, group });
  return Object.freeze({
    pid: child.pid, close,
    scope: () => call("scope"),
    stats: () => call("stats"),
    select: (local, remote, message) => call("select", { local, remote, message }),
    accept: round => call("accept", round),
    withdraw: () => call("withdraw"),
    attach: socket => call("attach", null, socket),
    offer: () => call("offer"),
    review: (local, remote) => call("review", { local, remote }),
    send: () => call("send"),
    receive,
    detach: () => call("detach"),
  });
}

async function pair() {
  const server = createServer({ pauseOnConnect: true });
  server.maxConnections = 1;
  const sockets = new Set();
  const signal = AbortSignal.timeout(5000);
  server.on("connection", socket => sockets.add(socket));
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening", { signal });
    const accepted = once(server, "connection", { signal });
    const a = createConnection({ host: "127.0.0.1", port: server.address().port });
    sockets.add(a);
    const [[b]] = await Promise.all([accepted, once(a, "connect", { signal })]);
    assert.equal(a.localPort, b.remotePort);
    assert.equal(a.remotePort, b.localPort);
    assert.equal(b.remoteAddress, "127.0.0.1");
    assert.equal(sockets.size, 2);
    return [a, b];
  } catch (error) {
    for (const socket of sockets) socket.destroy();
    throw error;
  } finally {
    server.close();
  }
}

async function exchange(sender, recipient, run) {
  const [a, b] = await pair();
  try {
    await Promise.all([sender.attach(a), recipient.attach(b)]);
    const results = await Promise.allSettled(run());
    const errors = results.filter(item => item.status === "rejected").map(item => item.reason);
    if (errors.length) throw errors.find(e => e.message !== "link") || errors[0];
    assert.equal(results[0].value, results[1].value);
    return results[0].value;
  } finally {
    a.destroy();
    b.destroy();
    await Promise.all([sender.detach(), recipient.detach()]);
  }
}

// Notices cross a separate short-lived connection. The local operator must
// still accept the round ID on the receiving side before a body is eligible.
export function announce(sender, recipient, from, to) {
  return exchange(sender, recipient, () => [sender.offer(), recipient.review(to, from)]);
}

export async function reconcile(sender, recipient, fault) {
  const status = await exchange(sender, recipient, () => [sender.send(), recipient.receive(fault)]);
  assert.equal(status, "confirmed");
}
