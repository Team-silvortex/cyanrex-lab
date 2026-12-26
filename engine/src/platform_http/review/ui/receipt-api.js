// Mailbox entries and receipts only identify a revision. Each request needs the participant's own Session.
const selectorKeys = ["schema_version", "delegation_id", "delegation_revision"];
export const reviewPageSize = 4;
export const messageLimit = 100;
const messagePageSize = 20;
export const messageBytes = 2000;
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

function revision(value) { valid(Number.isSafeInteger(value) && value > 0); }

function checkSelector(value) {
  valid(value.schema_version === 1);
  identifier(value.delegation_id);
  revision(value.delegation_revision);
}

function matchSelector(a, b) { valid(selectorKeys.every(key => a[key] === b[key])); }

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

export function validMessage(text) {
  return typeof text === "string" && text.length <= messageBytes && /[^\p{White_Space}]/u.test(text)
    && !/[\x00-\x08\x0b-\x1f\x7f-\x9f\ud800-\udfff]/u.test(text) && encoder.encode(text).length <= messageBytes;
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

function checkEntry(item, outgoing) {
  fields(item, outgoing ? outboxKeys : inboxKeys);
  checkSelector(item);
  valid(item.delegation_revision === 1);
  checkSummary(item, outgoing);
}

// The ledger uses whole Unix seconds. Canonical UTC strings also compare in time order.
function activityTime(value, floor = "1970-01-01T00:00:00Z") {
  valid(typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)
    && new Date(value).toISOString() === value.slice(0, 19) + ".000Z" && value >= floor);
  return value;
}

function checkActivity(item, outgoing, threads, messages, conversation = false) {
  const issued = activityTime(item.issued_at);
  if (item.kind === "revoked") {
    fields(item, ["kind", "delegation_id", "delegation_revision", "reviewer_id", "issued_at", "revoked_at"]);
    valid(!conversation && outgoing && item.delegation_revision === 2);
    identifier(item.delegation_id);
    identifier(item.reviewer_id);
    return { row: item, latest: activityTime(item.revoked_at, issued) };
  }
  const keys = ["kind", "entry", "issued_at", "reviewed_at", "accepted_at"];
  if (threads) keys.push("unread");
  if (messages) keys.push("text_unread");
  if (conversation) keys.push("last_message_at");
  fields(item, keys);
  valid(item.kind === "active");
  const row = item.entry;
  checkEntry(row, outgoing);
  let latest = issued;
  if (row.review_state === "submitted" || listedVerdict(row)) latest = activityTime(item.reviewed_at, latest);
  else valid(item.reviewed_at === null);
  if (row.review_state === "accepted") latest = activityTime(item.accepted_at, latest);
  else valid(item.accepted_at === null);
  // Owners receive an opinion. Their own invitation and acceptance cannot create unread messages.
  if (threads) valid(typeof item.unread === "boolean" && (!outgoing || !item.unread || item.reviewed_at !== null));
  if (messages) valid(typeof item.text_unread === "boolean");
  if (conversation) {
    valid(!item.text_unread || item.last_message_at !== null);
    latest = item.last_message_at === null ? issued : activityTime(item.last_message_at, issued);
  }
  return { row, latest };
}

function checkPage(page, sent, action, threads, messages) {
  const activity = action === "activity" || action === "conversations";
  const outgoing = (activity ? sent.box : action) === "outbox";
  const keys = ["schema_version", "offset", "next_offset", "items"];
  if (activity) {
    keys.push("box");
    valid(page.box === sent.box);
  }
  fields(page, keys);
  valid(page.schema_version === 1 && page.offset === sent.offset);
  valid(page.next_offset === null || (page.next_offset === sent.offset + reviewPageSize && page.next_offset <= 252));
  valid(Array.isArray(page.items) && page.items.length <= reviewPageSize);
  const participant = outgoing ? "reviewer_id" : "owner_id";
  const seen = new Set();
  let peer = sent.reviewer_id, previous;
  for (const item of page.items) {
    let row = item;
    if (activity) {
      const current = checkActivity(item, outgoing, threads, messages, action === "conversations");
      row = current.row;
      if (previous) valid(current.latest < previous.latest ||
        (current.latest === previous.latest && row.delegation_id > previous.row.delegation_id));
      previous = current;
    } else checkEntry(row, outgoing);
    peer ??= row[participant];
    valid(row[participant] === peer && !seen.has(row.delegation_id));
    seen.add(row.delegation_id);
  }
}

