// Compare only rows already checked for this opening. Retain message selectors,
// never a second transcript. Dispose of the view on every transition out of it.
export function quoteComparison({ el, show, node, t, locale, timestamp, timeline, bindAction }, getState,
  { moveTo, showMessage, readingPosition, reviewProgress, dates, reference }) {
  const toggle = el("messages-compare"), list = el("thread-messages"), pair = el("compared-messages");
  const heading = el("comparison-heading"), hint = el("comparison-hint");
  let selected, rendered, inspected;
  const label = (key, sequence) => t(key).replace("{n}", sequence);
  const original = sequence => list.querySelector('[data-sequence="' + sequence + '"]');

  function composeLinks(paired) {
    const draft = el("message-text");
    const available = paired && !draft.disabled && !draft.readOnly;
    show("comparison-reply", available);
    show("composer-compare", available);
    bindAction(el("comparison-reply"), available ? () => {
      draft.focus({ preventScroll: true });
      draft.scrollIntoView({ block: "center", inline: "nearest" });
    } : null);
    bindAction(el("composer-compare"), available ? () => moveTo(heading) : null);
  }

  function clear() {
    selected = rendered = inspected = undefined;
    dates?.clear();
    reference?.clear();
    composeLinks(false);
    bindAction(toggle, null);
    toggle.setAttribute("aria-expanded", "false");
    show("messages-compare", false);
    show("message-comparison", false);
    heading.textContent = hint.textContent = "";
    pair.replaceChildren();
  }

  function selectQuote({ sequence, message_id }) {
    if (!selected || selected.length >= 2 || getState().phase !== "thread") return;
    if (selected.some(item => item.sequence === sequence)) selected = [];
    else selected.push({ sequence, message_id });
    refresh();
    if (selected?.length === 2) moveTo(heading);
  }

  function bindPick(button, { sequence, message_id }, full) {
    if (!full) return bindAction(button, () => selectQuote({ sequence, message_id }));
    const back = inspected?.sequence === sequence ? inspected.back : undefined;
    bindAction(button, () => {
      if (!back?.()) moveTo(heading);
    });
  }

  function selectDates(sequences) {
    if (selected?.length !== 0 || getState().phase !== "thread") return;
    const matches = getState().messages.filter(row => sequences.includes(row.sequence));
    if (matches.length !== 2) return;
    selected = matches.map(({ sequence, message_id }) => ({ sequence, message_id }));
    refresh();
    if (selected?.length === 2) moveTo(heading);
  }

  // Only the row actually visited gets an extra way back to the comparison.
  function inspect(sequence, back) {
    const row = original(sequence);
    if (!row || selected?.length !== 2 || getState().phase !== "thread") return;
    const visit = inspected = { sequence, back };
    refresh();
    showMessage(row);
    // A later visit from a different control owns its own return path.
    return () => {
      if (visit !== inspected) return;
      inspected = undefined;
      original(sequence)?.querySelector(".compare-pick")?.remove();
    };
  }

  function quote({ sequence, own, sent_at, text }, outgoing, format) {
    const article = node("article");
    article.dataset.sender = own ? "self" : "peer";
    const name = t(own ? "you" : outgoing ? "reviewerName" : "author");
    const identity = node("strong", name + " · #" + sequence);
    identity.id = "quote-" + sequence;
    article.setAttribute("aria-labelledby", identity.id);
    const source = node("button", t("inContext")), drop = node("button", label("dropQuote", sequence));
    source.className = "link show-original";
    drop.className = "link drop-quote";
    source.type = drop.type = "button";
    source.setAttribute("aria-describedby", identity.id);
    bindAction(source, () => showMessage(original(sequence)));
    bindAction(drop, () => {
      selected = selected.filter(item => item.sequence !== sequence);
      refresh();
      showMessage(original(sequence));
    });
    const body = node("blockquote", text);
    body.dir = "auto";
    const meta = node("header"), actions = node("div");
    actions.className = "quote-actions";
    meta.append(identity, timestamp(sent_at, format));
    actions.append(source, drop);
    article.append(meta, body, actions);
    return article;
  }

  function refresh(format) {
    const { thread, messages, box, total } = getState();
    if (!thread || !messages || messages.length < 2) return clear();
    const outgoing = box === "outbox";
    const choices = selected?.map(item => messages.find(row =>
      row.sequence === item.sequence && row.message_id === item.message_id)) ?? [];
    if (choices.some(row => !row)) return clear();
    choices.sort((a, b) => a.sequence - b.sequence);
    dates.suggest(selected?.length === 0 ? messages : undefined, selectDates);
    dates.refresh(choices, outgoing, total, messages, inspect);
    if (selected) reference.refresh(choices, outgoing, total, inspect, selectQuote);
    else reference.clear();
    if (choices.length !== 2 || (inspected && !inspected.back && el("compared-dates").hidden)) inspected = undefined;
    composeLinks(choices.length === 2);
    show("messages-compare", true);
    show("message-comparison", selected);
    toggle.setAttribute("aria-expanded", String(!!selected));
    toggle.textContent = t(selected ? "closeComparison" : "compareMessages");
    bindAction(toggle, () => {
      const restore = readingPosition(list, el("messages-latest"));
      selected = selected ? undefined : [];
      refresh();
      restore?.();
    });
    if (!selected) {
      heading.textContent = hint.textContent = "";
      pair.replaceChildren();
      rendered = undefined;
      list.querySelectorAll(".compare-pick").forEach(button => button.remove());
      return;
    }
    const title = t("compareMessages") + " · " + t("revision") + " " + thread.entry.task_revision;
    if (heading.textContent !== title) heading.textContent = title;
    const full = choices.length === 2;
    // The jump to the pair can put the activity shortcut above the viewport.
    // A message that says “approved” cannot supply the recorded event.
    const instruction = full ? reviewProgress(t, timeline(thread, outgoing))
      : choices.length ? label("pickAnother", choices[0].sequence) : t("pickTwo");
    if (hint.textContent !== instruction) hint.textContent = instruction;
    show("comparison-hint", instruction);
    for (const [i, element] of [...list.children].entries()) {
      const row = messages[i], chosen = choices.includes(row);
      let control = element.querySelector(".compare-pick");
      if (full && !chosen && row.sequence !== inspected?.sequence) {
        control?.remove();
        continue;
      }
      if (!control) {
        control = node("button");
        control.type = "button";
        control.className = "link compare-pick";
        const [sender, time] = element.firstElementChild.children;
        sender.id = "line-author-" + row.sequence;
        time.id = "line-time-" + row.sequence;
        control.setAttribute("aria-describedby", sender.id + " " + time.id);
        element.firstElementChild.append(control);
      }
      bindPick(control, row, full);
      control.textContent = full ? t("toComparison") : label(chosen ? "dropQuote" : "pickQuote", row.sequence);
      if (full) control.removeAttribute("aria-pressed");
      else control.setAttribute("aria-pressed", String(chosen));
    }
    // A passive refresh must not displace someone reading or focusing the pair.
    if (!full) {
      rendered = undefined;
      pair.replaceChildren();
    } else if (rendered !== locale.value) {
      rendered = locale.value;
      format ??= new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "medium" });
      pair.replaceChildren(...choices.map(row => quote(row, outgoing, format)));
    }
  }
  return { refresh, clear };
}
