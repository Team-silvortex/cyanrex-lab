// The panel stays open across runs. Each explicitly reviewed run owns exactly one child.
import { WatchModel, exact, positive, matches, distinct, endpoint, capability } from "./model.mjs";

function requireValue(valid, code) {
  if (!valid) throw new Error(code);
}

export function parseIdentity(args) {
  const id = value => matches(value, /^[1-9]\d{0,9}$/) && Number(value) < 4294967295;
  requireValue(args.length === 6 && args[0] === "--uid" && id(args[1])
    && args[2] === "--gid" && id(args[3]) && args[4] === "--groups"
    && typeof args[5] === "string" && args[5].length <= 2048, "identity");
  const groups = args[5] === "none" ? [] : args[5].split(",");
  requireValue(groups.length <= 128 && groups.every((v, i) =>
    id(v) && (!i || Number(v) > Number(groups[i - 1]))), "identity");
  return Object.freeze([...args]);
}

// Only preview the public, direct IPv4 profile. Rust independently checks the original bytes,
// process identity, lease, selected interface and packet size before publication.
function declaration(raw) {
  requireValue(typeof raw === "string" && raw.length <= 4096 && !/[^\r\n\t -~]/.test(raw), "declaration");
  let ad;
  try { ad = JSON.parse(raw); } catch { throw new Error("declaration"); }
  requireValue(exact(ad, ["schema_version", "node_fingerprint", "authority_id", "protocol",
    "offered_capabilities", "required_capabilities", "issued_at", "expires_at", "hints"])
    && ad.schema_version === 1 && matches(ad.node_fingerprint, /^[0-9a-f]{64}$/)
    && matches(ad.authority_id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/)
    && ad.authority_id !== "00000000-0000-0000-0000-000000000000"
    && exact(ad.protocol, ["min", "max"]) && positive(ad.protocol.min, 65535)
    && positive(ad.protocol.max, 65535) && ad.protocol.min <= ad.protocol.max
    && distinct(ad.offered_capabilities, 0, 16, capability)
    && distinct(ad.required_capabilities, 0, 16, capability)
    && ad.required_capabilities.every(c => ad.offered_capabilities.includes(c))
    && positive(ad.issued_at) && positive(ad.expires_at)
    && ad.expires_at > ad.issued_at && ad.expires_at - ad.issued_at <= 300
    && distinct(ad.hints, 1, 1, h => exact(h, ["kind", "address"])
      && h.kind === "direct" && endpoint(h.address))
    && JSON.stringify(ad) === raw.replace(/[ \r\n\t]/g, ""), "declaration");
  return ad;
}

export function prepare(identity, input, now) {
  const {network, host, instance, duration, advertisement} = input;
  const label = v => matches(v, /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
  requireValue(matches(network, /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,14}$/), "network");
  requireValue(label(host) && label(instance), "labels");
  requireValue(positive(duration, 120) && duration >= 4, "duration");
  const ad = declaration(advertisement);
  requireValue(Number.isFinite(now) && now >= ad.issued_at && ad.expires_at - now >= duration + 3, "expired");
  const address = ad.hints[0].address;
  const [ip, port] = address.split(":");
  const args = Object.freeze(["watch-lan", ...parseIdentity(identity), "--interface", network,
    "--address", ip, "--timeout-ms", "2000", "--instance", instance, "--host", host,
    "--port", port, "--ttl", String(duration), "--advertisement", advertisement,
    "--duration-seconds", String(duration)]);
  return Object.freeze({args, endpoint: address, network, instance, host, duration,
    acceptsPairing: ad.required_capabilities.length === 0,
    fingerprint: ad.node_fingerprint, authority: ad.authority_id, expires: ad.expires_at, issued: ad.issued_at});
}

export class Panel {
  #identity;
  #launch;
  #notify;
  #unix;
  #ms;
  #review = null;
  #run = null;

  constructor(identity, launch, notify, unix, ms) {
    this.#identity = parseIdentity(identity);
    this.#launch = launch;
    this.#notify = notify;
    this.#unix = unix;
    this.#ms = ms;
    this.state = {phase: "idle", candidates: []};
  }