export function checkedConversations(reply, sent, listed = false) {
  validateRequest("conversations", sent, undefined, listed, true, { messages: true, live: true });
  checkPage(reply, sent, "conversations", true, true);
  return reply;
}

function checkMessages(rows, item, first = 1) {
  valid(Array.isArray(rows) && Number.isSafeInteger(first) && first >= 1 && first + rows.length - 1 <= messageLimit);
  const seen = new Set();
  let unread = false;
  for (const [i, row] of rows.entries()) {
    fields(row, ["sequence", "message_id", "own", "text", "sent_at", "unread"]);
    identifier(row.message_id);
    valid(!seen.has(row.message_id) && row.sequence === i + first && validMessage(row.text));
    seen.add(row.message_id);
    activityTime(row.sent_at, item.issued_at);
    valid(typeof row.own === "boolean" && typeof row.unread === "boolean");
    // The read position advances only over incoming texts, independently of system events.
    if (row.own) valid(!row.unread);
    else {
      valid(!unread || row.unread);
      unread = row.unread;
    }
  }
  return unread;
}

function checkOverlap(rows, history) {
  if (!history.length) return;
  const byId = new Map(history.map(row => [row.message_id, row.sequence]));
  for (const row of rows) {
    valid(!byId.has(row.message_id) || byId.get(row.message_id) === row.sequence);
    const old = history[row.sequence - history[0].sequence];
    if (old) valid(row.message_id === old.message_id && row.text === old.text && row.sent_at === old.sent_at
      && row.own === old.own && (!row.unread || old.unread));
  }
}

function checkProgress({ total, readThrough, firstUnread }, count, read, first) {
  if (total !== undefined) position(total, count);
  if (readThrough !== undefined) position(readThrough, read);
  if (firstUnread === null && total !== undefined) valid(first === null || first > total);
  if (firstUnread != null && read < firstUnread) valid(first === firstUnread);
  // A newer receipt must point to a previously unread incoming text or a new arrival.
  if (readThrough !== undefined && read > readThrough && firstUnread !== undefined) {
    valid(firstUnread === null ? total === undefined || read > total : read >= firstUnread);
  }
}

function checkTranscript(reply, sent, options) {
  const { history = [], live } = options;
  const rows = reply.messages;
  valid(checkMessages(rows, reply.item) === reply.item.text_unread);
  checkMessages(history, reply.item, live ? history[0]?.sequence : 1);
  if (live) checkProgress(options, rows.length, rows.findLast(row => !row.own && !row.unread)?.sequence ?? 0,
    rows.find(row => row.unread)?.sequence ?? null);
  const last = Math.max(history.at(-1)?.sequence ?? 0, live ? options.total ?? 0 : 0);
  valid(rows.length >= last);
  checkOverlap(rows, history);
  if (sent.through !== undefined) valid(rows.every(row => row.sequence > sent.through || !row.unread));
  if (sent.message_id !== undefined) valid(rows.some(row => row.sequence > last
    && row.message_id === sent.message_id && row.own && row.text === sent.text));
}

