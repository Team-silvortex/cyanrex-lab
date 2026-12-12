// A receipt identifies a revision, never a role. Only an explicit read selects the workflow.
// Keep the checked selector and decision in memory, independently of editable DOM values.
import { decision, listedReceipt, listedVerdict, parseReceipt, request, reviewPageSize, submission } from "./receipt-api.js";

export function receiptFlow({ send = request, update = () => {}, listed = false } = {}) {
  let state = { phase: "draft" }, active;
  // While inspecting one entry, remember only how to request its page again.
  let position;
  const returnBox = () => ["opinion", "accepted", "read_only", "submitted"].includes(state.phase)
    ? position?.box : undefined;
  const set = (next, focus = true) => { state = next; update(next, focus); };
  function clear() {
    active?.abort();
    active = undefined;
    position = undefined;
    set({ phase: "draft" });
  }
  async function run(action, data, pending, success, failure, work) {
    const current = new AbortController();
    active = current;
    const timer = setTimeout(() => current.abort(), 30000);
    set(pending);
    let result;
    try {
      const reply = await send(action, data, current.signal, work, listed);
      current.signal.throwIfAborted();
      result = success(reply);
    } catch {
      result = failure;
    } finally {
      clearTimeout(timer);
    }
    if (active === current) {
      active = undefined;
      set(result);
    }
  }
  function lookup(action, selector, entry) {
    position = entry ? { box: state.phase, offset: state.page.offset, reviewer_id: state.reviewer_id } : undefined;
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
  async function loadPage(box, direction = "first", selected) {
    const { phase, page } = state;
    let offset;
    const scoped = listed && box === "outbox";
    if (direction === "first" && ["draft", "error"].includes(phase)) {
      if (scoped) return set({ phase: "chooseReviewer" });
      offset = 0;
    } else if (direction === "selected" && scoped && phase === "chooseReviewer") offset = 0;
    else if (direction === "return" && box === returnBox()) offset = position.offset;
    else if (phase !== box) return;
    else if (direction === "refresh") offset = page.offset;
    else if (direction === "next" && page.next_offset !== null) offset = page.next_offset;
    else if (direction === "prev" && page.offset > 0) offset = page.offset - reviewPageSize;
    else return;
    const reviewer_id = direction === "selected" ? selected : direction === "return" ? position.reviewer_id : state.reviewer_id;
    if (scoped && !reviewer_id) return;
    const scope = scoped ? { reviewer_id } : {};
    position = undefined;
    await run(box, { schema_version: 1, offset, ...scope }, { phase: "loading", fromList: true },
      reply => ({ phase: box, page: reply, ...scope }), { phase: "error", notice: box + "Failed" });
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
      if (box) return loadPage(box, "return");
    },
    clear, back,
    inbox: direction => loadPage("inbox", direction),
    outbox: direction => loadPage("outbox", direction),
    openOutbox: id => loadPage("outbox", "selected", id),
    async select(item) {
      if (!state.page?.items.includes(item)) return;
      const owner = state.phase === "outbox";
      if (owner && !listedVerdict(item)) return;
      await lookup(owner ? "opinion" : "open", listedReceipt(item), { ...item });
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
