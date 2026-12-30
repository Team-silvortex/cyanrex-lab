// Only compare explicit schedule lines in two selected messages. A weekday has
// no implied week, and a different label is never a vote on the same question.
import { messageBytes as dateMessageBytes, validMessage as validDatedReply } from "./receipt-contracts.js";

function scheduleValue(value) {
  if (/^(?!0000)\d{4}-\d\d-\d\d$/.test(value)) {
    const day = new Date(value + "T00:00:00Z");
    if (Number.isFinite(day.getTime()) && day.toISOString().startsWith(value)) return value;
  }
  const zh = /^(?:周|週|星期)([一二三四五六日天])$/.exec(value);
  if (zh) return "一二三四五六日".indexOf(zh[1].replace("天", "日"));
  if (/^[월화수목금토일]요일$/.test(value)) return "월화수목금토일".indexOf(value[0]);
  const en = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const index = en.indexOf(value.toLowerCase());
  if (index !== -1) return index;
}

function scheduleParts(line) {
  const field = /^([\p{L}\p{N}][\p{L}\p{N} _-]{0,47})[：:](.*)$/u.exec(line);
  if (field) return [field[1].trimEnd(), field[2].trimStart()];
  // Short, complete entries from meeting notes. Never extract a substring
  // from a question, negation, conditional or free-form instruction.
  const short = /^((?:周|週|星期)[一二三四五六日天])(交稿|定稿|提交|进场|進場)(\s*[?？]+)?$/.exec(line);
  // A short question counts as a mention, never as a proposed date.
  if (short) return [short[2], short[3] ? "" : short[1]];
}

function dateLines(text) {
  const lines = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim(), parts = scheduleParts(line);
    if (!parts) continue;
    const [subject, value] = parts;
    lines.push({ subject, line, value, key: scheduleValue(value) });
  }
  return lines;
}

function matchDates(first, second) {
  const bySubject = new Map(), unclear = new Set();
  for (const [source, entries] of [first, second].entries()) {
    let found = false;
    for (const { subject, line, value, key } of entries) {
      if (key === undefined) {
        unclear.add(subject);
        continue;
      }
      found = true;
      const option = { source, line, value };
      const existing = bySubject.get(subject);
      if (!existing) {
        bySubject.set(subject, { subject, options: [option], disputed: false });
        continue;
      }
      // Repeated fields within one message and weekday vs calendar date
      // comparisons need the original context. Do not offer a partial merge.
      if (existing.options.at(-1).source === source) return [];
      const previous = scheduleValue(existing.options[0].value);
      if (typeof previous !== typeof key) return [];
      existing.disputed = previous !== key;
      existing.options.push(option);
    }
    if (!found) return [];
  }
  if (bySubject.size > 8 || [...unclear].some(name => bySubject.has(name))) return [];
  return [...bySubject.values()];
}

export function compareDates(first, second) {
  return matchDates(dateLines(first), dateLines(second));
}

// Index only the loaded window, only while a person is choosing. Do not pair
// every message with every other message, infer who is right or pick two of three.
export function datePairs(messages) {
  const names = new Map();
  for (const { sequence, text } of messages) {
    const entries = dateLines(text);
    for (const { subject, value, key } of entries) {
      const group = names.get(subject) ?? [];
      if (group.length < 3) group.push({ sequence, value, key, entries });
      names.set(subject, group);
    }
  }
  const seen = new Set(), pairs = [];
  for (const [subject, group] of names) {
    if (group.length !== 2) continue;
    const [a, b] = group;
    if (a.sequence === b.sequence || a.key === b.key || typeof a.key !== typeof b.key) continue;
    const key = a.sequence + "/" + b.sequence;
    if (seen.has(key)) continue;
    seen.add(key);
    if (matchDates(a.entries, b.entries).length) {
      pairs.push({ subject, sequences: [a.sequence, b.sequence], values: [a.value, b.value] });
    }
  }
  return pairs;
}

export function dateDraft(items, choices, pending) {
  const lines = [];
  let remaining = 0;
  for (const { subject, options, disputed } of items) {
    const choice = choices.get(subject);
    if (!disputed) lines.push(options[0].line);
    else if (choice === "pending") lines.push(subject + " · " + pending);
    else if (choice === "both") lines.push(...options.map(option => option.line));
    else if (choice === 0 || choice === 1) lines.push(options[choice].line);
    else remaining++;
  }
  return { lines, remaining };
}

function alreadyInDraft(text, items) {
  return text.split("\n").some(raw => {
    const line = raw.trim(), field = scheduleParts(line);
    return items.some(({ subject }) => field?.[0] === subject || line.startsWith(subject + " · "));
  });
}

