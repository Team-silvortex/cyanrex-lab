// One foreground operation at a time. Only the native tools access keys or the registry.
// Claims and the book shown here are snapshots. The CLI rechecks identity and revisions.
import {parseIdentity} from "./panel.mjs";
import {parsePairLine} from "./pair-codec.mjs";

export function validLocalPath(text) {
  return typeof text === "string" && text.startsWith("/") && text.length <= 4096
    && new TextEncoder().encode(text).length <= 4096 && !/[\p{Cc}\p{Cs}\\]/u.test(text)
    && text.slice(1).split("/").every(part => part && part !== "." && part !== "..");
}
export const validProfile = (dir, pin) => validLocalPath(dir) && typeof pin === "string" && /^[0-9a-f]{64}$/.test(pin);
const eligible = entry => ["active", "needs_approval"].includes(entry?.state);
const activeCount = book => book.peers.filter(p => p.state === "active").length;
const find = (book, pin) => book.peers.find(p => p.node_fingerprint === pin);

function matchesChange(run, row) {
  const {book, target} = run;
  const rotation = run.mode === "rotate-local";
  if (row.revision !== book.revision + 1 || (row.local_node !== book.local_node) !== rotation
      || row.peers.length !== book.peers.length) return false;
  return book.peers.every((old, i) => {
    const next = row.peers[i];
    const expected = rotation ? (old.state === "active" ? "needs_approval" : old.state)
      : old.node_fingerprint === target ? "revoked" : old.state;
    return next.node_fingerprint === old.node_fingerprint && next.state === expected
      && next.protocol === old.protocol && next.successor === old.successor;
  });
}

function validRow(run, row) {
  if (row.kind !== run.expect) return false;
  const {book, local, mode, target, choice, confirm, replace} = run;
  switch (row.kind) {
    case "identity": return true;
    case "registry":
      if (mode === "show") return row.local_node === local;
      if (mode === "init") return row.local_node === local && row.revision === 0;
      return matchesChange(run, row);
    case "ready": return row.port === Number(choice.listen.split(":")[1]);
    case "approval": return true;
    case "review":
      return row.local_node === local && row.peer_node === choice.pin && row.protocol === choice.protocol
        && row.revision === book.revision && row.replace === replace && row.confirm_existing === confirm;
    case "confirm_rotation":
      return row.local_node === local && row.revision === book.revision
        && row.active_peers_requiring_approval === activeCount(book);
    case "confirm_revoke":
      return row.local_node === local && row.peer_node === target && row.revision === book.revision;
    case "saved":
    case "confirmed_existing":
      return row.local_node === local && row.peer_node === choice.pin
        && row.revision === book.revision + Number(!confirm);
    default: return false;
  }
}

export class PairPanel {
  #ids;
  #launch;
  #discovery;
  #notify;
  #clock;
  #run = null;
  #dir = null;
  #pin = null;
  #book = null;
  #knownRegistry = false;
  state = Object.freeze({phase:"idle"});

  constructor(identity, launch, discovery, notify, ms) {
    this.#ids = parseIdentity(identity);
    this.#launch = launch;
    this.#discovery = discovery;
    this.#notify = notify;
    this.#clock = ms;
  }

