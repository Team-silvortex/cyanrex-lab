// Operator's view of two disposable fixtures. Only the preset minutes below
// can be posted. There is no address, file, credential or arbitrary text input.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { post } from "../tests/helpers/groupPages.mjs";
import { reconcile } from "../tests/helpers/groupLink.mjs";
import { messages, offer, team } from "../tests/helpers/groupTeam.mjs";

const examples = [
  { name: "编辑组", member: "小岚", internal: "排版批注放在内部校样里。", lines: [
    "周三上午十点，在阅览室一起核对初稿。",
    "请把修订意见标在第二页。",
    "附录已排到正文后面，周五一起定稿。",
  ] },
  { name: "校对组", member: "小松", internal: "先在组内核对人名和页码。", lines: [
    "收到。我们会带两份纸质校样。",
    "目录已校完，第二页还有两处建议。",
    "周五可以定稿，记得带上封面。",
  ] },
];

async function source(t, sample, managedShutdown) {
  const group = await team(t, sample.member, sample.name, { managedShutdown });
  await post(group.member, sample.internal);
  const owned = new Map();
  async function add() {
    if (owned.size >= sample.lines.length) throw new Error("limit");
    const index = (await messages(group.member)).length;
    const text = sample.lines[owned.size];
    owned.set(index, { operation: await group.write(text), text });
  }
  await add();
  async function view() {
    const history = await messages(group.member);
    for (const [index, row] of owned) assert.equal(history[index], row.text);
    assert.equal(history[0], sample.internal);
    return {
      name: sample.name, size: group.scope.size, suffix: group.group.slice(-8),
      more: owned.size < sample.lines.length,
      rows: history.map((text, index) => ({
        text, own: owned.has(index), confirmed: owned.get(index)?.confirmed === true,
      })),
    };
  }
  return { ...group, owned, add, view };
}

function exercise(teams) {
  let current, paused = false, revision = 0, inFlight;
  let status = "从任一组申请转述一条纪要。另一组同意前，正文留在本组。";
  const check = condition => { if (!condition) throw new Error("step"); };
  async function act({ action, side, row, lose }) {
    if (action === "pause") {
      paused = !paused;
      status = paused ? "已暂停组间交换。两组仍可分别记录，也能撤回同意。" : "已恢复交换。没有自动补发。";
      return;
    }
    check(side === 0 || side === 1);
    const me = teams[side], other = teams[1 - side];
    if (action === "add") {
      await me.add();
      status = "只记入了本组。对方没有收到这条纪要。";
      return;
    }
    if (action === "offer") {
      const choice = me.owned.get(row);
      check(!paused && !current && choice && !choice.confirmed);
      const round = await offer(me, other, choice.operation);
      current = { from: side, row, round, state: "proposed" };
      status = "已提交申请。对方收到了请求，尚未收到正文。";
      return;
    }
    check(current);
    const incoming = current.from !== side;
    if (action === "withdraw") {
      check(current.state !== "unknown");
      await me.peer.withdraw();
      // End this one exercise on both consoles. Neither membership changes.
      await other.peer.withdraw();
      current = null;
      status = "本轮已结束，未发送正文。再次转述需要双方重新同意。";
    } else if (action === "accept") {
      check(!paused && incoming && current.state === "proposed");
      await me.peer.accept(current.round);
      current.state = "accepted";
      status = "接收组已同意。请发起组再核对选中的纪要，然后确认转述。";
    } else {
      const recovery = current.state === "unknown";
      check(!paused && !incoming && (recovery ? action === "check" : action === "send" && current.state === "accepted"));
      const before = await me.peer.stats();
      try {
        await reconcile(me.peer, other.peer, !recovery && lose === true ? "lose-peer-ack" : undefined);
      } catch (error) {
        if (!["link", "unknown"].includes(error.message) || (await me.peer.stats()).state !== "unknown") throw error;
        current.state = "unknown";
        status = "回执中断，发起组尚未确认结果。只核对原操作，不要重发。";
        return;
      }
      const after = await me.peer.stats();
      if (recovery) assert.equal(after.bodies, before.bodies);
      me.owned.get(current.row).confirmed = true;
      status = after.bodies === before.bodies
        ? "已核对原回执，没有重复转述。" : "已由接收组负责人转述，原操作回执已核对。";
      current = null;
    }
  }
  async function update(request) {
    if (request.action !== "view") await act(request);
    const groups = await Promise.all(teams.map(team => team.view()));
    const step = current ? { from: current.from, row: current.row, state: current.state } : null;
    return { groups, paused, step, status, revision: ++revision };
  }
  return async request => {
    // Reload observes an ongoing action. An old button can never repeat it.
    if (request?.action === "view" && request.revision === 0) {
      if (inFlight) return inFlight;
    } else check(!inFlight && request?.revision === revision);
    inFlight = update(request);
    try { return await inFlight; } finally { inFlight = null; }
  };
}

export async function workshop(t, { visible = false } = {}) {
  const teams = [await source(t, examples[0], visible), await source(t, examples[1], visible)];
  const { chromium } = await import(pathToFileURL(process.env.CYANREX_PLAYWRIGHT_MODULE).href);
  const dir = await mkdtemp(join(tmpdir(), "cyanrex-group-demo-"));
  let browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally { await rm(dir, { recursive: true, force: true }); }
  });
  browser = await chromium.launch({ headless: !visible, executablePath: process.env.CYANREX_CHROMIUM_PATH,
    ...(visible ? { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false } : {}),
    env: { ...process.env, XDG_CONFIG_HOME: join(dir, "config"), XDG_CACHE_HOME: join(dir, "cache"),
      XDG_DATA_HOME: join(dir, "data") } });
  const context = await browser.newContext({ viewport: visible ? null : { width: 1220, height: 900 },
    serviceWorkers: "block", acceptDownloads: false });
  const page = await context.newPage();
  const [entry, style, script] = ["index.html", "style.css", "view.js"].map(f => new URL(f, import.meta.url).href);
  await context.route("**/*", route => [entry, style, script].includes(route.request().url())
    ? route.continue() : route.abort());
  const step = exercise(teams);
  await page.exposeBinding("stepDemo", async ({ frame }, request) => {
    if (frame !== page.mainFrame() || frame.url() !== entry) return null;
    try { return await step(request); } catch { return null; }
  });
  page.setDefaultTimeout(12000);
  await page.goto(entry);
  await page.locator('main[aria-busy="false"]').waitFor();
  assert.ok(await page.locator("#error").isHidden());
  return { page, teams };
}