// Remember only the disputed lines we inserted, never a copy of the personal
// draft. Positions use textarea UTF-16 offsets. The message limit uses UTF-8.
function keepUntouchedLines(placed, text, edit) {
  if (text.length > dateMessageBytes) return placed.clear();
  for (const [subject, span] of placed) {
    if (edit) {
      if (edit.end <= span.start) span.start += text.length - edit.length;
      else if (edit.start < span.start + span.text.length) {
        placed.delete(subject);
        continue;
      }
    }
    const end = span.start + span.text.length;
    if (span.start < 0 || text.slice(span.start, end) !== span.text
        || (span.start && text[span.start - 1] !== "\n") || (end < text.length && text[end] !== "\n")
        || alreadyInDraft(text.slice(0, span.start) + text.slice(end), [{ subject }])) {
      placed.delete(subject);
    }
  }
}

function dateEdits({ items, choices, placed }, before, pending) {
  const changed = placed ? items.filter(({ subject }) =>
    placed.has(subject) && placed.get(subject).choice !== choices.get(subject)) : items;
  const { lines, remaining } = dateDraft(changed, choices, pending);
  const text = lines.join("\n");
  if (before.length > dateMessageBytes) return { text, key: "datesTooLong" };
  if (remaining) return { text, remaining, key: "datesMissing" };
  if (!changed.length) return { text, key: "datesAdded" };
  if (!placed && alreadyInDraft(before, items)) return { text, key: "datesExists" };
  const patches = [];
  const next = new Map();
  const separator = before && !before.endsWith("\n") ? "\n" : "";
  let offset = placed ? 0 : before.length + separator.length;
  for (const item of items) {
    const { subject, disputed } = item;
    const old = placed?.get(subject);
    if (placed && !old) continue;
    const choice = choices.get(subject);
    // Changing the display language alone must not translate a previous decision.
    const value = old && old.choice === choice ? old.text : dateDraft([item], choices, pending).lines.join("\n");
    if (disputed) next.set(subject, { choice, start: (old?.start ?? 0) + offset, text: value });
    if (!old) offset += value.length + 1;
    else if (old.text !== value) {
      patches.push({ start: old.start, end: old.start + old.text.length, value });
      offset += value.length - old.text.length;
    }
  }
  if (!placed) patches.push({ start: before.length, end: before.length, value: separator + text });
  // Check the complete result before touching even the first line. Later lines
  // are updated first so an earlier change in length cannot shift the targets.
  let result = before;
  for (const { start, end, value } of patches.reverse()) result = result.slice(0, start) + value + result.slice(end);
  if (!validDatedReply(result)) return { text, key: "datesTooLong" };
  return { text, key: placed ? "datesChanges" : "datesLocal", patches, next };
}

