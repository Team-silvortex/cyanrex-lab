// A single cyanrex-discovery watch stream. No clocks, I/O or connection authority.
const reportKeys = [
  "schema_version", "kind", "snapshot_only", "verified", "name_ownership_verified",
  "revision", "phase", "candidates", "outcome", "withdrawal_sent",
];
const candidateKeys = [
  "verified", "instance", "claimed_node_fingerprint", "claimed_authority_id",
  "negotiated_protocol", "compatible_capabilities", "connection_hints", "advertisement_expires_at",
];

export function exact(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function positive(value, maximum = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= 1 && value <= maximum;
}

export function matches(value, pattern) {
  return typeof value === "string" && pattern.test(value);
}

export function distinct(values, minimum, maximum, check) {
  return Array.isArray(values) && values.length >= minimum && values.length <= maximum
    && values.every(check) && new Set(values).size === values.length;
}

export function endpoint(value) {
  if (!matches(value, /^(?:(?:0|[1-9]\d{0,2})\.){3}(?:0|[1-9]\d{0,2}):[1-9]\d{0,4}$/)) return false;
  const [address, port] = value.split(":");
  const octets = address.split(".").map(Number);
  const [a, b] = octets;
  return Number(port) <= 65535 && octets.every(n => n <= 255)
    && (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
}

export function capability(value) {
  return typeof value === "string" && value.length <= 128
    && /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+$/.test(value);
}

function candidate(value) {
  return exact(value, candidateKeys) && value.verified === false
    && matches(value.instance, /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/)
    && matches(value.claimed_node_fingerprint, /^[0-9a-f]{64}$/)
    && matches(value.claimed_authority_id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/)
    && value.claimed_authority_id !== "00000000-0000-0000-0000-000000000000"
    && positive(value.negotiated_protocol, 65535)
    && distinct(value.compatible_capabilities, 0, 16, capability)
    && distinct(value.connection_hints, 1, 8, endpoint)
    && positive(value.advertisement_expires_at);
}

function report(row) {
  if (!exact(row, reportKeys) || row.schema_version !== 1 || row.kind !== "unverified_lan_watch"
      || row.snapshot_only !== true || row.verified !== false || row.name_ownership_verified !== false
      || !positive(row.revision) || row.withdrawal_sent !== (row.phase === "withdrawn")) return false;
  if (row.phase === "active") {
    return row.outcome === null && Array.isArray(row.candidates)
      && row.candidates.length <= 64 && row.candidates.every(candidate);
  }
  if (row.candidates !== null) return false;
  switch (row.phase) {
    case "probing":
    case "stopping":
      return row.outcome === null;
    case "withdrawn":
      return row.outcome === "withdrawn";
    case "conflict":
      return ["existing_response", "competing_probe", "conflict"].includes(row.outcome);
    default:
      return false;
  }
}

function parse(line) {
  // Every allowed value is ASCII. Count the newline consumed by the reader, too.
  if (typeof line !== "string" || line.length >= 256 * 1024 || /[^\t -~]/.test(line)) return null;
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    return null;
  }
  // The validated fields contain no whitespace or escapes. A round trip rejects
  // repeated keys and lossy numbers that JSON.parse alone would silently accept.
  if (!report(row) || JSON.stringify(row) !== line.replace(/[ \t]/g, "")) return null;
  return row;
}

export class WatchModel {
  #revision = 0;
  #activeSeen = false;
  #stopping = false;
  #terminal = null;
  #closed = false;

  #reject() {
    this.#closed = true;
    this.#terminal = null;
    throw new Error("Invalid LAN watch stream");
  }

  accept(line) {
    if (this.#closed || this.#terminal) this.#reject();
    const row = parse(line);
    if (!row || row.revision <= this.#revision
        || (this.#revision && row.phase === "probing")
        || (this.#stopping && row.outcome === null)
        || (this.#activeSeen && row.phase === "conflict" && row.outcome !== "conflict")) this.#reject();

    this.#revision = row.revision;
    if (row.phase === "active") this.#activeSeen = true;
    if (row.phase === "stopping") this.#stopping = true;
    if (row.outcome !== null) this.#terminal = Object.freeze(row);
    return row;
  }

  finish(success) {
    if (this.#closed || success !== true || !this.#terminal) this.#reject();
    this.#closed = true;
    return this.#terminal;
  }
}
