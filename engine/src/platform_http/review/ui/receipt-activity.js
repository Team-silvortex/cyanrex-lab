// Shared mailbox and activity contracts, also used for the timeline in a thread.
export const reviewPageSize = 4;

export function activityChecks({ checkEntry, fields, identifier, listedVerdict, valid }) {
  function position(value, max, min = 0) { valid(Number.isSafeInteger(value) && !Object.is(value, -0) && value >= min && value <= max); }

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

  function pageReply(action, data, listed, threads, { messages, live }) {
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
    return page => checkPage(page, data, action, threads, messages);
  }

  function checkedConversations(reply, sent, listed = false) {
    const verify = pageReply("conversations", sent, listed, true, { messages: true, live: true });
    verify(reply);
    return reply;
  }

  return { activityTime, checkActivity, position, checkedConversations, pageReply };
}
