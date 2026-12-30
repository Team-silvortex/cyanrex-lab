// Search just the checked window, first for either quote, then optionally
// for one reference. Only the chosen pair participates in date choices.
export function referencePanel({ el, node, t, locale, timestamp }, messages) {
  let view;

  function clear() {
    if (!view) return;
    view.slot.hidden = true;
    view.slot.replaceChildren();
    view = undefined;
  }

  function refresh(pair, outgoing, total, inspect, select) {
    const choosing = pair.length < 2;
    if (choosing && messages().length <= 2) return clear();
    if (pair.length !== view?.ids.length || pair.some(({ message_id }, i) => message_id !== view.ids[i])) {
      clear();
      view = create(pair.map(row => row.message_id), outgoing, total, inspect, choosing ? select : undefined);
    }
    view.update();
  }

  function create(ids, outgoing, start, inspect, select) {
    const slot = el(select ? "comparison-find" : "comparison-extra");
    const toggle = button("extra-toggle", () => disclose(editor.hidden));
    const editor = node("section"), query = node("input"), heading = node("span");
    const lead = node("label"), position = node("p"), help = node("p");
    const candidate = excerpt("extra-candidate"), reference = excerpt("extra-reference");
    const pager = node("div"), actions = node("div");
    const previous = button("extra-prev", () => step(-1)), next = button("extra-next", () => step(1));
    function setReference(id) {
      leaveSource?.();
      leaveSource = undefined;
      pinned = id;
      disclose(false);
      if (pinned) focusReference();
      else toggle.focus();
    }
    const keep = button("extra-keep", () => {
      const row = cursor && available().find(row => row.message_id === cursor);
      if (!row) return;
      if (!select) return setReference(cursor);
      // Rebuild the controls for the new selection. A second activation of
      // this button cannot silently pick a different message.
      const term = query.value;
      select(row);
      if (!ids.length && view?.ids.length === 1) view.findSecond(term);
    });
    const remove = button("extra-remove", () => setReference(undefined));
    const source = button("extra-source", () => {
      const row = messages().find(row => row.message_id === pinned);
      if (row) leaveSource = inspect(row.sequence, focusReference);
    });
    let cursor, pinned, leaveSource;
    function focusReference() {
      if (!slot.contains(source) || source.closest("[hidden]")) return false;
      source.focus({ preventScroll: true });
      reference.article.scrollIntoView({ block: "start", inline: "nearest" });
      source.scrollIntoView({ block: "nearest", inline: "nearest" });
      return true;
    }
    function button(id, act) {
      const control = node("button");
      control.id = id;
      control.className = "link";
      control.type = "button";
      control.onclick = () => {
        if (slot.contains(control) && !control.disabled && !control.closest("[hidden]")) act();
      };
      return control;
    }

    function excerpt(id) {
      const article = node("article"), person = node("strong"), body = node("blockquote"), meta = node("div");
      article.id = id;
      person.id = id + "-name";
      article.setAttribute("aria-labelledby", person.id);
      body.dir = "auto";
      body.tabIndex = 0;
      body.setAttribute("aria-labelledby", person.id);
      meta.className = "extra-line";
      article.append(meta, body);
      let rendered, language, highlighted;
      function draw(row, term = "") {
        article.hidden = !row;
        if (rendered === row?.message_id && language === locale.value && highlighted === term) return;
        if (rendered !== row?.message_id || highlighted !== term) {
          const text = row?.text ?? "";
          const index = term ? text.indexOf(term) : -1;
          if (index < 0) body.textContent = text;
          else body.replaceChildren(text.slice(0, index), node("mark", term), text.slice(index + term.length));
          body.scrollTop = 0;
          highlighted = term;
          // Reveal the first literal hit inside the excerpt. Keep the page,
          // keyboard and the full, unmarked source where the reader left them.
          const hit = body.firstElementChild?.getClientRects()[0];
          if (hit && hit.bottom > body.getBoundingClientRect().bottom)
            body.scrollTop = hit.top - body.getBoundingClientRect().top - body.clientHeight / 3;
        }
        rendered = row?.message_id;
        language = locale.value;
        if (!row) return meta.replaceChildren();
        const who = t(row.own ? "you" : outgoing ? "reviewerName" : "author");
        person.textContent = who + " · #" + row.sequence;
        const format = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "medium" });
        meta.replaceChildren(person, timestamp(row.sent_at, format));
      }
      return { article, draw };
    }

    function disclose(open) {
      editor.hidden = !open;
      // Keep the focused button and search field together even when the
      // explanation wraps to several lines at large text sizes.
      if (!select) (open ? lead : toggle).after(help);
      if (!open) query.value = "";
      cursor = undefined;
      update();
      // Show where to type without opening the keyboard just to browse.
      if (open) query.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    function available() {
      const term = query.value.trim();
      return messages().filter(row => !ids.includes(row.message_id)
        && row.message_id !== pinned && row.text.includes(term));
    }

    function step(delta) {
      const options = available();
      const index = options.findIndex(row => row.message_id === cursor);
      if (index < 0 || !options[index + delta]) return;
      cursor = options[index + delta].message_id;
      update();
    }

    function label(control, value) {
      if (control.textContent !== value) control.textContent = value;
    }

    function update() {
      const rows = messages();
      const options = editor.hidden ? [] : available();
      const ref = rows.find(row => row.message_id === pinned);
      const count = rows.length - ids.length - Number(!!ref);
      const added = select ? 0 : rows.filter(row => row.sequence > start).length;
      slot.hidden = !count && !ref;
      toggle.hidden = !count;
      toggle.setAttribute("aria-expanded", String(!editor.hidden));
      const action = t(select ? "findQuote" : ref ? "changeNote" : "findNote");
      label(toggle, !editor.hidden ? t("hideNotes") : added ? action + " · " + t("newNotes").replace("{n}", added) : action);
      reference.draw(ref);
      label(help, t("noteHelp"));
      help.hidden = !ref && editor.hidden;
      label(source, t("inContext"));
      label(remove, t("removeNote"));
      label(heading, t(ids.length ? "filterNotes" : "filterQuotes"));
      label(previous, t("earlierNote"));
      label(next, t("laterNote"));
      const row = options.find(item => item.message_id === cursor)
        ?? options.find(item => item.sequence > start) ?? options[0];
      label(keep, select ? (row ? t("pickQuote").replace("{n}", row.sequence) : "") : t(ref ? "replaceNote" : "keepNote"));
      cursor = row?.message_id;
      candidate.draw(row, row ? query.value.trim() : "");
      const index = options.indexOf(row);
      label(position, row ? t("notePosition").replace("{i}", index + 1).replace("{n}", options.length)
        : editor.hidden ? "" : t(ids.length ? "noNotes" : "noQuotes"));
      pager.hidden = !row;
      const focused = document.activeElement;
      previous.hidden = next.hidden = options.length < 2;
      previous.disabled = index <= 0;
      next.disabled = index < 0 || index >= options.length - 1;
      if (focused === previous && previous.disabled) next.focus({ preventScroll: true });
      if (focused === next && next.disabled) previous.focus({ preventScroll: true });
    }

    toggle.setAttribute("aria-controls", "extra-editor");
    editor.id = "extra-editor";
    editor.hidden = true;
    editor.setAttribute("aria-labelledby", "extra-toggle");
    query.id = "extra-find";
    query.setAttribute("aria-controls", "extra-candidate");
    if (select) query.setAttribute("aria-describedby", "comparison-hint");
    query.type = "search";
    query.autocomplete = "off";
    query.spellcheck = false;
    query.maxLength = 2000;
    query.oninput = () => {
      if (slot.contains(query) && !editor.hidden) {
        cursor = undefined;
        update();
      }
    };
    query.onkeydown = event => {
      if (event.key !== "Escape" || event.isComposing || !slot.contains(query) || editor.hidden) return;
      if (query.value) return;
      disclose(false);
      toggle.focus();
    };
    position.setAttribute("role", "status");
    position.className = help.className = "hint";
    pager.className = actions.className = "extra-line";
    source.setAttribute("aria-controls", "thread-messages");
    source.setAttribute("aria-describedby", "extra-reference-name");
    keep.setAttribute("aria-describedby", "extra-candidate-name");
    actions.append(source, remove);
    reference.article.append(actions);
    lead.append(heading, query);
    pager.append(previous, next, keep);
    editor.append(lead, position, candidate.article, pager);
    slot.append(toggle);
    if (!select) slot.append(help);
    // Even a long pinned quote must leave search one Tab from its toggle.
    slot.append(editor);
    if (!select) slot.append(reference.article);
    function findSecond(term) {
      query.value = term;
      disclose(true);
      query.focus();
      query.select();
    }
    return { slot, ids, update, findSecond };
  }

  function focusSearch() {
    const query = view?.slot.querySelector("input");
    if (!query || query.closest("[hidden]")) return false;
    query.focus();
    return true;
  }
  return { clear, refresh, focusSearch };
}
