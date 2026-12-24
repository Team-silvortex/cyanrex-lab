import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";
import {
  taskDraft, textItem, confirmation, approve, duringInputRead, duringManifestHash,
} from "./helpers/taskPayloadEditorBrowser.mjs";
import { catalogWorkspace, original, privateValues } from "./helpers/taskPayloadCatalogBrowser.mjs";

let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

const read = path => readFile(new URL("../../" + path, import.meta.url));
const workspace = (t, touch) => catalogWorkspace(browser, t, touch);

test("touch catalog shows local formats and filters without opening a picker or replacing the draft", { timeout: 90000 }, async t => {
  const f = await workspace(t, true);
  const { page } = f;
  await page.setViewportSize({ width: 320, height: 800 });
  const toggle = page.getByTestId("task-payload-import-toggle");
  const search = page.getByTestId("task-payload-catalog-search");
  const minutes = page.getByTestId("task-payload-card-minutes");
  const report = page.getByTestId("task-payload-card-gewyvern");
  const empty = page.getByTestId("task-payload-catalog-empty");
  let pickers = 0;
  page.on("filechooser", () => { pickers++; });
  await toggle.tap();
  assert.equal(await search.getAttribute("type"), "search");
  for (const [card, id, labels] of [
    [minutes, "minutes", ["会议纪要", "待办", "cyanrex.meeting-minutes", "minutes.txt", "actions.txt", "可选"]],
    [report, "gewyvern", ["发布报告", "检查状态", "gewyvern.release-gate", "gewyvern-release-gate.txt"]],
  ]) {
    const text = (await card.innerText()).replace(/\s+/g, " ");
    for (const label of [...labels, "JSON", "v1", "256 KiB"]) assert.ok(text.includes(label), id + " shows " + label);
    const button = card.getByTestId("task-payload-import-" + id);
    await button.waitFor();
    assert.ok(await card.evaluate(node => node.scrollWidth <= node.clientWidth + 1
      && node.getBoundingClientRect().right <= innerWidth + 1), id + " fits the phone viewport");
  }
  for (const [term, match, other] of [
    ["会议纪要", minutes, report], ["检查状态", report, minutes],
    ["GEWYVERN.RELEASE", report, minutes], ["actions.tx", minutes, report],
    [" cyanrex.meeting-minutes v1 ", minutes, report],
  ]) {
    await search.fill(term);
    await other.waitFor({ state: "hidden" });
    await match.waitFor();
  }
  await search.fill("no-such-format");
  await empty.waitFor();
  assert.ok((await empty.innerText()).trim());
  assert.equal(await minutes.isVisible() || await report.isVisible(), false);
  await page.getByTestId("task-payload-catalog-clear").tap();
  assert.equal(await search.inputValue(), "");
  await minutes.waitFor();
  await report.waitFor();
  await empty.waitFor({ state: "hidden" });
  await search.fill("会议纪要");
  await report.waitFor({ state: "hidden" });
  await toggle.tap();
  await search.waitFor({ state: "hidden" });
  await toggle.tap();
  assert.equal(await search.inputValue(), "");
  await report.waitFor();
  assert.equal(pickers, 0);
  assert.equal(await confirmation(page).count(), 0);
  assert.deepEqual(await f.export(), original);
});

test("catalog filtering follows the current interface language and keeps both file actions reachable", { timeout: 90000 }, async t => {
  const f = await workspace(t, true);
  const { page } = f;
  await page.setViewportSize({ width: 320, height: 800 });
  await page.getByTestId("task-payload-import-toggle").tap();
  const menu = page.locator(".menu-toggle");
  const search = page.getByTestId("task-payload-catalog-search");
  const catalog = page.locator("#task-format-choices");
  for (const locale of interfaceLocales) {
    await menu.tap();
    await page.locator(".sidebar-footer select").selectOption(locale);
    await page.waitForFunction(value => document.documentElement.lang === value, locale);
    await menu.tap();
    assert.doesNotMatch(await catalog.innerText(), /taskDraft\./);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale);
    const names = new Set();
    for (const id of ["minutes", "gewyvern", "ebpf"]) {
      const card = page.getByTestId("task-payload-card-" + id);
      const title = await card.getByRole("heading").innerText();
      await search.fill(title);
      assert.equal(await catalog.getByRole("article").count(), 1);
      const button = card.getByRole("button").and(card.getByTestId("task-payload-import-" + id));
      assert.equal(await button.getAttribute("type"), "button");
      const name = await button.getAttribute("aria-label");
      assert.ok(name.includes(title));
      names.add(name);
      assert.ok((await button.boundingBox()).height >= 44, locale);
      if (id === "ebpf") {
        const sample = card.getByRole("button").and(card.getByTestId("task-payload-example-ebpf"));
        assert.ok((await sample.innerText()).trim());
        assert.ok((await sample.boundingBox()).height >= 44, locale);
      }
      await search.fill("");
    }
    assert.equal(names.size, 3);
  }
  assert.deepEqual(await f.export(), original);
});

