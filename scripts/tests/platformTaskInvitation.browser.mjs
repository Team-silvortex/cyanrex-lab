import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { setup, active, invalid, failed, SESSION, INDEX, TASK } from "./platformTasks/browserFixture.mjs";
import { content, entry, page, id, copy, owner } from "./platformTasks/data.mjs";

const root = "/platform/v1/reviews/", path = TASK + id(10);
const policy = { name: "minutes.review", version: 2 };
const reviewers = [{ reviewer_id: id(50), label: "Ming <test>" }, { reviewer_id: id(51), label: "Yun" }];
const audience = { schema_version: 1, owner_id: owner.principal_id, policy, reviewers };
let browser;
before(async () => {
  assert.ok(process.env.CYANREX_PLAYWRIGHT_MODULE && process.env.CYANREX_CHROMIUM_PATH);
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE);
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => browser?.close());

async function fixture(t, options = {}) {
  const selected = entry(10, options.empty ? { payload_items: 0 } : { status: options.status ?? "draft" });
  const snapshot = content(selected, options.empty ? [] : undefined);
  const f = await setup(browser, { collaboration: true, ...options, api: (record, host) => {
    const send = (code, body) => host.respond(record, code, body);
    if (record.path === SESSION) return send(200, active);
    if (record.path === INDEX) return send(200, page([selected]));
    if (record.path === path) {
      if (host.api(path).length > 1 && options.reread) return options.reread(send, copy(snapshot), host.api(path).length);
      return send(200, snapshot);
    }
    if (record.path === root + "audience") return options.list ? options.list(send) : send(200, audience);
    const data = JSON.parse(record.body);
    if (record.path === root + "preflight") {
      const { task_id, task_revision, reviewer_id } = data;
      const response = { schema_version: 1, eligible: true, task_id, task_revision, reviewer_id, policy };
      return options.check ? options.check(send, response) : send(200, response);
    }
    if ([root + "invite", root + "share"].includes(record.path)) {
      const ack = { schema_version: 1, delegation_id: data.delegation_id, delegation_revision: 1 };
      return options.issue ? options.issue(send, ack, record) : send(201, ack);
    }
    return send(404, failed);
  } });
  t.after(async () => {
    try {
      await f.safe();
      for (const row of f.api().filter(r => r.path.startsWith(root))) {
        assert.equal(row.method, "POST");
        assert.equal(row.headers.origin, f.origin);
        assert.equal(row.headers["x-cyanrex-platform-request"], "1");
        assert.ok(["audience", "preflight", "share", "invite"].some(name => row.url === root + name));
        assert.doesNotMatch(row.body, /Discussion|note|Ming|Yun|authority|workspace|owner|<script>/);
      }
    } finally { await f.close(); }
  });
  const p = f.page;
  await p.goto(f.origin + "/platform/");
  await f.session(); await f.ready();
  assert.equal(await p.locator("#review-center").isVisible(), options.collaboration !== false);
  await p.click("#load-tasks");
  await p.click(".task-entry");
  await f.state(options.empty ? "empty" : "opened"); await f.ready();
  assert.equal(f.api().length, 3);
  f.phase = phase => p.locator("#invite-state[data-state='" + phase + "']").waitFor({ state: "visible" });
  f.start = async () => {
    await p.click("#task-share");
    await f.phase("draft");
    assert.equal(await p.inputValue("#invite-recipient"), "");
    assert.equal(await p.inputValue("#invite-mode"), "share");
    assert.ok(await p.isDisabled("#invite-preview"));
    await p.selectOption("#invite-recipient", id(51));
  };
  f.preview = async (mode = "invite") => {
    await f.start(); await p.selectOption("#invite-mode", mode);
    await p.click("#invite-preview"); await f.phase("ready");
    assert.equal(await p.evaluate(() => document.activeElement.id), "invite-cancel");
  };
  return f;
}

test("the base workspace never exposes collaboration or loads its assets", async t => {
  const f = await fixture(t, { collaboration: false });
  assert.ok(!await f.page.isVisible("#task-share"));
  assert.ok(!f.records.some(r => /review|invitation/.test(r.path)));
});

