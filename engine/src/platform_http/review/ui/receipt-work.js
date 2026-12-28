// Mailbox entries and receipts only identify a revision. Each request needs the participant's own Session.
export const selectorKeys = Object.freeze(["schema_version", "delegation_id", "delegation_revision"]);
const summaryKeys = [...selectorKeys, "task_id", "task_revision", "title", "review_state"];
const inboxKeys = [...summaryKeys, "owner_id"];
const outboxKeys = [...summaryKeys, "reviewer_id"];
const decisionKeys = [...selectorKeys, "task_id", "task_revision", "policy", "review_id", "review_revision"];
const statuses = ["draft", "ready", "in_progress", "blocked", "in_review", "cancelled"];
const verdicts = ["approved", "changes_requested", "commented"];
const encoder = new TextEncoder();

export function valid(condition) {
  if (!condition) throw new Error("Invalid review data");
}

export function fields(value, keys) {
  valid(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
}

export function identifier(value) {
  valid(typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
    && /[1-9a-f]/.test(value));
}

function revision(value) { valid(Number.isSafeInteger(value) && value > 0); }

function checkSelector(value) {
  valid(value.schema_version === 1);
  identifier(value.delegation_id);
  revision(value.delegation_revision);
}

export function matchSelector(a, b) { valid(selectorKeys.every(key => a[key] === b[key])); }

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

// Native textarea validity treats spaces as a value. Use the review rule for
// both validation and the message, without trimming a submitted opinion.
export function missingComment(verdict, comment) {
  return verdict !== "approved" && !/[^\p{White_Space}]/u.test(comment);
}

function review(verdict, comment) {
  valid(verdicts.includes(verdict));
  bounded(comment, 8192);
  valid(!/[\x00-\x08\x0b-\x1f\x7f-\x9f]/u.test(comment));
  valid(!missingComment(verdict, comment));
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

export const listedReceipt = row => Object.fromEntries(selectorKeys.map(key => [key, row[key]]));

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

export function checkEntry(item, outgoing) {
  fields(item, outgoing ? outboxKeys : inboxKeys);
  checkSelector(item);
  valid(item.delegation_revision === 1);
  checkSummary(item, outgoing);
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

// Pin the expected task or revision synchronously. Each case returns the only
// reply check that can complete that operation, including its selector check.
export function workReply(action, data, work) {
  switch (action) {
    case "open": case "opinion":
      fields(data, selectorKeys);
      checkSelector(data);
      return (result, signal) => {
        matchSelector(result, data);
        if (action === "open") return checkWork(result, signal);
        checkOpinion(result);
      };
    case "revoke": {
      fields(data, [...selectorKeys, "confirm"]);
      valid(data.confirm === true);
      checkEntry(work, true);
      matchSelector(data, work);
      // The server acknowledges revocation with the next revision of this delegation.
      const next = { ...listedReceipt(work), delegation_revision: data.delegation_revision + 1 };
      return result => {
        matchSelector(result, next);
        fields(result, selectorKeys);
      };
    }
    case "submit": {
      fields(data, [...selectorKeys, "verdict", "comment"]);
      checkSelector(data);
      review(data.verdict, data.comment);
      valid(work?.review_state === "invited");
      matchSelector(data, work);
      identifier(work.task_id);
      revision(work.task_revision);
      versioned(work.policy);
      const expected = { task_id: work.task_id, task_revision: work.task_revision, policy: { ...work.policy } };
      return result => {
        matchSelector(result, data);
        checkOpinion(result);
        matchTask(result, expected);
        valid(result.verdict === data.verdict && result.comment === data.comment);
      };
    }
    case "accept":
    case "acceptance":
      fields(data, action === "accept" ? [...decisionKeys, "confirm"] : decisionKeys);
      checkDecision(data);
      if (action === "accept") valid(data.confirm === true);
      return result => {
        matchSelector(result, data);
        checkAcceptance(result, data);
      };
    default:
      throw new Error("Invalid review action");
  }
}