test("minutes preview can be canceled and reselected, and only replacement retires the old grant", { timeout: 90000 }, async t => {
  const f = await workspace(t);
  const input = await read("engine/tests/fixtures/meeting-minutes.json");
  const expected = JSON.parse(await read("examples/meeting-minutes.json"));
  await f.current(original.payload[0]);
  await f.page.getByTestId("lese-toggle").click();
  await f.page.getByTestId("lese-grant").click();
  const status = f.page.getByTestId("lese-status");
  await f.page.locator('[data-testid="lese-status"][data-state="ready"]').waitFor();
  await f.review("minutes", input, expected);
  await confirmation(f.page).getByRole("button", { name: "取消", exact: true }).click();
  await confirmation(f.page).waitFor({ state: "detached" });
  assert.deepEqual(await f.export(), original);
  await f.current(original.payload[0]);
  assert.equal(await status.getAttribute("data-state"), "ready");
  await f.review("minutes", input, expected);
  await f.confirm();
  assert.equal(await status.getAttribute("data-state"), "locked");
  for (const item of expected.payload) {
    await f.item(item.id).click();
    await f.current(item);
  }
  await f.reopen(expected);
});

test("editing while the selected file is being read invalidates the pending conversion", { timeout: 90000 }, async t => {
  const f = await workspace(t);
  const input = await read("engine/tests/fixtures/meeting-minutes.json");
  await duringInputRead(f, "minutes", input, () => f.page.getByTestId("task-title").fill("A newer title"));
  await f.page.locator(".task-draft-notice[role=alert]").waitFor();
  assert.equal(await confirmation(f.page).count(), 0);
  assert.deepEqual(await f.export(), { ...original, title: "A newer title" });
});

test("the preview renders document markup as inert text and survives long unbroken lines", { timeout: 90000 }, async t => {
  const f = await workspace(t, true);
  const minutes = "<b>Agenda</b> " + "字".repeat(500);
  await f.choose("minutes", Buffer.from(JSON.stringify({ title: "Workshop", minutes })));
  const dialog = confirmation(f.page);
  await dialog.waitFor();
  const preview = dialog.locator("pre");
  assert.equal(await preview.textContent(), minutes);
  assert.equal(await preview.locator("*").count(), 0);
  assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await dialog.getByRole("button", { name: "取消", exact: true }).tap();
  assert.deepEqual(await f.export(), original);
});

test("touch import previews only the Gewyvern summary and reopens the exact portable draft", { timeout: 90000 }, async t => {
  const f = await workspace(t, true);
  const input = await read("engine/tests/fixtures/gewyvern/release-gate.json");
  const expected = JSON.parse(await read("examples/gewyvern-review.json"));
  await f.review("gewyvern", input, expected);
  await f.confirm();
  const body = f.page.getByTestId("editor-text");
  assert.equal(await body.inputValue(), expected.payload[0].text);
  assert.doesNotMatch(await f.page.locator(".task-draft-workspace").innerText(), privateValues);
  await f.reopen(expected);
  assert.equal(await body.inputValue(), expected.payload[0].text);
});