  get busy() { return !!this.#run; }
  get restoring() { return !!this.#run?.restorePin; }
  get secondsLeft() {
    const r = this.#run;
    return r ? Math.max(0, Math.ceil((r.deadline - this.#clock()) / 1000)) : 0;
  }
  get cancellable() {
    const r = this.#run;
    return !!r && !r.write && !r.retired && !r.final && !r.eof;
  }
  get pin() { return this.#pin; }
  get book() { return this.#book; }
  get loadedDirectory() { return !this.busy && this.book ? this.#dir : null; }
  get canInitialize() { return !!this.#pin && !this.#knownRegistry && !this.busy; }

  recordSource(local) {
    if (this.pin && this.pin !== local) return "mismatch";
    if (this.busy || !this.pin || !this.book) return "unloaded";
    return this.book.local_node === local ? "loaded" : "mismatch";
  }

  // Compare the exact claim against this node's last completed read. Names, addresses and
  // successor pointers cannot establish continuity. This result never authorizes pairing.
  recognize(choice) {
    if (!choice) return {state:"unavailable"};
    const source = this.recordSource(choice.local);
    if (source !== "loaded") return {state:source};
    const record = find(this.book, choice.pin);
    if (!record) return {state:"unpaired"};
    const {state, protocol} = record;
    const conflict = (state === "active" && protocol !== choice.protocol)
      || (state === "needs_approval" && protocol > choice.protocol);
    return {state, protocol, conflict};
  }

  #show(phase, row = null) {
    this.state = Object.freeze({phase, row:row && Object.freeze(row)});
    this.#notify(this.state);
  }
  reset() {
    if (this.busy) return false;
    this.#dir = this.#pin = this.#book = null;
    this.#knownRegistry = false;
    this.#show("idle");
    return true;
  }
  // This is a remembered existing registry. Neither step may create or repair it.
  restore(dir, pin) {
    if (this.busy || this.state.phase !== "idle" || !validProfile(dir, pin)) return false;
    this.#dir = dir;
    this.#knownRegistry = true;
    return this.#start("identity-show", "identity", [], {restorePin:pin});
  }
  open(dir, create = false) {
    if (this.busy || !validLocalPath(dir) || typeof create !== "boolean") return false;
    if (this.#dir !== dir) this.#knownRegistry = false;
    this.#pin = this.#book = null;
    this.#dir = dir;
    return this.#start(create ? "identity-init" : "identity-show", "identity", [], {write:create});
  }
  registry(create = false) {
    if (this.busy || !this.pin || typeof create !== "boolean" || (create && !this.canInitialize)) return false;
    this.#book = null;
    return this.#start(create ? "init" : "show", "registry", [], {write:create});
  }
  manage(target = null) {
    if (this.busy || !this.book || (target === null ? this.#discovery.busy : !eligible(find(this.book,target))))
      return false;
    const args = ["--revision", String(this.book.revision)];
    if (target === null) return this.#start("rotate-local", "confirm_rotation", args);
    return this.#start("revoke","confirm_revoke",[...args,"--peer-node",target],{target});
  }
  pair(choice, {role, pin, ca, cert, key, replace = "", confirm = false}) {
    if (this.busy || !this.book || !this.#discovery.current(choice) || this.pin !== choice.local
        || pin !== choice.pin || typeof confirm !== "boolean" || typeof replace !== "string") return false;
    const prior = find(this.book, pin);
    if (confirm) {
      if (replace || prior?.state !== "active" || prior.protocol !== choice.protocol) return false;
    } else if (replace) {
      const old = find(this.book, replace);
      if (prior || !eligible(old) || old.protocol > choice.protocol) return false;
    } else if (prior && (prior.state !== "needs_approval" || prior.protocol > choice.protocol)) return false;
    const [ip, localPort] = choice.listen.split(":");
    const [peer, remotePort] = choice.endpoint.split(":");
    const accept = role === "accept-lan";
    const port = accept ? localPort : remotePort;
    if (Number(port) < 1024) return false;
    if (accept ? !choice.acceptsPairing || !validLocalPath(cert) || !validLocalPath(key) || cert === key
      : role !== "connect-lan" || !validLocalPath(ca)) return false;
    const args = ["--peer-node",pin,"--protocol",String(choice.protocol),"--port",port,
      "--interface",choice.network,"--address",ip,"--peer-address",peer];
    if (accept) args.push("--cert",cert,"--key",key);
    else args.push("--instance",choice.instance,"--ca",ca);
    if (replace) args.push("--replace",replace);
    if (confirm) args.push("--confirm-existing",String(this.book.revision));
    return this.#start(role, accept ? "ready" : "review", args, {choice, replace:replace || null, confirm});
  }

  #start(mode, expect, args, options = {}) {
    const now = this.#clock();
    const run = {mode, expect, local:this.pin, book:this.book, last:now,
      deadline:now + (mode === "connect-lan" ? 42000 : 10000), ...options};
    const argv = [mode,...this.#ids,"--directory",this.#dir];
    if (run.local) argv.push("--local-node",run.local);
    this.#run = run;
    try {
      run.child = this.#launch([...argv,...args], {
        line: line => this.#line(run,line),
        fault: () => this.#retire(run,"failed"),
        eof: () => this.#eof(run),
        closed: status => this.#closed(run,status),
      });
    } catch {
      this.#run = null;
      this.#show(run.restorePin ? "restoreFailed" : "unavailable");
      return false;
    }
    this.#show(options.write ? "writing" : options.choice ? "connecting" : "reading");
    return true;
  }

  #line(run, line) {
    if (this.#run !== run || run.retired) return;
    this.tick();
    if (run.retired) return;
    let row;
    try { row = parsePairLine(line); } catch { return this.#retire(run,"failed"); }
    if (run.eof || !validRow(run,row)) return this.#retire(run,"failed");
    run.expect = null;
    switch (row.kind) {
      case "ready":
        run.deadline = run.last + 95000; // Up to 60s for a peer and 30s for TLS.
        run.expect = "review";
        break;
      case "review":
      case "confirm_rotation":
      case "confirm_revoke":
        run.deadline = run.last + 120000;
        break;
      case "approval":
        // Keep the original deadline. The native proof clock is authoritative.
        break;
      default:
        run.final = row;
        run.deadline = Math.min(run.deadline,run.last + 3000);
        this.#show("draining");
        return;
    }
    this.#show(row.kind,row);
  }

  // Every rendered prompt is a single-use capability in this view, even for identical text.
  respond(prompt, text) {
    const run = this.#run;
    this.tick();
    if (!run || run.retired || run.eof || run.expect || this.state !== prompt
        || typeof text !== "string") return false;
    const row = prompt.row;
    let command;
    switch (prompt.phase) {
      case "confirm_revoke":
      case "confirm_rotation":
        if (text !== (run.target ?? run.local)) return false;
        command = (run.target ? "revoke " : "rotate ") + text;
        run.write = true;
        run.expect = "registry";
        break;
      case "review":
        if (text !== row.comparison_code) return false;
        command = (run.replace ? "replace " + run.replace : run.confirm ? "confirm-existing" : "approve") + " " + text;
        run.expect = "approval";
        run.signed = true;
        break;
      case "approval":
        if (!/^[0-9a-f]{128}$/.test(text) || text === row.signature) return false;
        command = "peer " + text;
        run.write = !run.confirm;
        run.expect = run.confirm ? "confirmed_existing" : "saved";
        break;
      default: return false;
    }
    if (run.write) run.deadline = run.last + 10000; // Bounded wait for the write receipt only.
    this.#show(run.write ? "writing" : "checking");
    try {
      if (run.child.send(command) !== true) throw new Error();
    } catch {
      this.#retire(run,"failed");
      return false;
    }
    return true;
  }

  cancel() {
    if (this.cancellable || this.restoring) this.#retire(this.#run,"cancelled");
  }
  #retire(run, reason) {
    if (this.#run !== run || run.retired) return;
    run.retired = run.write ? "unknown" : run.signed ? "interrupted" : reason;
    this.#show("draining");
    // Lost replies do not roll back a write. Allow the writer to finish before forcing exit.
    if (run.write && run.last < run.deadline) run.child.stop();
    else this.#abort(run);
  }
  #abort(run) {
    if (run.aborted) return;
    run.aborted = true;
    run.child.abort();
  }
  #eof(run) {
    if (run !== this.#run || run.retired) return;
    run.eof = true;
    run.deadline = Math.min(run.deadline,this.#clock()+3000);
    this.#show("draining");
  }
  tick() {
    const run = this.#run;
    if (!run) return;
    const now = this.#clock();
    if (!Number.isFinite(now) || now < run.last || now >= run.deadline) {
      this.#retire(run,"timeout");
      this.#abort(run);
    }
    run.last = now;
  }

  #closed(run, status) {
    if (run !== this.#run) return;
    this.tick();
    this.#run = null;
    if (run.retired || status !== 0 || !run.final) {
      if (run.restorePin) {
        this.#show(run.retired === "cancelled" ? "cancelled" : "restoreFailed");
        return;
      }
      const phase = run.retired ?? (run.write ? "unknown" : run.signed ? "interrupted"
        : status === 77 ? "identityError" : run.mode === "show" ? "noBook" : "failed");
      if (phase === "unknown") this.#book = this.#pin = null;
      else if (phase !== "cancelled") this.#book = null;
      this.#show(phase);
      return;
    }
    const row = run.final;
    // A clean identity exit allows only the pinned read. Do not publish a pin
    // to the announcement form until the registry has also exited cleanly.
    if (run.restorePin && row.kind === "identity") {
      if (row.node_fingerprint !== run.restorePin) return this.#show("restoreChanged");
      this.#start("show", "registry", [], {restorePin:run.restorePin, local:run.restorePin});
      return;
    }
    if (row.kind === "identity") this.#pin = row.node_fingerprint;
    if (row.kind === "registry") {
      row.peers.forEach(Object.freeze);
      Object.freeze(row.peers);
      this.#book = row;
      this.#knownRegistry = true;
      this.#pin = row.local_node;
    }
    if (row.kind === "saved") this.#book = null; // Refresh explicitly before any further decision.
    const phase = ({"rotate-local":"rotated",revoke:"revoked"})[run.mode] ?? row.kind;
    this.#show(run.restorePin ? "restored" : phase, row);
  }
}