for (const mode of ["share", "invite"]) test("explicit " + mode + " confirms the exact private version and all ordered pins once", async t => {
  const f = await fixture(t, { empty: mode === "share", viewport: { width: 360, height: 710 }, touch: true });
  const p = f.page;
  await f.preview(mode);
  assert.deepEqual(JSON.parse(f.api(root + "audience")[0].body), { schema_version: 1 });
  const payload = JSON.parse(f.api(root + "preflight")[0].body);
  assert.equal(f.api(path).length, 2);
  assert.equal(f.api(root + mode).length, 0);
  const { not_before, expires_at } = payload.validity;
  assert.equal(expires_at - not_before, 3600);
  const targets = mode === "share" ? [] : content().task.input_refs.map(({ workspace, ...pin }) => pin);
  assert.deepEqual(payload, { schema_version: 1, task_id: id(10), task_revision: 5, reviewer_id: id(51), policy,
    validity: { not_before, expires_at }, targets });
  const preview = await p.locator("#invite-summary").textContent();
  for (const value of ["Discussion 10", "5", owner.principal_id, id(2), "Yun", id(51), policy.name,
    ...targets.map(t => t.sha256)]) assert.ok(preview.includes(value));
  assert.equal(await p.locator("#invite-dialog").evaluate(e => e.scrollWidth <= e.clientWidth + 1), true);
  assert.equal(await p.locator("#invite-dialog test").count(), 0);
  await p.click("#invite-confirm");
  await f.phase("issued");
  assert.equal(f.api(root + mode).length, 1);
  const body = JSON.parse(f.api(root + mode)[0].body);
  assert.match(body.delegation_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(body, { ...payload, delegation_id: body.delegation_id });
  assert.ok((await p.textContent("#invite-receipt")).includes(body.delegation_id));
  await p.click("#invite-center");
  assert.equal(p.url(), f.origin + "/platform/reviews/receipt");
});

test("no saved-version shortcut while editing, no grant on cancel and no auto-replay on unknown", async t => {
  const f = await fixture(t, { issue: (send, ack) => send(201, { ...ack, delegation_id: id(84) }) });
  const p = f.page;
  await p.click("#edit-task");
  assert.ok(!await p.isVisible("#task-share"));
  await p.click("#discard-task-edit");
  await f.preview();
  await p.keyboard.press("Escape");
  await p.locator("#invite-dialog").waitFor({ state: "hidden" });
  assert.equal(f.api(root + "invite").length, 0);
  await f.preview();
  await p.click("#invite-confirm"); await f.phase("unknown");
  const grant = JSON.parse(f.api(root + "invite")[0].body).delegation_id;
  assert.ok((await p.textContent("#invite-receipt")).includes(grant));
  assert.ok(!await p.isVisible("#invite-confirm"));
  await p.click("#invite-cancel");
  assert.ok(!(await p.textContent("#invite-dialog")).includes(grant));
  await p.reload(); await f.session(); await f.ready();
  assert.equal(f.api(root + "invite").length, 1);
});

for (const [what, options] of [
  ["new revision", { reread: (send, s) => { s.task.revision++; send(200, s); } }],
  ["changed owner", { reread: (send, s) => { s.task.owner.principal_id = id(44); send(200, s); } }],
  ["changed payload", { reread: (send, s) => { s.contents[0].text += "drift"; send(200, s); } }],
  ["access withdrawn", { reread: send => send(404, failed) }],
  ["wrong preflight", { check: (send, dto) => send(200, { ...dto, task_revision: 6 }) }],
]) test("no grant for " + what, async t => {
  const f = await fixture(t, options);
  await f.start(); await f.page.click("#invite-preview"); await f.phase("error");
  assert.equal(f.api(root + "preflight").length, options.check ? 1 : 0);
  assert.ok(!await f.page.isVisible("#invite-confirm"));
});

for (const [what, bad] of [
  ["unrelated owner", { ...audience, owner_id: id(88) }],
  ["extra account field", { ...audience, account_id: id(77) }],
  ["empty list", { ...audience, reviewers: [] }],
  ["duplicate recipient", { ...audience, reviewers: [...reviewers, reviewers[0]] }],
  ["invalid policy", { ...audience, policy: { name: "bad", version: 1 } }],
]) test("cannot preflight with " + what, async t => {
  const f = await fixture(t, { list: send => send(200, bad) });
  await f.page.click("#task-share"); await f.phase("error");
  assert.ok(!await f.page.isVisible("#invite-confirm"));
  assert.equal(f.api(root + "preflight").length, 0);
});

for (const source of ["list", "check", "issue", "reread"]) test("session denial clears all private collaboration DOM during " + source, async t => {
  const f = await fixture(t, { [source]: send => send(401, invalid) });
  const p = f.page;
  if (source === "list") await p.click("#task-share");
  else {
    await f.start(); await p.click("#invite-preview");
    if (source === "issue") { await f.phase("ready"); await p.click("#invite-confirm"); }
  }
  await f.session("unknown"); await f.clear();
  assert.ok(!await p.isVisible("#review-center"));
  assert.ok(!await p.isVisible("#invite-dialog"));
  assert.doesNotMatch(await p.textContent("#invite-dialog"), /Discussion|Ming|Yun|minutes\.review/);
});

test("preflight for a saved in-review edition does not confer editing rights", async t => {
  const f = await fixture(t, { status: "in_review" });
  const p = f.page;
  assert.ok(await p.isDisabled("#edit-task"));
  await f.preview();
  await p.click("#invite-cancel");
  assert.equal(f.api(root + "preflight").length, 1);
  assert.equal(f.api(root + "invite").length, 0);
  assert.ok(await p.isDisabled("#edit-task"));
  assert.ok(!f.api().some(r => r.method === "PUT"));
});

test("the review center respects unsaved work and never auto-issues on navigation", async t => {
  const f = await fixture(t);
  const p = f.page;
  await p.click("#edit-task");
  await p.fill("#task-edit-title", "My unsaved title");
  await p.click("#review-center");
  await p.locator("#task-leave-dialog[open]").waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.id), "cancel-task-leave");
  await p.click("#cancel-task-leave");
  assert.equal(await p.inputValue("#task-edit-title"), "My unsaved title");
  assert.equal(p.url(), f.origin + "/platform/");
  await p.click("#review-center");
  await p.click("#confirm-task-leave");
  await p.waitForURL(f.origin + "/platform/reviews/receipt");
  assert.ok(!f.api().some(r => r.method !== "GET"));
});

test("narrow invitation fields pair each translated label with its own full-width control", async t => {
  const f = await fixture(t, { viewport: { width: 360, height: 720 }, touch: true });
  const p = f.page;
  for (const lang of ["zh-CN", "en", "es", "ja", "ko", "zh-Hant"]) {
    await p.selectOption("#locale", lang);
    await f.start();
    const layout = await p.evaluate(() => {
      const panel = document.getElementById("invite-fields");
      const rows = [...panel.querySelectorAll("label")];
      return rows.length === 3 && rows.every(label => {
        const name = label.getBoundingClientRect(), field = label.control.getBoundingClientRect();
        return name.bottom <= field.top && field.width >= panel.clientWidth * 0.94 && field.height >= 44;
      });
    });
    assert.ok(layout, lang);
    await p.click("#invite-cancel");
  }
  assert.equal(f.api(root + "invite").length + f.api(root + "share").length, 0);
});