function checkThreadItem(reply, sent, expected, messages, advance = false, first = false) {
  valid(reply.schema_version === 1 && reply.box === sent.box);
  const item = reply.item;
  checkActivity(item, sent.box === "outbox", true, messages);
  valid(item.kind === "active");
  matchSelector(item.entry, sent);
  const from = expected.entry.review_state, to = item.entry.review_state;
  // The first mailbox read has a complete, validated entry but no timeline yet.
  if (first) {
    valid(Object.keys(expected.entry).every(key => item.entry[key] === expected.entry[key]));
    return item;
  }
  const reviewed = advance && from === "invited" && item.reviewed_at !== null;
  const accepted = advance && from === "approved" && to === "accepted";
  valid(from === to || reviewed || accepted);
  valid(Object.keys(expected.entry).every(key => key === "review_state" || item.entry[key] === expected.entry[key]));
  valid(item.issued_at === expected.issued_at && (reviewed || item.reviewed_at === expected.reviewed_at)
    && (reviewed || accepted || item.accepted_at === expected.accepted_at));
  // Only a new opinion can introduce an incoming system event on an existing grant.
  valid(!item.unread || (expected.unread && !sent.message) || (reviewed && sent.box === "outbox"));
  return item;
}

export function checkedThread(reply, sent, expected, options = {}) {
  const keys = ["schema_version", "box", "item"];
  if (options.messages) keys.push("messages");
  fields(reply, keys);
  const item = checkThreadItem(reply, sent, expected, options.messages, options.live);
  if (options.messages) checkTranscript(reply, sent, options);
  return item;
}

function position(value, max, min = 0) { valid(Number.isSafeInteger(value) && !Object.is(value, -0) && value >= min && value <= max); }