// Scoped to one comparison. A choice edits only the proposed lines. The
// composer remains the single owner of all unsent text, including later edits.
export function datePanel({ el, locale, node, t }) {
  const panel = el("compared-dates"), draft = el("message-text");
  const links = el("date-pairs");
  let current, edit, ownInput, lastBottom;
  function clearPanel() {
    current = edit = lastBottom = undefined;
    panel.hidden = true;
    panel.replaceChildren();
  }

  // The keyboard may shrink the textarea *after* focus. Only follow an
  // insertion that still has the caret and scroll position we left there.
  function showBottom() {
    draft.scrollTop = draft.scrollHeight;
    lastBottom = draft.scrollTop;
  }
  function resize() {
    if (lastBottom === undefined) return;
    if (document.activeElement === draft && draft.selectionStart === draft.value.length &&
        Math.abs(draft.scrollTop - lastBottom) <= 1) showBottom();
    else lastBottom = undefined;
  }
  draft.addEventListener("blur", () => { lastBottom = undefined; });

  function suggest(messages, select) {
    const pairs = messages ? datePairs(messages) : [];
    const pairKey = ({ subject, sequences }) => sequences.join("/") + "/" + subject;
    const keys = new Set(pairs.map(pairKey));
    // Drop obsolete siblings first so the node with keyboard focus need not
    // move when an earlier choice disappears. Do not steal focus from a draft.
    const controls = new Map();
    for (const button of [...links.children]) {
      const key = button.dataset.key;
      if (keys.has(key)) controls.set(key, button);
      else {
        if (messages && button === document.activeElement) el("comparison-heading").focus({ preventScroll: true });
        button.remove();
      }
    }
    links.hidden = el("date-pairs-title").hidden = !pairs.length;
    for (const [index, pair] of pairs.entries()) {
      const key = pairKey(pair);
      if (controls.has(key)) continue;
      const { subject, sequences, values } = pair;
      const button = node("button");
      button.type = "button";
      button.dataset.key = key;
      button.append(node("strong", subject), node("span", values.map((day, i) => day + " #" + sequences[i]).join(" / ")));
      button.onclick = () => { if (links.contains(button)) select(sequences); };
      button.setAttribute("aria-describedby", "date-pairs-title");
      links.insertBefore(button, links.children[index] ?? null);
    }
  }

  // A condition in the rest of the conversation can matter without being a
  // third date. Link literal matches to their original rows, never to choices.
  function otherMentions(items, rows, outgoing, inspect) {
    const details = node("details"), title = node("summary"), links = node("div");
    details.id = "dates-mentions";
    details.append(title, links);
    const subjects = items.map(item => item.subject);
    function sync(messages) {
      const previous = new Map([...links.children].map(b => [b.dataset.sequence, b]));
      const names = new Set();
      let count = 0;
      for (const { sequence, text, own } of messages) {
        if (rows.some(row => row.sequence === sequence)) continue;
        const matches = subjects.filter(subject => text.includes(subject));
        if (!matches.length) continue;
        for (const name of matches) names.add(name);
        if (!previous.delete(String(sequence))) {
          const who = t(own ? "you" : outgoing ? "reviewerName" : "author");
          const link = node("button", matches.join(" / ") + " · " + who + " #" + sequence);
          link.type = "button";
          link.className = "link";
          link.dataset.sequence = sequence;
          link.setAttribute("aria-controls", "thread-messages");
          link.onclick = () => {
            if (current?.open && details.open && panel.contains(link)) inspect(sequence);
          };
          links.insertBefore(link, links.children[count] ?? null);
        }
        count++;
      }
      for (const stale of previous.values()) stale.remove();
      details.hidden = !count;
      const [name] = names;
      const label = names.size === 1 ? t("datesAlso").replace("{term}", () => name) : t("datesMentions");
      const caption = count ? label + " · " + count : "";
      if (title.textContent !== caption) title.textContent = caption;
    }
    return { details, sync };
  }

  function render(state, rows, outgoing, inspect) {
    const { items, choices } = state;
    const heading = node("h4"), body = node("div");
    heading.id = "dates-title";
    body.id = "dates-body";
    const toggle = node("button", t("datesTitle") + " · " + rows.map(row => "#" + row.sequence).join(" / "));
    toggle.type = "button";
    toggle.id = "dates-toggle";
    toggle.setAttribute("aria-controls", body.id);
    function disclose(open) {
      state.open = open;
      body.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }
    disclose(state.open);
    toggle.onclick = () => { if (panel.contains(toggle)) disclose(!state.open); };
    heading.append(toggle);
    const help = node("p", t("datesHelp")), newer = node("p", t("datesNewer"));
    help.className = newer.className = "hint";
    newer.id = "dates-newer";
    newer.setAttribute("role", "status");
    const preview = node("div"), status = node("p"), bar = node("div");
    preview.id = "dates-preview";
    preview.setAttribute("role", "group");
    preview.setAttribute("aria-label", t("datesPreview"));
    preview.dir = "auto";
    // Refer to the visible lines directly. The named group's accessible name
    // describes the region but omits the proposed dates.
    const changes = node("span");
    changes.id = "dates-preview-lines";
    preview.append(changes);
    status.id = "dates-status";
    status.className = "hint";
    status.setAttribute("role", "status");
    bar.className = "heading";
    const append = node("button", t("datesAppend"));
    append.type = "button";
    append.id = "dates-append";
    append.setAttribute("aria-controls", "message-text");
    append.setAttribute("aria-describedby", "dates-status dates-preview-lines");
    const groups = new Map();

    function update() {
      if (state.placed) keepUntouchedLines(state.placed, draft.value);
      for (const [subject, { group, note }] of groups) {
        const manual = !!state.placed && !state.placed.has(subject);
        group.disabled = manual;
        note.hidden = !manual;
      }
      const plan = dateEdits(state, draft.value, t("datesPending"));
      const { text, remaining, key } = plan;
      if (changes.textContent !== text) changes.textContent = text;
      preview.hidden = !text;
      const message = t(key).replace("{n}", remaining);
      if (status.textContent !== message) status.textContent = message;
      status.toggleAttribute("data-warning", !plan.patches && key !== "datesAdded");
      const action = t(state.placed ? "datesUpdate" : "datesAppend");
      if (append.textContent !== action) append.textContent = action;
      append.disabled = draft.disabled || draft.readOnly || !plan.patches;
      return plan;
    }

    function option(group, subject, choice, caption, name) {
      const label = node("label"), input = node("input");
      input.type = "radio";
      input.name = name;
      input.checked = choices.get(subject) === choice;
      input.onchange = () => {
        if (group.disabled || !input.checked || body.hidden || !panel.contains(input)) return;
        choices.set(subject, choice);
        update();
      };
      label.append(input, node("span", caption));
      group.append(label);
    }

    const mentions = otherMentions(items, rows, outgoing, inspect);
    body.append(help, newer, mentions.details);
    for (const [index, item] of items.entries()) {
      if (!item.disputed) continue;
      const group = node("fieldset"), name = "date-choice-" + index;
      group.append(node("legend", item.subject));
      for (const { source, value } of item.options) {
        const author = t(rows[source].own ? "you" : outgoing ? "reviewerName" : "author");
        option(group, item.subject, source, value + " · " + author + " #" + rows[source].sequence, name);
      }
      option(group, item.subject, "pending", t("datesPending"), name);
      option(group, item.subject, "both", t("datesBoth"), name);
      const note = node("p", t("datesManual"));
      note.className = "hint";
      groups.set(item.subject, { group, note });
      group.append(note);
      body.append(group);
    }
    append.onclick = () => {
      if (body.hidden || !panel.contains(append) || document.hidden) return;
      const plan = update();
      if (append.disabled) return;
      for (const { value, start, end } of plan.patches) draft.setRangeText(value, start, end, "end");
      state.placed = plan.next;
      ownInput = new Event("input", { bubbles: true });
      draft.dispatchEvent(ownInput);
      ownInput = undefined;
      // Let the native caret reveal a revised line inside the textarea.
      // Scrolling the page to the field alone can leave that line offscreen.
      draft.focus();
      if (draft.selectionEnd === draft.value.length) showBottom();
      draft.scrollIntoView({ block: "center", inline: "nearest" });
    };
    bar.append(status, append);
    body.append(preview, bar);
    panel.replaceChildren(heading, body);
    panel.hidden = false;
    return { newer, update, mentions };
  }

  function refresh(rows, outgoing, total, messages, inspect) {
    if (rows.length === 2 && draft.readOnly && panel.contains(document.activeElement)) {
      el("comparison-heading").focus({ preventScroll: true });
    }
    if (rows.length !== 2 || draft.disabled || draft.readOnly) return clearPanel();
    // The enclosing thread checks ids, immutable content and revision before
    // every refresh. Older pages and later messages don't change this pair.
    if (!current || rows.some((row, i) => row.message_id !== current.ids[i])) {
      const items = compareDates(rows[0].text, rows[1].text);
      if (!items.length) return clearPanel();
      current = { items, ids: rows.map(row => row.message_id), choices: new Map(), total, open: true };
    }
    if (current.language !== locale.value) {
      current.language = locale.value;
      current.view = render(current, rows, outgoing, inspect);
    }
    current.view.newer.hidden = total <= current.total;
    current.view.mentions.sync(messages);
    current.view.update();
  }

  // A person can take over just one line. Once touched, that line is never
  // reclaimed from an identical paste or undo in this comparison.
  draft.addEventListener("beforeinput", event => {
    edit = current?.placed && event.isTrusted && !event.inputType.startsWith("history")
      ? { start: draft.selectionStart, end: draft.selectionEnd, length: draft.value.length,
        multiline: event.inputType === "insertText" && event.data?.includes("\n") } : undefined;
  });
  draft.addEventListener("input", event => {
    lastBottom = undefined;
    const before = edit;
    edit = undefined;
    if (current?.placed && event !== ownInput) {
      if (!draft.value) {
        current.placed = undefined;
        current.choices.clear();
        for (const input of panel.querySelectorAll("input:checked")) input.checked = false;
      } else if (!before || !event.isTrusted) current.placed.clear();
      else {
        // Chrome can emit multiple input notifications for one multiline
        // insertion. Only the first adjusts offsets. Recheck the exact lines
        // on every notification, and retire unknown changes.
        if (!before.applied) keepUntouchedLines(current.placed, draft.value, before);
        if (before.multiline && event.inputType === "insertText" &&
            (!before.applied || (before.length === draft.value.length && before.end === draft.selectionEnd))) {
          edit = { applied: true, multiline: true, length: draft.value.length, end: draft.selectionEnd };
        } else if (before.applied) current.placed.clear();
      }
    }
    current?.view.update();
  });
  return { clear() { clearPanel(); suggest(); }, refresh, suggest, resize };
}
