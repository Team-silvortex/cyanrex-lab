// Message windows, monotonic read positions and exact thread transitions.
export const messageLimit = 100;
const messagePageSize = 20;
export const messageBytes = 2000;
const messageEncoder = new TextEncoder();

export function validMessage(text) {
  return typeof text === "string" && text.length <= messageBytes && /[^\p{White_Space}]/u.test(text)
    && !/[\x00-\x08\x0b-\x1f\x7f-\x9f\ud800-\udfff]/u.test(text) && messageEncoder.encode(text).length <= messageBytes;
}

export function threadChecks({ checkEntry, fields, identifier, matchSelector, selectorKeys, valid },
  { activityTime, checkActivity, position }) {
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

  function checkedThread(reply, sent, expected, options = {}) {
    const keys = ["schema_version", "box", "item"];
    if (options.messages) keys.push("messages");
    fields(reply, keys);
    const item = checkThreadItem(reply, sent, expected, options.messages, options.live);
    if (options.messages) checkTranscript(reply, sent, options);
    return item;
  }

  function checkedMessagePage(reply, sent, expected, options = {}) {
    const { history = [] } = options;
    threadRequest("message-page", sent, expected, true, { messages: true, live: true, history });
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

  function threadRequest(action, data, work, threads, { messages, history, live, firstUnread, total }) {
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

  function threadReply(action, sent, work, threads, context) {
    const expected = threadRequest(action, sent, work, threads, context);
    const verify = action === "message-page" ? checkedMessagePage : checkedThread;
    return result => verify(result, sent, expected, context);
  }

  return { checkedThread, checkedMessagePage, threadReply };
}
