// Keep navigation scoped to the current page. Only the existing receipt flow
// owns the checked rows, in-flight requests and any writes.
export function messageCenter({ el, t, show, flow, picker, refresh }) {
  const boxes = ["inbox", "outbox"];
  const canChoose = phase => ["draft", "error", "chooseReviewer", "conversations"].includes(phase);
  let onlyUnread = false;

  function choose(box) {
    if (!canChoose(flow.state.phase)) return;
    onlyUnread = false;
    flow.conversations(box, "center");
    if (box === "outbox" && flow.state.phase === "chooseReviewer") picker.load();
  }

  for (const box of boxes) el("center-" + box).onclick = () => choose(box);
  el("center-switch").onclick = () => choose("outbox");
  el("center-unread").onclick = () => {
    if (flow.state.phase !== "conversations") return;
    onlyUnread = !onlyUnread;
    refresh();
  };
  el("center-find").onclick = flow.findUnread;

  return {
    get onlyUnread() { return onlyUnread; },
    render({ phase, page, finding, foundUnread }) {
      document.title = t("centerTitle") + " · Cyanrex";
      const list = phase === "conversations";
      const home = phase === "draft" || phase === "error";
      if (home || phase === "chooseReviewer") onlyUnread = false;
      if (canChoose(phase) || phase === "loading") el("page-heading").textContent = t("centerTitle");
      if (phase === "draft") el("status").textContent = t("centerIntro");
      if (finding) el("status").textContent = t("findingUnread");
      show("center-nav", canChoose(phase));
      el("center-nav").classList.toggle("choose-box", home);
      const selected = list ? page.box : phase === "chooseReviewer" ? "outbox" : null;
      for (const box of boxes) {
        const button = el("center-" + box);
        button.disabled = selected === box;
        button.setAttribute("aria-pressed", String(selected === box));
      }
      show("center-switch", picker && list && selected === "outbox");
      show("center-tools", list);
      el("center-unread").setAttribute("aria-pressed", String(onlyUnread));
      const more = list && page.next_offset !== null;
      show("center-find", more);
      show("center-find-help", more);
      const count = list ? page.items.filter(row => row.unread || row.text_unread).length : 0;
      el("center-count").textContent = list ? String(count) : "";
      show("center-empty", list && onlyUnread && count === 0);
      if (list && onlyUnread) show("conversations-empty", false);
      if (list && foundUnread !== undefined) {
        el("status").textContent = t(foundUnread ? "foundUnread" : more ? "searchMore" : "searchEnd");
      }
    },
  };
}