test("wrong format, invalid JSON and oversized input leave the original draft intact without a dialog", { timeout: 90000 }, async t => {
  const f = await workspace(t);
  const input = await read("engine/tests/fixtures/gewyvern/release-gate.json");
  const alert = f.page.locator(".task-draft-workspace .task-draft-notice[role=alert]");
  for (const [format, buffer] of [
    ["minutes", input],
    ["gewyvern", Buffer.from('{"private-follow-up":')],
    ["gewyvern", Buffer.concat([input, Buffer.alloc(256 * 1024 + 1 - input.length, 32)])],
  ]) {
    await f.choose(format, buffer);
    await alert.waitFor();
    const message = await alert.innerText();
    assert.ok(message.trim());
    if (buffer.length > 256 * 1024) assert.match(message, /256 KiB/);
    assert.doesNotMatch(message, privateValues);
    assert.equal(await confirmation(f.page).count(), 0);
    assert.deepEqual(await f.export(), original);
    await alert.waitFor({ state: "detached" });
    await f.current(original.payload[0]);
  }
});

async function worklog(t, touch = false) {
  const f = await workspace(t, touch);
  const { page, press } = f;
  const manifest = await read("examples/worklog-plugin.json");
  const input = await read("examples/worklog-input.json");
  const format = "external-example.worklog";
  const toggle = page.getByTestId("task-payload-import-toggle");
  const card = page.getByTestId("task-payload-card-" + format);
  const button = card.getByTestId("task-payload-import-" + format);
  const control = action => card.getByTestId("task-plugin-" + action);
  const dialog = page.getByRole("dialog");
  async function open() {
    if (!await page.getByTestId("task-plugin-add").isVisible()) await press(toggle);
    await page.getByTestId("task-plugin-add").waitFor();
  }
  async function add(permissions) {
    const bytes = permissions ? Buffer.from(JSON.stringify({ ...JSON.parse(manifest), permissions })) : manifest;
    await f.pick(page.getByTestId("task-plugin-add"), "worklog-plugin.json", bytes);
  }
  async function install(permissions) {
    await add(permissions);
    await f.confirm();
    await card.waitFor();
    assert.equal(await button.isDisabled(), true);
    assert.equal(await control("allow-replace").isVisible(), false);
  }
  async function grant(permission) {
    await press(control("allow-" + permission));
    await f.confirm();
    assert.equal(await button.isEnabled(), true);
  }
  async function cancel() {
    await press(dialog.getByRole("button", { name: "取消", exact: true }));
    await dialog.waitFor({ state: "detached" });
  }
  async function preview() {
    await f.choose(format, input);
    await dialog.waitFor();
    const body = await dialog.innerText();
    for (const text of Object.values(JSON.parse(input))) assert.ok(body.includes(text));
    assert.equal(await dialog.getByRole("button").count(), 1);
    assert.ok(await dialog.getByRole("button", { name: "关闭", exact: true }).isVisible());
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(await f.export(), original);
  }
  await open();
  const check = bytes => f.pick(control("check"), "candidate.json", bytes);
  return { ...f, format, manifest, input, dialog, card, control, button, toggle, open, add, install, grant, cancel, preview, check };
}


test("touch plugin setup requires separate consent, and revoke and remove preserve the draft", { timeout: 90000 }, async t => {
  const f = await worklog(t, true);
  await f.add();
  const details = await f.dialog.innerText();
  for (const label of ["来源未验证", "example.worklog", "申请的权限", "预览", "替换", "subject", "summary.txt", "next.txt"])
    assert.ok(details.includes(label), "manifest review shows " + label);
  await f.cancel();
  assert.equal(await f.card.count(), 0);
  await f.install();
  await f.control("allow-preview").tap();
  await f.cancel();
  assert.ok(await f.button.isDisabled());
  await f.grant("preview");
  await f.toggle.tap();
  await f.card.waitFor({ state: "hidden" });
  await f.open();
  assert.ok(await f.button.isEnabled());
  await f.control("allow-replace").tap();
  await f.cancel();
  await f.preview();
  await f.control("revoke").tap();
  assert.ok(await f.button.isDisabled());
  await f.control("remove").tap();
  await f.cancel();
  assert.ok(await f.button.isDisabled());
  await f.control("remove").tap();
  await f.confirm();
  await f.card.waitFor({ state: "detached" });
  assert.deepEqual(await f.export(), original);
});

