// Mailbox entries and receipts only identify a revision. Each request needs the participant's own Session.
const selectorKeys = ["schema_version", "delegation_id", "delegation_revision"];
export const reviewPageSize = 4;
const summaryKeys = [...selectorKeys, "task_id", "task_revision", "title", "review_state"];
const inboxKeys = [...summaryKeys, "owner_id"];
const outboxKeys = [...summaryKeys, "reviewer_id"];
const decisionKeys = [...selectorKeys, "task_id", "task_revision", "policy", "review_id", "review_revision"];
const statuses = ["draft", "ready", "in_progress", "blocked", "in_review", "cancelled"];
const verdicts = ["approved", "changes_requested", "commented"];
const encoder = new TextEncoder();

function valid(condition) {
  if (!condition) throw new Error("Invalid review data");
}

function fields(value, keys) {
  valid(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
}

function identifier(value) {
  valid(typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
    && /[1-9a-f]/.test(value));
}

function revision(value) {
  valid(Number.isSafeInteger(value) && value > 0);
}

function checkSelector(value) {
  valid(value.schema_version === 1);
  identifier(value.delegation_id);
  revision(value.delegation_revision);
}

function matchSelector(a, b) {
  valid(selectorKeys.every(key => a[key] === b[key]));
}

export function parseReceipt(text) {
  valid(typeof text === "string" && text.length <= 4096);
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error("Invalid receipt"); }
  fields(parsed, selectorKeys);
  checkSelector(parsed);
  // Only whitespace-free ASCII keys and UUIDs are valid. Keep indentation from copied
  // owner receipts, but reject duplicate properties, escaped keys and rounded numbers.
  valid(JSON.stringify(parsed) === text.replace(/[ \r\n\t]/g, ""));
  return parsed;
}

function bounded(value, limit) {
  valid(typeof value === "string" && value.length <= limit && !/[\ud800-\udfff]/u.test(value)
    && encoder.encode(value).length <= limit);
}

function title(value) {
  bounded(value, 256);
  valid(/[^\p{White_Space}]/u.test(value) && !/\p{Cc}/u.test(value));
}

function versioned(value, namespace = "") {
  fields(value, ["name", "version"]);
  qualified(value.name, namespace);
  revision(value.version);
}

function qualified(value, namespace) {
  valid(typeof value === "string" && value.length <= 128 && value.startsWith(namespace)
    && /^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)+$/.test(value));
}

function review(verdict, comment) {
  valid(verdicts.includes(verdict));
  bounded(comment, 8192);
  valid(!/[\x00-\x08\x0b-\x1f\x7f-\x9f]/u.test(comment));
  valid(verdict === "approved" || /[^\p{White_Space}]/u.test(comment));
}

export function submission(selector, verdict, comment) {
  fields(selector, selectorKeys);
  checkSelector(selector);
  review(verdict, comment);
  return { ...selector, verdict, comment };
}

function checkDecision(value) {
  checkSelector(value);
  identifier(value.task_id);
  revision(value.task_revision);
  versioned(value.policy);
  identifier(value.review_id);
  revision(value.review_revision);
}

function checkOpinion(opinion) {
  fields(opinion, [...decisionKeys, "reviewer_id", "verdict", "comment"]);
  checkDecision(opinion);
  identifier(opinion.reviewer_id);
  review(opinion.verdict, opinion.comment);
}

export function decision(opinion) {
  checkOpinion(opinion);
  valid(opinion.verdict === "approved");
  return Object.fromEntries(decisionKeys.map(key => [key, key === "policy" ? { ...opinion.policy } : opinion[key]]));
}

function checkDefinition(value) {
  fields(value, ["schema_version", "reference", "title", "summary", "evidence_schema", "assessment_policy"]);
  valid(value.schema_version === 1);
  title(value.title);
  bounded(value.summary, 2048);
  const ref = value.reference;
  fields(ref, ["package", "name", "version"]);
  versioned(ref.package);
  const namespace = ref.package.name + ".";
  qualified(ref.name, namespace);
  revision(ref.version);
  if (value.evidence_schema !== null || value.assessment_policy !== null) {
    versioned(value.evidence_schema, namespace);
    versioned(value.assessment_policy, namespace);
  }
}