  get busy() { return this.#run !== null; }

  #show(phase, candidates = []) {
    this.state = {phase, candidates};
    if (this.#run?.selected) this.current(this.#run.selected);
    this.#notify(this.state);
  }

  // A row is a route proposal, never an approval. A fresh discovery run or any missing,
  // ambiguous or changed observation retires the selection even if it later reappears.
  select(peer) {
    const run = this.#run;
    if (!run || !this.state.candidates.includes(peer) || peer.connection_hints.length !== 1)
      return null;
    const {network, fingerprint: local, endpoint: listen, acceptsPairing} = run.ticket;
    const endpoint = peer.connection_hints[0];
    if (peer.claimed_node_fingerprint === local || endpoint.split(":")[0] === listen.split(":")[0])
      return null;
    run.snapshot = JSON.stringify(peer);
    run.selected = Object.freeze({network, local, listen, acceptsPairing, endpoint,
      pin: peer.claimed_node_fingerprint, protocol: peer.negotiated_protocol, instance: peer.instance,
      expires: peer.advertisement_expires_at});
    return this.current(run.selected) ? run.selected : null;
  }

  current(choice) {
    const run = this.#run;
    if (!choice || !run || choice !== run.selected) return false;
    const now = this.#unix();
    const matches = this.state.candidates.filter(peer => peer.instance === choice.instance
      || peer.claimed_node_fingerprint === choice.pin || peer.connection_hints.includes(choice.endpoint));
    if (this.state.phase === "active" && now >= run.ticket.issued
        && now < Math.min(run.expires, choice.expires) && this.#ms() < run.deadline
        && matches.length === 1 && JSON.stringify(matches[0]) === run.snapshot) return true;
    run.selected = null;
    return false;
  }

  review(input) {
    requireValue(!this.busy, "busy");
    this.#review = null;
    this.#review = prepare(this.#identity, input, this.#unix());
    return this.#review;
  }

  discard() { this.#review = null; }

  confirm(ticket) {
    if (!ticket || this.busy || this.#review !== ticket) return false;
    this.discard();
    const now = this.#unix();
    if (!Number.isFinite(now) || now < ticket.issued || ticket.expires - now < ticket.duration + 3) {
      this.#show("expired");
      return false;
    }
    const run = {
      model: new WatchModel(), deadline: this.#ms() + (ticket.duration + 8) * 1000,
      ticket, expires: ticket.expires, stopping: false, aborting: false, draining: false,
    };
    this.#run = run;
    try {
      run.child = this.#launch(ticket.args, {
        line: text => this.#line(run, text),
        eof: () => this.#drain(run),
        fault: () => this.#abort(run),
        closed: code => this.#closed(run, code),
      });
    } catch {
      this.#run = null;
      this.#show("unavailable");
      return false;
    }
    this.#show("starting");
    return true;
  }

  #line(run, text) {
    if (this.#run !== run || run.aborting) return;
    this.tick();
    if (run.aborting) return;
    let row;
    try { row = run.model.accept(text); } catch { this.#abort(run); return; }
    if (row.outcome !== null) {
      this.#drain(run);
    } else if (!run.stopping) {
      this.#show(row.phase, row.candidates ?? []);
    }
  }

  #drain(run) {
    if (run !== this.#run || run.aborting || run.draining) return;
    run.draining = true;
    run.deadline = Math.min(run.deadline, this.#ms() + 3000);
    this.#show("draining");
  }

  #closed(run, code) {
    if (this.#run !== run) return;
    this.tick();
    this.#run = null;
    if (!run.aborting && code === 0) {
      try {
        const final = run.model.finish(true);
        this.#show(final.phase);
        return;
      } catch { /* A zero exit without a matching final row still fails. */ }
    }
    if (!run.aborting && code === 77) this.#show("identity");
    else if (!run.aborting && code === 64) this.#show("invalid");
    else this.#show("failed");
  }

  stop() {
    const run = this.#run;
    if (!run || run.stopping || run.aborting || run.draining) return;
    run.stopping = true;
    run.deadline = Math.min(run.deadline, this.#ms() + 3000);
    this.#show("stopping");
    try { run.child.stop(); } catch { this.#abort(run); }
  }

  #abort(run) {
    if (run !== this.#run || run.aborting) return;
    run.aborting = true;
    this.#show("aborting");
    run.child.abort();
  }

  tick() {
    const run = this.#run;
    if (run && (this.#ms() >= run.deadline || this.#unix() >= run.expires)) this.#abort(run);
  }
}
