// The console may only submit a side, a preset row and the current revision.
// No control is derived from the content of a post.
"use strict";
const main = document.querySelector("main");
const groups = document.querySelector("#groups");
const pause = document.querySelector("#pause");
const lose = document.querySelector("#lose");
const statusLine = document.querySelector("#status");
let revision = 0;

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function panel(model, side) {
  const { step, paused } = model;
  const group = model.groups[side], peer = model.groups[1 - side];
  const section = element("section");
  section.id = "team-" + side;
  section.setAttribute("aria-labelledby", "title-" + side);
  const head = element("div", "", "head");
  const title = element("h2", group.name);
  title.id = "title-" + side;
  const hint = element("code", group.suffix);
  hint.title = "小组标识末八位";
  head.append(title, element("span", group.size + " 人"), hint);
  section.append(head);
  const list = element("ol");
  section.append(list);
  function button(label, action, row, muted = false) {
    const button = element("button", label, muted ? "" : "primary");
    button.type = "button";
    button.dataset.action = action;
    button.disabled = paused && !["withdraw", "add"].includes(action);
    if (action === "offer") button.setAttribute("aria-describedby", "note-" + side + "-" + row);
    button.addEventListener("click", () => run(action, side, row, model.revision));
    return button;
  }
  group.rows.forEach(({ text, own, confirmed }, row) => {
    const selected = step && step.from === side && step.row === row;
    const item = element("li", "", selected ? "selected" : "");
    const label = own ? "负责人" : row === 0 ? "成员 · 仅本组" : "负责人 · 来自" + peer.name;
    const line = element("p", row && !own ? text.slice(text.indexOf("\n") + 1) : text);
    line.id = "note-" + side + "-" + row;
    item.append(element("span", label), line);
    if (confirmed) item.append(element("span", "已转述", "flag"));
    else if (own && !step) item.append(button("申请转述", "offer", row, true));
    if (selected) item.append(element("span", "已选中", "flag"));
    list.append(item);
  });
  if (step) {
    const prompt = element("div", "", "decision");
    const incoming = side !== step.from;
    const unknown = step.state === "unknown", proposed = step.state === "proposed";
    if (unknown) {
      prompt.append(element("p", incoming ? "请以本组记录为准，等待发起组核对。" : "发起组还没收到回执。"));
      if (!incoming) prompt.append(button("只核对回执", "check"));
    } else if (incoming) {
      prompt.append(element("p", proposed ? peer.name + "申请转述一条纪要，接收后本组 " + group.size + " 人可见。"
        : "已同意本次转述。发出前仍可撤回。"));
      if (proposed) prompt.append(button("同意接收", "accept"));
      prompt.append(button(proposed ? "拒绝" : "撤回同意", "withdraw", null, true));
    } else {
      prompt.append(element("p", proposed ? "等待" + peer.name + "同意。" : "转述给" + peer.name + "当前 " + peer.size + " 人。"));
      if (!proposed) prompt.append(button("确认转述", "send"));
      prompt.append(button("取消申请", "withdraw", null, true));
    }
    const review = prompt.querySelector("p");
    review.tabIndex = -1;
    review.id = "review-" + side;
    const selected = section.querySelector(".selected p");
    for (const action of prompt.querySelectorAll("button")) {
      action.setAttribute("aria-describedby", selected ? review.id + " " + selected.id : review.id);
    }
    section.append(prompt);
  }
  if (group.more) section.append(button("补一条示例", "add", null, true));
  return section;
}

async function run(action, side, row, expected = revision) {
  if (expected !== revision || (revision && main.ariaBusy === "true")) return;
  main.ariaBusy = "true";
  const loss = lose.checked;
  lose.disabled = true;
  const model = await window.stepDemo?.({ action, side, row, lose: loss, revision }).catch(() => null);
  if (!model) {
    document.querySelector("#error").hidden = false;
    for (const button of document.querySelectorAll("button")) button.disabled = true;
    statusLine.hidden = true;
    main.ariaBusy = "false";
    return;
  }
  revision = model.revision;
  if (action === "send") lose.checked = false;
  lose.disabled = model.step?.state === "unknown";
  pause.textContent = model.paused ? "恢复交换" : "暂停交换";
  pause.disabled = false;
  statusLine.textContent = model.status;
  statusLine.classList.toggle("attention", model.paused || model.step?.state === "unknown");
  groups.replaceChildren(panel(model, 0), panel(model, 1));
  main.ariaBusy = "false";
  if (action === "view" || action === "pause") return;
  const target = ["offer", "accept"].includes(action) ? 1 - side : side;
  const section = document.getElementById("team-" + target);
  // Changing sides must never put a second affirmative action under Enter.
  const preferred = action === "add" ? "[data-action=add]" : ".decision p";
  (section.querySelector(preferred) || section.querySelector("button:enabled") || pause).focus();
}

pause.addEventListener("click", () => run("pause"));
run("view");
