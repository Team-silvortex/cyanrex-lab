// The only network boundary for receipt operations. All validators run before
// dispatch and pair a bounded read with a check pinned to the original request.
import * as contracts from "./receipt-contracts.js";

export { decision, inputBytes, listedReceipt, listedVerdict, parseReceipt, submission,
  messageBytes, messageLimit, reviewPageSize, validMessage } from "./receipt-contracts.js";

const { valid, workReply } = contracts;
const activity = contracts.activityChecks(contracts);
const { checkedConversations, pageReply } = activity;
const { checkedMessagePage, checkedThread, threadReply } = contracts.threadChecks(contracts, activity);
export { checkedConversations, checkedMessagePage, checkedThread };

const encoder = new TextEncoder();
const smallReply = 32 * 1024;

function prepare(action, sent, work, listed, threads, context) {
  switch (action) {
    case "inbox": case "outbox": case "activity": case "conversations":
      return { limit: smallReply, verify: pageReply(action, sent, listed, threads, context) };
    case "thread": case "message-page": case "mark-read": case "send-message": case "mark-messages-read":
      // A quoted or escaped byte can take two JSON bytes in a full 100-message conversation.
      return { limit: context.messages ? 512 * 1024 : smallReply,
        verify: threadReply(action, sent, work, threads, context) };
    default:
      // workReply rejects unknown operations. Open alone allows 32 one-MiB
      // Artifacts with Base64 overhead, ordered metadata and a definition.
      return { limit: action === "open" ? 44 * 1024 * 1024 : smallReply,
        verify: workReply(action, sent, work) };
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
    const { limit, verify } = prepare(action, sent, expectedWork, listed, threads, context);
    const body = JSON.stringify(sent);
    valid(encoder.encode(body).length <= 32 * 1024);
    const response = await fetch("/platform/v1/reviews/" + action, {
      method: "POST", mode: "same-origin", credentials: "same-origin", cache: "no-store",
      redirect: "error", referrerPolicy: "same-origin", body, signal,
      headers: { "Content-Type": "application/json", "X-Cyanrex-Platform-Request": "1" },
    });
    const result = await readReply(response, limit, signal);
    await verify(result, signal);
    signal?.throwIfAborted();
    return result;
  } catch {
    // Never display raw request, decoder or parser errors, which may contain private values.
    throw new Error("Review request failed");
  }
}
