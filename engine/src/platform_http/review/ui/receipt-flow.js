// A receipt identifies a revision, never a role. Only an explicit read selects the workflow.
// Keep the checked selector and decision in memory, independently of editable DOM values.
import { checkedConversations, checkedMessagePage, checkedThread, decision, listedReceipt, listedVerdict, messageLimit, parseReceipt, request, reviewPageSize,
  submission, validMessage } from "./receipt-api.js";

// Bind acknowledgement controls to one opening, even when a later read has identical data.
function threadSnapshot(item) {
  return Object.freeze({ ...item, entry: Object.freeze({ ...item.entry }) });
}

const freezeRows = rows => Object.freeze(rows.map(row => Object.freeze(row)));

export function receiptFlow({ send = request, update = () => {}, listed = false, threads = false, messages = false, live = false } = {}) {
  messages = threads && messages;
  live = messages && live;
  let state = { phase: "draft" }, active, reading;
  // While inspecting one entry, remember only how to request its page again.
  let position;
  const returnBox = () => ["opinion", "accepted", "read_only", "submitted", "revoked", "thread"].includes(state.phase)
    ? position?.box : undefined;
  const set = (next, focus = true) => { state = next; update(next, focus); };
  function pauseSync() {
    const previous = reading;
    reading = undefined;
    previous?.abort();
  }
  function clear(reason) {
    pauseSync();
    active?.abort();
    active = undefined;
    position = undefined;
    set(reason === "sessionEnded" ? { phase: "error", notice: reason } : { phase: "draft" });
  }
  function options(snapshot = state) {
    const { messages: history, firstUnread, readThrough, total } = snapshot;
    return { messages, live, history, firstUnread, readThrough, total };
  }
  async function runActive(pending, failure, operation) {
    pauseSync();
    const current = new AbortController();
    active = current;
    const timer = setTimeout(() => current.abort(), 30000);
    // Leave the loading state even if a pending read ignores cancellation.
    let retire;
    const retired = new Promise(resolve => { retire = resolve; });
    current.signal.addEventListener("abort", retire, { once: true });
    set(pending);
    let result;
    try {
      current.signal.throwIfAborted();
      result = await Promise.race([operation(current.signal), retired]);
      current.signal.throwIfAborted();
    } catch {
      result = failure;
    } finally {
      clearTimeout(timer);
      current.signal.removeEventListener("abort", retire);
    }
    if (active === current) {
      active = undefined;
      set(result);
    }
  }
  function run(action, data, pending, success, failure, work, context = { messages, live }) {
    return runActive(pending, failure, async signal => {
      const reply = await send(action, data, signal, work, listed, threads, context);
      signal.throwIfAborted();
      return success(reply);
    });
  }
  function currentPage() {
    return { box: state.phase, side: state.page.box, offset: state.page.offset, reviewer_id: state.reviewer_id };
  }
  const currentConversation = item => messages && state.phase === "thread" && state.thread === item;
  function pageState(reply, data, target, context) {
    const page = checkedMessagePage(reply, data, target, context);
    const history = context.history ?? [];
    const rows = data.before ? [...page.messages, ...history] : [...history, ...page.messages];
    return { phase: "thread", box: data.box, thread: threadSnapshot(page.item),
      messages: freezeRows(rows.map(row => row.unread && row.sequence <= page.read_through
        ? { ...row, unread: false } : row)),
      firstUnread: page.first_unread, readThrough: page.read_through, total: page.total,
      reviewer_id: position.reviewer_id };
  }
  // Only one read owns this opening. A page change or write retires all of its
  // results, including a late answer for a subsequently reopened share.
  async function sync(older = false, seek = false) {
    if (!live || active || reading || !["thread", "conversations"].includes(state.phase)) return;
    const { page, thread, box, reviewer_id } = state;
    const context = options();
    const first = context.history?.[0]?.sequence;
    if (older && !(first > 1)) return;
    const data = page
      ? { schema_version: 1, box: page.box, offset: page.offset, ...(reviewer_id ? { reviewer_id } : {}) }
      : { ...listedReceipt(thread.entry), box,
          ...(older ? { before: first } : { after: context.history.at(-1)?.sequence ?? 0 }) };
    const current = new AbortController();
    reading = current;
    const timer = setTimeout(() => current.abort(), 10000);
    let retire;
    const retired = new Promise(resolve => { retire = resolve; });
    current.signal.addEventListener("abort", retire, { once: true });
    async function read(target, cursor, scope) {
      current.signal.throwIfAborted();
      const request = send(page ? "conversations" : "message-page", cursor, current.signal, target, listed, threads, scope);
      const reply = await Promise.race([request, retired]);
      current.signal.throwIfAborted();
      return reply;
    }
    let next;
    try {
      const reply = await read(thread, data, context);
      if (reading !== current || current.signal.aborted) throw new Error("Read retired");
      if (page) {
        const fresh = checkedConversations(reply, data, listed);
        if (JSON.stringify(fresh) !== JSON.stringify(page)) {
          const { foundUnread, ...list } = state;
          next = { ...list, page: fresh };
        }
      } else if (seek) {
        // The checked window advances strictly backwards within the 100-message
        // limit. Check every page against its predecessor. Publish once, never
        // acknowledge anything, and stop if a concurrent reader moved the marker.
        next = pageState(reply, data, thread, context);
        while (next.firstUnread !== null && next.firstUnread < next.messages[0].sequence) {
          const cursor = { ...data, before: next.messages[0].sequence };
          const scope = options(next);
          const previous = await read(next.thread, cursor, scope);
          current.signal.throwIfAborted();
          next = pageState(previous, cursor, next.thread, scope);
        }
      } else if (reply.messages.length || reply.total !== state.total || reply.read_through !== state.readThrough
          || reply.first_unread !== state.firstUnread || JSON.stringify(reply.item) !== JSON.stringify(thread)) {
        next = pageState(reply, data, thread, context);
      } else checkedMessagePage(reply, data, thread, context);
    } catch {
      next = { phase: "error", notice: page ? "conversationsFailed" : "threadFailed" };
    } finally {
      clearTimeout(timer);
      current.signal.removeEventListener("abort", retire);
      if (reading === current) {
        reading = undefined;
        if (next) set(next, false);
      }
    }
    if (seek && next === state && next.firstUnread != null) return next;
  }
  function findUnread() {
    if (!live || active || state.phase !== "conversations" || state.page.next_offset === null) return;
    const { page, reviewer_id } = state;
    const { box } = page;
    const scope = reviewer_id ? { reviewer_id } : {};
    const peerKey = box === "outbox" ? "reviewer_id" : "owner_id";
    let peer = reviewer_id ?? page.items[0]?.entry[peerKey];
    let offset = page.next_offset;
    const pending = { phase: "loading", fromList: true, finding: true };
    return runActive(pending, { phase: "error", notice: "conversationsFailed" }, async signal => {
      // One deadline covers all three reads. Never fetch a thread or acknowledge it here.
      let next, foundUnread;
      for (let count = 0; count < 3; count++) {
        const data = { schema_version: 1, box, offset, ...scope };
        const reply = await send("conversations", { ...data }, signal, undefined, listed, threads, { messages, live });
        signal.throwIfAborted();
        next = checkedConversations(reply, data, listed);
        // A sparse page may have no peer to compare until a later page.
        const participant = next.items[0]?.entry[peerKey];
        peer ??= participant;
        if (participant && peer !== participant) throw new Error("Conversation participant changed");
        foundUnread = next.items.some(row => row.unread || row.text_unread);
        if (foundUnread || next.next_offset === null) break;
        offset = next.next_offset;
      }
      return { phase: "conversations", page: next, ...scope, foundUnread };
    });
  }
  function threadRequest(action, item, extra = {}) {
    const box = position.side;
    const target = threadSnapshot(item);
    const context = options();
    const { history } = context;
    const data = { ...listedReceipt(target.entry), box, ...extra };
    const sending = action === "send-message";
    const viewing = action === "thread" || action === "message-page";
    if (!viewing) data.confirm = true;
    if (action === "mark-read") data.message = box === "inbox" ? "share" : "review";
    const scope = position.reviewer_id ? { reviewer_id: position.reviewer_id } : {};
    const pending = { phase: sending ? "sendingMessage" : viewing ? "loading" : "marking", fromList: viewing };
    if (history && !sending) pending.keepDraft = true;
    const notice = sending ? "messageUnknown" : viewing ? "threadFailed" : "markUnknown";
    return run(action, data, pending, reply => {
      if (action === "message-page") return pageState(reply, data, target, context);
      const thread = threadSnapshot(checkedThread(reply, data, target, context));
      const next = { phase: "thread", box, thread, ...scope };
      if (messages) next.messages = freezeRows(reply.messages.map(row => ({ ...row })));
      if (live) {
        // Legacy mutation replies carry all messages. Keep the currently loaded window.
        next.total = reply.messages.length;
        next.firstUnread = reply.messages.find(row => row.unread)?.sequence ?? null;
        next.readThrough = reply.messages.findLast(row => !row.own && !row.unread)?.sequence ?? 0;
        next.messages = Object.freeze(next.messages.slice((history[0]?.sequence ?? 1) - 1));
      }
      if (sending) next.sentMessage = true;
      return next;
    }, { phase: "error", notice }, target, context);
  }
  function lookup(action, selector, entry) {
    if (state.phase !== "thread") position = entry ? currentPage() : undefined;
    const owner = action === "opinion";
    const notice = owner ? (entry ? "outboxEntryFailed" : "opinionFailed") : (entry ? "entryFailed" : "openFailed");
    // An opinion carries a verdict, not the title or acceptance record. Compare exactly what both provide.
    const expected = entry && owner ? { ...selector, task_id: entry.task_id, task_revision: entry.task_revision,
      reviewer_id: entry.reviewer_id, verdict: listedVerdict(entry) } : entry;
    return run(action, selector, { phase: "loading", fromList: !!entry }, reply => {
      if (expected && !Object.keys(expected).every(key => expected[key] === reply[key])) throw new Error("Entry changed");
      if (owner) {
        const result = { phase: "opinion", selector, opinion: reply };
        if (entry?.review_state === "accepted") result.alreadyAccepted = true;
        return result;
      }
      const phase = reply.review_state === "invited" ? "review" : reply.review_state;
      return { phase, selector, work: reply };
    }, { phase: "error", notice });
  }
  async function loadPage(box, direction = "first", selected, activity = false) {
    if (box !== "inbox" && box !== "outbox") return;
    const { phase, page } = state;
    const conversations = activity === "conversations";
    if (conversations && !live) return;
    const action = conversations ? "conversations" : activity ? "activity" : box;
    let offset;
    const scoped = listed && box === "outbox";
    if (direction === "center" && conversations) {
      if (!["draft", "error", "chooseReviewer", "conversations"].includes(phase)) return;
      pauseSync();
      position = undefined;
      if (scoped) return set({ phase: "chooseReviewer", activity });
      offset = 0;
    } else if (direction === "first") {
      const fromStart = activity ? phase === "chooseActivity" && conversations === !!state.conversations : ["draft", "error"].includes(phase);
      // Switching views keeps the selected pair but starts over in the new sort order.
      const samePair = activity ? phase === box : phase === "activity" && page.box === box;
      if (!fromStart && !samePair) return;
      if (fromStart && scoped) return set({ phase: "chooseReviewer", activity });
      offset = 0;
    } else if (direction === "selected" && scoped && phase === "chooseReviewer" && state.activity === activity) offset = 0;
    else if (direction === "return" && action === returnBox() && (!activity || box === position.side)) offset = position.offset;
    else if (phase !== action || (activity && page.box !== box)) return;
    else if (direction === "refresh") offset = page.offset;
    else if (direction === "next" && page.next_offset !== null) offset = page.next_offset;
    else if (direction === "prev" && page.offset > 0) offset = page.offset - reviewPageSize;
    else return;
    const reviewer_id = direction === "selected" ? selected : direction === "return" ? position.reviewer_id : state.reviewer_id;
    if (scoped && !reviewer_id) return;
    const scope = scoped ? { reviewer_id } : {};
    position = undefined;
    const source = activity ? { box } : {};
    await run(action, { schema_version: 1, offset, ...source, ...scope }, { phase: "loading", fromList: true },
      reply => ({ phase: action, page: conversations ? checkedConversations(reply,
        { schema_version: 1, offset, ...source, ...scope }, listed) : reply, ...scope }),
      { phase: "error", notice: action + "Failed" });
  }
  function back() {
    if (state.phase === "preview") {
      const { selector, work } = state;
      set({ phase: "review", selector, work });
    } else if (state.phase === "confirming") {
      set({ ...state, phase: "opinion" });
    }
  }
  return {
    get state() { return state; },
    get returnBox() { return returnBox(); },
    returnToList() {
      const box = returnBox();
      if (box) return loadPage(position.side ?? box, "return", undefined, box === "conversations" ? box : box === "activity");
    },
    clear, back,
    showActivity() {
      if (["draft", "error"].includes(state.phase)) set({ phase: "chooseActivity" });
    },
    activity: (box, direction) => loadPage(box, direction, undefined, true),
    showConversations() {
      if (live && ["draft", "error"].includes(state.phase)) set({ phase: "chooseActivity", conversations: true });
    },
    conversations: (box, direction) => loadPage(box, direction, undefined, "conversations"),
    findUnread,
    pauseSync,
    sync: () => sync(),
    olderMessages(item) {
      if (currentConversation(item)) { pauseSync(); return sync(true); }
    },
    seekUnread(item) {
      if (!live || !currentConversation(item) || state.firstUnread == null) return;
      if (state.firstUnread >= state.messages[0]?.sequence) {
        return state.firstUnread <= state.messages.at(-1).sequence ? state : undefined;
      }
      pauseSync();
      return sync(true, true);
    },
    openMailboxThread(entry) {
      const { phase, page, reviewer_id } = state;
      if (!live || !["inbox", "outbox"].includes(phase) || !page.items.includes(entry)) return;
      if (listed && phase === "outbox" && entry.reviewer_id !== reviewer_id) return;
      position = { ...currentPage(), side: phase };
      return threadRequest("message-page", { kind: "mailbox", entry });
    },
    openThread(item) {
      if (!threads || !["activity","conversations"].includes(state.phase) || !state.page.items.includes(item) || item.kind !== "active") return;
      if (listed && state.page.box === "outbox" && item.entry.reviewer_id !== state.reviewer_id) return;
      position = currentPage();
      return threadRequest(live ? "message-page" : "thread", item);
    },
    markRead(item) {
      if (!threads || state.phase !== "thread" || state.thread !== item || !item.unread) return;
      return threadRequest("mark-read", item);
    },
    refreshThread(item) {
      if (live && currentConversation(item)) { pauseSync(); return sync(); }
      if (currentConversation(item)) return threadRequest("thread", item);
    },
    sendMessage(item, text) {
      if (!currentConversation(item) || !validMessage(text) || (state.total ?? state.messages.length) >= messageLimit) return;
      let message_id;
      try { message_id = crypto.randomUUID(); }
      catch { pauseSync(); return set({ phase: "error", notice: "messageUnavailable" }); }
      return threadRequest("send-message", item, { message_id, text });
    },
    markMessagesRead(item) {
      if (!currentConversation(item) || !item.text_unread) return;
      if (live && (state.firstUnread < state.messages[0]?.sequence || !state.messages.some(row => row.unread))) return;
      const through = state.messages.findLast(row => !row.own)?.sequence;
      if (!through) return;
      return threadRequest("mark-messages-read", item, { through });
    },
    inbox: direction => loadPage("inbox", direction),
    outbox: direction => loadPage("outbox", direction),
    openOutbox: id => loadPage("outbox", "selected", id, state.activity),
    askRevoke(item) {
      if (state.phase !== "outbox" || !state.page.items.includes(item)) return;
      if (listed && item.reviewer_id !== state.reviewer_id) return;
      // A fresh snapshot also binds the confirmation buttons to this specific prompt.
      set({ phase: "confirmRevoke", revocation: Object.freeze({ ...item }), previous: state });
    },
    cancelRevoke(target) {
      if (state.phase === "confirmRevoke" && state.revocation === target) set(state.previous);
    },
    async revoke(target) {
      if (state.phase !== "confirmRevoke" || state.revocation !== target) return;
      const { page, reviewer_id } = state.previous;
      position = { box: "outbox", offset: page.offset, reviewer_id };
      await run("revoke", { ...listedReceipt(target), confirm: true }, { phase: "revoking", revocation: target },
        () => ({ phase: "revoked", revocation: target }),
        { phase: "revokeUnknown", revocation: target }, target);
    },
    async select(item) {
      const thread = state.phase === "thread";
      if (thread ? state.thread !== item : !state.page?.items.includes(item)) return;
      const activity = state.phase === "activity";
      if ((activity || thread) && item.kind !== "active") return;
      const entry = activity || thread ? item.entry : item;
      const owner = (thread ? state.box : activity ? state.page.box : state.phase) === "outbox";
      if (owner && !listedVerdict(entry)) return;
      await lookup(owner ? "opinion" : "open", listedReceipt(entry), { ...entry });
    },
    edited() {
      if (state.phase === "review" && state.notice === "invalidComment") {
        set({ phase: "review", selector: state.selector, work: state.work }, false);
      }
    },
    async read(action, text) {
      if (!["draft", "error"].includes(state.phase) || !["open", "opinion"].includes(action)) return;
      let selector;
      try { selector = parseReceipt(text); }
      catch { set({ phase: "error", notice: "invalidReceipt" }); return; }
      await lookup(action, selector);
    },
    preview(verdict, comment) {
      if (state.phase !== "review") return;
      const { selector, work } = state;
      try {
        const pending = submission(selector, verdict, comment);
        set({ phase: "preview", selector, work, pending });
      } catch {
        set({ ...state, notice: "invalidComment" });
      }
    },
    async submit(verdict, comment) {
      if (state.phase !== "preview") return;
      const { selector, work, pending } = state;
      if (verdict !== pending.verdict || comment !== pending.comment) { back(); return; }
      await run("submit", pending, { phase: "submitting", selector, work, pending },
        opinion => ({ phase: "submitted", selector, work, opinion }),
        { phase: "unknown", selector, work, notice: "submissionUnknown" }, work);
    },
    prepareAccept() {
      if (state.phase === "opinion" && !state.alreadyAccepted && state.opinion.verdict === "approved") {
        set({ ...state, phase: "confirming", notice: undefined });
      }
    },
    async accept() {
      if (state.phase !== "confirming") return;
      const { selector, opinion } = state;
      await run("accept", { ...decision(opinion), confirm: true }, { phase: "accepting", selector, opinion },
        acceptance => ({ phase: "accepted", selector, opinion, acceptance }),
        { phase: "unknown", selector, opinion, notice: "acceptanceUnknown" });
    },
    async check() {
      const previous = state;
      const { selector, opinion, work, phase } = previous;
      const checking = { ...previous, phase: "checking", notice: undefined };
      if (phase === "unknown" && work) {
        // A fresh read can establish that a review exists, never its content or who sent it.
        await run("open", selector, checking, reply => reply.review_state === "submitted"
          && reply.task_id === work.task_id && reply.task_revision === work.task_revision
          ? { phase: "submitted", selector, work: reply } : previous, previous);
      } else if (["opinion", "unknown", "accepted"].includes(phase) && opinion?.verdict === "approved") {
        await run("acceptance", decision(opinion), checking,
          acceptance => ({ phase: "accepted", selector, opinion, acceptance }),
          phase === "unknown" ? previous : { ...previous, notice: "checkFailed" });
      }
    },
  };
}