test("unknown permissions and duplicate manifests are rejected; preview-only mappings cannot gain replacement", { timeout: 90000 }, async t => {
  const f = await worklog(t);
  const error = f.page.getByTestId("task-plugin-error");
  await f.add(["selected-json.preview", "workspace.read"]);
  await error.waitFor();
  assert.doesNotMatch(await error.innerText(), /workspace\.read/);
  assert.equal(await f.dialog.count(), 0);
  assert.equal(await f.card.count(), 0);
  await f.install(["selected-json.preview"]);
  await f.grant("preview");
  assert.equal(await f.control("allow-replace").isVisible(), false);
  // The same name and version with a broader declaration cannot inherit this grant.
  await f.add();
  await error.filter({ hasText: "已添加" }).waitFor();
  assert.equal(await f.dialog.count(), 0);
  assert.equal(await f.card.count(), 1);
  assert.equal(await f.control("allow-replace").isVisible(), false);
  await f.preview();
});

test("revoking a plugin while its selected file is being read discards the late result", { timeout: 90000 }, async t => {
  const f = await worklog(t);
  await f.install();
  await f.grant("preview");
  await f.grant("replace");
  await duringInputRead(f, f.format, f.input, async () => {
    const revoke = f.control("revoke");
    assert.ok(await revoke.isEnabled());
    await revoke.click();
  });
  assert.equal(await f.dialog.count(), 0);
  assert.ok(await f.button.isDisabled());
  assert.deepEqual(await f.export(), original);
  await f.current(original.payload[0]);
});

test("keeping preview only interrupts the selected read and re-enabling replacement still requires consent", { timeout: 90000 }, async t => {
  const f = await worklog(t, true);
  await f.install();
  await f.grant("preview");
  await f.grant("replace");
  await duringInputRead(f, f.format, f.input, () => f.control("restrict").tap());
  assert.equal(await f.dialog.count(), 0);
  assert.equal(await f.card.locator("[data-access]").getAttribute("data-access"), "preview");
  await f.preview();
  await f.press(f.control("allow-replace"));
  await f.cancel();
  await f.preview();
  await f.grant("replace");
  await f.choose(f.format, f.input);
  assert.ok(await approve(f.page).isEnabled());
  await f.cancel();
  assert.deepEqual(await f.export(), original);
});

test("each plugin replacement requires review and retires the old catalog and grants", { timeout: 90000 }, async t => {
  const f = await worklog(t);
  await f.install();
  await f.grant("preview");
  await f.grant("replace");
  assert.deepEqual(await f.export(), original);
  const input = JSON.parse(f.input);
  const expected = taskDraft([
    textItem("summary", { filename: "summary.txt", text: input.summary }),
    textItem("next", { filename: "next.txt", text: input.next }),
  ], input.subject);
  await f.review(f.format, f.input, expected);
  await f.cancel();
  assert.deepEqual(await f.export(), original);
  await f.review(f.format, f.input, expected);
  await f.confirm();
  assert.deepEqual(await f.ids(), ["summary", "next"]);
  assert.deepEqual(await f.export(), expected);
  await f.open();
  assert.equal(await f.card.count(), 0);
  await f.install();
  assert.deepEqual(await f.export(), expected);
});

test("page exit retires an outstanding plugin confirmation before a history restore", { timeout: 90000 }, async t => {
  const f = await worklog(t);
  const exitAndReturn = async () => {
    await f.page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await f.dialog.waitFor({ state: "detached" });
    await f.open();
    assert.equal(await f.card.count(), 0);
    assert.deepEqual(await f.export(), original);
  };
  await f.add();
  await f.dialog.waitFor();
  await exitAndReturn();
  await f.install();
  await f.check(await read("examples/worklog-plugin-v2.json"));
  await f.dialog.waitFor();
  await exitAndReturn();
  await f.install();
  await f.grant("preview");
  await f.grant("replace");
  await f.choose(f.format, f.input);
  await f.dialog.waitFor();
  await exitAndReturn();
});

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const candidate = (f, overrides) => Buffer.from(JSON.stringify({ ...JSON.parse(f.manifest), ...overrides }));

