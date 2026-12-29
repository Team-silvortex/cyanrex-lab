// The host returns data, never markup. Use full public identifiers for confirmation even
// when an alias and a short suffix suffice in the scrolling discussion.
export function node(tag, text, cls, id) {
  const element = document.createElement(tag);
  if (id) element.id = id;
  if (cls) element.className = cls;
  if (text !== undefined && text !== null) element.textContent = text;
  return element;
}
export function block(cls="stack", id) { return node("div",null,cls,id); }
export function paragraph(text,cls="muted") { return node("p",text,cls); }
// Keep the selectable identifier separate from its translated label.
export function messageCode(value) {
  const code=node("code",value,"mono");
  code.translate=false;
  return code;
}
export function identity(m) { return m.alias + " · " + m.actor; }
export function short(m) { return m.alias + " · " + m.actor.slice(-8); }
export function when(seconds) { return new Date(seconds * 1000).toLocaleString(document.documentElement.lang); }
export function rawButton(label,id,cls,click) {
  const b = node("button",label,cls,id);
  b.type = "button";
  b.onclick = click;
  return b;
}

export function confirmation(t, title, details, options, resolve) {
  const dialog = node("dialog",null,"","confirm");
  const heading = node("h2",t(title),"","confirm-title");
  dialog.setAttribute("aria-labelledby",heading.id);
  const review=block("stack","confirm-review");
  review.setAttribute("role","region");
  review.setAttribute("aria-labelledby",heading.id);
  review.tabIndex=0;
  review.autofocus=true;
  dialog.append(heading,review);
  for (const item of details) {
    if (item instanceof Node) review.append(item);
    else if (item !== undefined) review.append(paragraph(item,"inset"));
  }
  const controls = block("actions");
  let settled = false;
  function finish(answer) {
    if (settled) return;
    settled = true;
    dialog.close();
    dialog.remove();
    resolve(answer);
  }
  const cancel = rawButton(t("cancel"),"cancel-action","",()=>finish(false));
  controls.append(cancel,rawButton(t(options.confirm || title),"confirm-action",options.danger ? "danger" : "primary",
    () => finish(true)));
  dialog.append(controls);
  // The native close event can arrive after the user has picked another file.
  // Resolve the active dialog now, before any subsequent input can target the old form.
  dialog.oncancel = event => { event.preventDefault(); finish(false); };
  dialog.onclose = () => finish(false);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function controls({t, state, perform}) {
  function button(key,fn,id,cls="",subject) {
    const b = rawButton(t(key),id,cls,()=>perform(fn,b));
    if (subject) b.setAttribute("aria-label",t(key)+" · "+subject);
    b.dataset.action = key;
    return b;
  }
  function field(parent,key,id,options={}) {
    const label = node("label",t(key));
    const input = node(options.area ? "textarea" : "input",null,options.cls,id);
    if (options.area) input.rows = options.rows || 3;
    if (options.file) {
      input.type = "file";
      input.accept = ".json,application/json";
    } else {
      input.autocomplete = "off";
      input.value = state.draft[id] || "";
      input.oninput = () => { state.draft[id] = input.value; };
    }
    label.append(input);
    parent.append(label);
    return input;
  }
  function form(id,key,submit) {
    const form = node("form");
    form.autocomplete = "off";
    const b = node("button",t(key),"primary",id);
    b.type = "submit";
    form.onsubmit = event => {
      event.preventDefault();
      const source=document.activeElement;
      if (!b.disabled) void perform(submit,form.contains(source)?source:b);
    };
    return {form,submit:b};
  }
  return { button, field, form };
}