export function checkedMessagePage(reply, sent, expected, options = {}) {
  const { history = [] } = options;
  validateRequest("message-page", sent, expected, false, true, { messages: true, live: true, history });
  fields(reply, ["schema_version", "box", "item", "messages", "total", "read_through", "first_unread"]);
  const item = checkThreadItem(reply, sent, expected, true, true, expected.kind === "mailbox");
  const { messages, total, read_through, first_unread } = reply;
  position(total, messageLimit, history.at(-1)?.sequence ?? 0);
  valid(total > 0 || !expected.last_message_at);
  position(read_through, total);
  if (first_unread !== null) position(first_unread, total, read_through + 1);
  checkProgress(options, total, read_through, first_unread);
  valid(item.text_unread === (first_unread !== null));
  valid((sent.before ?? sent.after ?? 0) <= total);
  const end = sent.after !== undefined ? Math.min(total, sent.after + messagePageSize)
    : sent.before !== undefined ? sent.before - 1 : total;
  const start = sent.after ?? Math.max(0, end - messagePageSize);
  valid(messages.length === end - start);
  checkMessages(messages, item, start + 1);
  checkOverlap(messages, history);
  // The two positions describe the whole transcript. They may fall outside either visible slice.
  for (const row of [...history, ...messages]) {
    if (row.own) valid(row.sequence !== read_through && row.sequence !== first_unread);
    else if (row.sequence > read_through) valid(row.unread && first_unread !== null && first_unread <= row.sequence);
  }
  valid(messages.every(row => !row.unread || row.sequence > read_through));
  return reply;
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

function validateRequest(action, data, work, listed, threads, { messages, history, live, firstUnread, total }) {
  switch (action) {
    case "inbox": case "outbox":
    case "conversations": case "activity": {
      valid(action !== "conversations" || live);
      const keys = ["schema_version", "offset"];
      const activity = action === "activity" || action === "conversations";
      if (activity) {
        keys.push("box");
        valid(data.box === "inbox" || data.box === "outbox");
      }
      if ((activity ? data.box : action) === "outbox" && listed) {
        keys.push("reviewer_id");
        identifier(data.reviewer_id);
      }
      fields(data, keys);
      position(data.offset, 252);
      valid(data.schema_version === 1 && data.offset % reviewPageSize === 0);
      return;
    }
    case "thread": case "message-page":
    case "mark-read": case "send-message": case "mark-messages-read": {
      if (action === "message-page" && work?.kind === "mailbox") {
        valid(live && threads && messages && !history?.length && firstUnread === undefined && total === undefined);
        fields(data, [...selectorKeys, "box"]);
        valid(data.box === "outbox" || data.box === "inbox");
        fields(work, ["kind", "entry"]);
        checkEntry(work.entry, data.box === "outbox");
        matchSelector(work.entry, data);
        return structuredClone(work);
      }
      valid(threads && work?.kind === "active");
      const outgoing = data.box === "outbox";
      const keys = [...selectorKeys, "box"];
      const page = action === "message-page";
      if (page) {
        valid(live);
        const cursor = "before" in data ? "before" : "after" in data ? "after" : null;
        if (cursor) {
          keys.push(cursor);
          position(data[cursor], messageLimit, cursor === "before" ? 2 : 0);
        }
      } else if (action !== "thread") {
        valid(data.confirm === true);
        keys.push("confirm");
      }
      if (action === "mark-read") keys.push("message");
      if (action === "send-message") keys.push("message_id", "text");
      if (action === "mark-messages-read") keys.push("through");
      fields(data, keys);
      valid(outgoing || data.box === "inbox");
      checkActivity(work, outgoing, true, messages, page && Object.hasOwn(work, "last_message_at"));
      matchSelector(work.entry, data);
      if (messages && (history !== undefined || (!page && action !== "thread"))) {
        const unread = checkMessages(history, work, live ? history[0]?.sequence : 1);
        valid((live && !unread) || work.text_unread === unread);
      }
      if (action === "mark-read") valid(work.unread && data.message === (outgoing ? "review" : "share"));
      if (action === "send-message") {
        identifier(data.message_id);
        valid(messages && validMessage(data.text) && !history.some(row => row.message_id === data.message_id));
        const last = history.at(-1)?.sequence ?? 0;
        position(live ? total ?? last : last, messageLimit - 1, last);
      }
      if (action === "mark-messages-read") {
        position(data.through, messageLimit, 1);
        valid(messages && work.text_unread && data.through === history.findLast(row => !row.own)?.sequence);
        if (live) {
          position(firstUnread, data.through, history[0].sequence);
          valid(firstUnread === history.find(row => row.unread)?.sequence);
        }
      }
      return structuredClone(work);
    }
    case "open": case "opinion":
      fields(data, selectorKeys);
      checkSelector(data);
      return;
    case "revoke":
      fields(data, [...selectorKeys, "confirm"]);
      valid(data.confirm === true);
      checkEntry(work, true);
      matchSelector(data, work);
      // The server acknowledges revocation with the next revision of this delegation.
      return { ...listedReceipt(work), delegation_revision: data.delegation_revision + 1 };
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

export async function request(action, data, signal, expectedWork, listed = false, threads = false, options = {}) {
  try {
    signal?.throwIfAborted();
    const sent = structuredClone(data);
    const context = structuredClone(options);
    valid(!context.messages || (context.messages === true && threads === true));
    valid(context.live === undefined || context.live === false || (context.live === true && context.messages === true));
    const expected = validateRequest(action, sent, expectedWork, listed, threads, context);
    const body = JSON.stringify(sent);
    valid(encoder.encode(body).length <= 32 * 1024);
    const response = await fetch("/platform/v1/reviews/" + action, {
      method: "POST", mode: "same-origin", credentials: "same-origin", cache: "no-store",
      redirect: "error", referrerPolicy: "same-origin", body, signal,
      headers: { "Content-Type": "application/json", "X-Cyanrex-Platform-Request": "1" },
    });
    // Up to 32 one-MiB Artifacts with Base64 overhead, ordered metadata and definition.
    const thread = ["thread", "mark-read", "send-message", "mark-messages-read", "message-page"].includes(action);
    // A quoted or escaped byte can take two JSON bytes in a full 100-message conversation.
    const limit = action === "open" ? 44 * 1024 * 1024 : thread && context.messages ? 512 * 1024 : 32 * 1024;
    const result = await readReply(response, limit, signal);
    const listing = ["inbox", "outbox", "activity", "conversations"].includes(action);
    if (!listing && !thread) matchSelector(result, action === "revoke" ? expected : sent);
    if (action === "message-page") checkedMessagePage(result, sent, expected, context);
    else if (thread) checkedThread(result, sent, expected, context);
    else if (listing) checkPage(result, sent, action, threads, context.messages);
    else if (action === "revoke") fields(result, selectorKeys);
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