function checkBinding(item, input, workspace) {
  fields(item, ["kind", "filename", "language", "artifact"]);
  valid(item.kind === "text" && typeof item.filename === "string" && item.filename.length > 0
    && item.filename.length <= 128 && item.filename !== "." && item.filename !== ".."
    && !/[\p{Cc}/\\\ud800-\udfff]/u.test(item.filename)
    && typeof item.language === "string" && /^[a-z][a-z0-9_+.-]{0,63}$/.test(item.language));
  const pin = item.artifact;
  fields(pin, ["workspace", "artifact_id", "revision_id", "sha256"]);
  fields(pin.workspace, ["authority_id", "workspace_id"]);
  identifier(pin.workspace.authority_id);
  identifier(pin.workspace.workspace_id);
  valid(pin.workspace.authority_id === workspace.authority_id && pin.workspace.workspace_id === workspace.workspace_id);
  valid(pin.artifact_id === input.artifact_id && pin.revision_id === input.revision_id && pin.sha256 === input.sha256);
}

// Do not interpret untyped Artifact bytes as text, HTML, images or URLs.
export function inputBytes(input) {
  const encoded = input.bytes_base64;
  valid(typeof encoded === "string" && encoded.length <= Math.ceil(1048576 / 3) * 4);
  const binary = atob(encoded);
  valid(binary.length <= 1048576 && btoa(binary) === encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function listedReceipt({ schema_version, delegation_id, delegation_revision }) {
  return { schema_version, delegation_id, delegation_revision };
}

export function listedVerdict({ review_state }) {
  if (review_state === "accepted") return "approved";
  return verdicts.includes(review_state) ? review_state : null;
}

function checkSummary(work, outgoing = false) {
  identifier(work.task_id);
  revision(work.task_revision);
  identifier(outgoing ? work.reviewer_id : work.owner_id);
  title(work.title);
  valid(["read_only", "invited"].includes(work.review_state)
    || (outgoing ? listedVerdict(work) !== null : work.review_state === "submitted"));
}

function checkPage(page, sent, outgoing) {
  fields(page, ["schema_version", "offset", "next_offset", "items"]);
  valid(page.schema_version === 1 && page.offset === sent.offset);
  valid(page.next_offset === null || (page.next_offset === sent.offset + reviewPageSize && page.next_offset <= 252));
  valid(Array.isArray(page.items) && page.items.length <= reviewPageSize);
  const participant = outgoing ? "reviewer_id" : "owner_id";
  const seen = new Set();
  for (const item of page.items) {
    fields(item, outgoing ? outboxKeys : inboxKeys);
    checkSelector(item);
    valid(item.delegation_revision === 1 && !seen.has(item.delegation_id));
    // Both pages show the other member of the configured pair once in their header.
    valid(item[participant] === page.items[0][participant]);
    if (outgoing && sent.reviewer_id) valid(item.reviewer_id === sent.reviewer_id);
    seen.add(item.delegation_id);
    checkSummary(item, outgoing);
  }
}

async function checkWork(work, signal) {
  fields(work, [...inboxKeys, "definition", "policy", "status", "manifest", "inputs"]);
  checkSummary(work);
  valid(statuses.includes(work.status));
  if (work.review_state === "read_only") valid(work.policy === null);
  else versioned(work.policy);
  if (work.definition !== null) checkDefinition(work.definition);
  const { inputs, manifest } = work;
  valid(Array.isArray(inputs) && inputs.length <= 32);
  if (manifest !== null) {
    fields(manifest, ["schema_version", "title", "payload"]);
    valid(manifest.schema_version === 1 && manifest.title === work.title
      && Array.isArray(manifest.payload) && manifest.payload.length === inputs.length);
  }
  const seen = new Set();
  for (const [i, input] of inputs.entries()) {
    signal?.throwIfAborted();
    fields(input, ["artifact_id", "revision_id", "sha256", "bytes_base64"]);
    identifier(input.artifact_id);
    identifier(input.revision_id);
    valid(!seen.has(input.artifact_id) && typeof input.sha256 === "string" && /^[0-9a-f]{64}$/.test(input.sha256));
    seen.add(input.artifact_id);
    const bytes = inputBytes(input);
    if (manifest) {
      checkBinding(manifest.payload[i], input, manifest.payload[0].artifact.workspace);
      valid(bytes.byteLength <= 256 * 1024);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      valid(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(text));
    }
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    valid(Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("") === input.sha256);
  }
}

function matchTask(a, b) {
  valid(a.task_id === b.task_id && a.task_revision === b.task_revision
    && a.policy.name === b.policy.name && a.policy.version === b.policy.version);
}

function checkAcceptance(result, sent) {
  fields(result, [...decisionKeys, "accepted_at"]);
  checkDecision(result);
  matchTask(result, sent);
  valid(result.review_id === sent.review_id && result.review_revision === sent.review_revision);
  const at = result.accepted_at;
  valid(typeof at === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(at)
    && new Date(at).toISOString().slice(0, 19) === at.slice(0, 19));
}

function validateRequest(action, data, work, listed) {
  switch (action) {
    case "inbox":
    case "outbox":
      if (action === "outbox" && listed) {
        fields(data, ["schema_version", "offset", "reviewer_id"]);
        identifier(data.reviewer_id);
      } else fields(data, ["schema_version", "offset"]);
      valid(data.schema_version === 1 && Number.isSafeInteger(data.offset) && !Object.is(data.offset, -0)
        && data.offset >= 0 && data.offset <= 252 && data.offset % reviewPageSize === 0);
      return;
    case "open":
    case "opinion":
      fields(data, selectorKeys);
      checkSelector(data);
      return;
    case "submit":
      fields(data, [...selectorKeys, "verdict", "comment"]);
      checkSelector(data);
      review(data.verdict, data.comment);
      valid(work?.review_state === "invited");
      matchSelector(data, work);
      identifier(work.task_id);
      revision(work.task_revision);
      versioned(work.policy);
      // Pin the observed task before yielding to the network.
      return { task_id: work.task_id, task_revision: work.task_revision, policy: { ...work.policy } };
    case "accept":
    case "acceptance":
      fields(data, action === "accept" ? [...decisionKeys, "confirm"] : decisionKeys);
      checkDecision(data);
      if (action === "accept") valid(data.confirm === true);
      return;
    default:
      throw new Error("Invalid review action");
  }
}

async function readReply(response, limit, signal) {
  const reader = response.body?.getReader();
  try {
    valid(reader && !response.redirected && response.status === 200);
    valid(/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get("content-type")));
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    const chunks = [];
    let total = 0;
    while (true) {
      signal?.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      valid(total <= limit && chunks.length < 65536);
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    const text = chunks.join("");
    const parsed = JSON.parse(text);
    // Axum emits compact serde_json. Round-trip before trusting any revision or pin:
    // preserving even whitespace inside comments, while rejecting duplicate fields.
    valid(JSON.stringify(parsed) === text);
    return parsed;
  } finally {
    if (reader) void reader.cancel().catch(() => {});
  }
}

export async function request(action, data, signal, expectedWork, listed = false) {
  try {
    signal?.throwIfAborted();
    const sent = structuredClone(data);
    const expected = validateRequest(action, sent, expectedWork, listed);
    const body = JSON.stringify(sent);
    valid(encoder.encode(body).length <= 32 * 1024);
    const response = await fetch("/platform/v1/reviews/" + action, {
      method: "POST", mode: "same-origin", credentials: "same-origin", cache: "no-store",
      redirect: "error", referrerPolicy: "same-origin", body, signal,
      headers: { "Content-Type": "application/json", "X-Cyanrex-Platform-Request": "1" },
    });
    // Up to 32 one-MiB Artifacts with Base64 overhead, ordered metadata and definition.
    const result = await readReply(response, action === "open" ? 44 * 1024 * 1024 : 32 * 1024, signal);
    const listing = action === "inbox" || action === "outbox";
    if (!listing) matchSelector(result, sent);
    if (listing) checkPage(result, sent, action === "outbox");
    else if (action === "open") await checkWork(result, signal);
    else if (action === "opinion" || action === "submit") {
      checkOpinion(result);
      if (expected) {
        matchTask(result, expected);
        valid(result.verdict === sent.verdict && result.comment === sent.comment);
      }
    } else checkAcceptance(result, sent);
    signal?.throwIfAborted();
    return result;
  } catch {
    // Never display raw request, decoder or parser errors, which may contain private values.
    throw new Error("Review request failed");
  }
}