test("a fingerprint kept by the user works after reload, but a matching file never recovers permissions", { timeout: 90000 }, async t => {
  const f = await worklog(t);
  await f.install();
  await f.grant("preview");
  await f.grant("replace");
  const remembered = await f.card.locator(".task-plugin-hash code").textContent();
  f.page.once("dialog", dialog => dialog.accept());
  await f.page.reload();
  await f.page.getByTestId("task-title").waitFor();
  await f.open();
  assert.equal(await f.card.count(), 0);
  const compare = async bytes => {
    await f.pick(f.page.getByTestId("task-plugin-add"), "worklog.json", bytes);
    await f.dialog.getByTestId("safety-check-sha256").click();
    await f.dialog.getByTestId("safety-expected-sha256").fill(remembered);
  };
  await compare(Buffer.concat([f.manifest, Buffer.from("\n")]));
  assert.ok(await approve(f.page).isDisabled());
  await f.cancel();
  await compare(f.manifest);
  await f.confirm();
  assert.equal(await f.card.locator("[data-access]").getAttribute("data-access"), "blocked");
  assert.ok(await f.button.isDisabled());
});

test("a trusted file checksum can be required on touch without implying publisher trust or granting access", { timeout: 90000 }, async t => {
  const f = await worklog(t, true);
  await f.page.setViewportSize({ width: 320, height: 800 });
  const value = sha256(f.manifest);
  await f.add();
  await f.dialog.waitFor();
  assert.ok((await f.dialog.innerText()).includes(value));
  await f.dialog.getByTestId("safety-check-sha256").tap();
  const input = f.dialog.getByTestId("safety-expected-sha256");
  for (const text of ["", value.slice(1), value + "0", "0".repeat(64), " " + value + " !"]) {
    await input.fill(text);
    assert.ok(await approve(f.page).isDisabled());
  }
  await input.fill(" " + value.toUpperCase() + " ");
  assert.match(await f.dialog.innerText(), /指纹一致.*无法验证发布者/);
  assert.ok(await approve(f.page).isEnabled());
  await input.fill("");
  assert.ok(await approve(f.page).isDisabled());
  await input.fill(value);
  assert.ok(await f.dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await f.confirm();
  assert.ok(await f.button.isDisabled());
  assert.ok((await f.card.innerText()).includes(value));
  assert.match(await f.card.innerText(), /来源未验证/);
  assert.ok(await f.card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(await f.export(), original);
});

test("file identity, same-version conflict, older version and wrong plugin cannot replace a live mapping", { timeout: 90000 }, async t => {
  const f = await worklog(t);
  await f.install();
  await f.grant("preview");
  const error = f.page.getByTestId("task-plugin-error");
  for (const [file, reason] of [[f.manifest, /清单文件一致/],
    [Buffer.concat([f.manifest, Buffer.from("\n")]), /版本号相同.*文件不同/],
    [candidate(f, { permissions: ["selected-json.preview"] }), /版本号相同.*文件不同/]]) {
    await f.check(file);
    await f.dialog.waitFor();
    const text = await f.dialog.innerText();
    assert.match(text, reason);
    assert.ok(text.includes(sha256(f.manifest)) && text.includes(sha256(file)));
    assert.equal(await f.dialog.getByRole("button").count(), 1);
    await f.page.keyboard.press("Escape");
    await f.dialog.waitFor({ state: "detached" });
    assert.ok(await f.button.isEnabled());
  }
  await f.check(candidate(f, { name: "example.wrong", pluginVersion: 3 }));
  await error.filter({ hasText: "标识不符" }).waitFor();
  assert.equal(await f.card.getByRole("alert").count(), 1, "the error belongs to the card that requested the comparison");
  await f.check(candidate(f, { pluginVersion: 3, permissions: ["selected-json.preview", "private"] }));
  await error.filter({ hasText: "清单无效" }).waitFor();
  assert.doesNotMatch(await error.innerText(), /private/);
  assert.equal(await f.dialog.count(), 0);
  await f.preview();
  await f.check(await read("examples/worklog-plugin-v2.json"));
  await f.confirm();
  await f.check(f.manifest);
  assert.match(await f.dialog.innerText(), /版本较旧/);
  assert.equal(await f.dialog.getByRole("button").count(), 1);
  await f.page.keyboard.press("Escape");
  assert.match(await f.card.innerText(), /v2/);
  assert.ok(await f.button.isDisabled());
});

test("reviewing an upgrade on a phone shows the permission and field changes, cancel preserves grants and confirm resets them", { timeout: 90000 }, async t => {
  const f = await worklog(t, true);
  await f.install();
  await f.grant("preview");
  await f.grant("replace");
  const next = await read("examples/worklog-plugin-v2.json");
  await f.check(next);
  const details = await f.dialog.innerText();
  for (const label of ["v1", "v2", "− draft.replace", "− next → next.txt", "+ next → follow-up.txt", "未授权",
    sha256(f.manifest), sha256(next)]) assert.ok(details.includes(label), label);
  await f.dialog.getByTestId("safety-check-sha256").tap();
  await f.dialog.getByTestId("safety-expected-sha256").fill(sha256(f.manifest));
  assert.ok(await approve(f.page).isDisabled());
  assert.ok(await f.dialog.evaluate(node => {
    const result = node.querySelector("#safety-sha256-result").getBoundingClientRect();
    const input = node.querySelector("#safety-expected-sha256").getBoundingClientRect();
    const actions = node.querySelector(".safety-actions").getBoundingClientRect();
    return input.top >= node.getBoundingClientRect().top && result.bottom <= actions.top
      && actions.bottom <= innerHeight && node.scrollWidth <= node.clientWidth + 1;
  }), "the checksum field and mismatch warning stay above the action buttons");
  await f.cancel();
  assert.equal(await f.card.locator("[data-access]").getAttribute("data-access"), "replace");
  await f.check(next);
  await f.dialog.getByTestId("safety-check-sha256").tap();
  await f.dialog.getByTestId("safety-expected-sha256").fill(sha256(next));
  await f.confirm();
  assert.equal(await f.card.locator("[data-access]").getAttribute("data-access"), "blocked");
  assert.ok(await f.button.isDisabled());
  assert.deepEqual(await f.export(), original);
  await f.grant("preview");
  assert.equal(await f.control("allow-replace").count(), 0);
  await f.choose(f.format, f.input);
  assert.match(await f.dialog.innerText(), /follow-up\.txt/);
  assert.equal(await f.dialog.getByRole("button").count(), 1);
  await f.page.keyboard.press("Escape");
  await f.check(candidate(f, { pluginVersion: 3 }));
  assert.match(await f.dialog.innerText(), /\+ draft\.replace/);
  await f.confirm();
  assert.ok(await f.button.isDisabled());
  assert.equal(await f.control("allow-replace").count(), 0);
  await f.grant("preview");
  await f.preview();
  assert.ok(await f.control("allow-replace").isVisible());
});

test("revocation dismisses a pending version check even when hashing finishes after a new grant", { timeout: 90000 }, async t => {
  const f = await worklog(t);
  await f.install();
  await f.grant("preview");
  await duringManifestHash(f, await read("examples/worklog-plugin-v2.json"), async () => {
    await f.control("revoke").click();
    await f.grant("preview");
  });
  assert.equal(await f.dialog.count(), 0);
  assert.equal(await f.page.getByTestId("task-plugin-error").count(), 0);
  assert.match(await f.card.innerText(), /v1/);
  await f.preview();
});

test("without Web Crypto a mapping stays unverified and matching names or versions cannot establish file equality", { timeout: 90000 }, async t => {
  const f = await worklog(t);
  await f.page.evaluate(() => Object.defineProperty(crypto, "subtle", { value: undefined, configurable: true }));
  await f.add();
  assert.match(await f.dialog.innerText(), /无法获取指纹/);
  assert.equal(await f.dialog.getByTestId("safety-check-sha256").count(), 0);
  await f.confirm();
  assert.ok(await f.button.isDisabled());
  await f.check(f.manifest);
  assert.match(await f.dialog.innerText(), /无法核对文件是否一致/);
  assert.equal(await f.dialog.getByRole("button").count(), 1);
  await f.page.keyboard.press("Escape");
  assert.deepEqual(await f.export(), original);
});
