import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { confirmation } from "./helpers/taskPayloadEditorBrowser.mjs";
import { catalogWorkspace, original } from "./helpers/taskPayloadCatalogBrowser.mjs";

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => { await browser?.close(); });

const read = path => readFile(new URL("../../" + path, import.meta.url));

test("the store stays usable on every client while restricted mappings gate individual actions", { timeout: 90000 }, async t => {
  const f = await catalogWorkspace(browser, t, true);
  const { page } = f;
  await page.setViewportSize({ width: 320, height: 800 });
  await page.getByTestId("task-payload-import-toggle").tap();
  const choice = page.getByTestId("task-plugin-add");
  const card = page.getByTestId("task-payload-card-external-example.desktop-worklog");
  const use = card.getByTestId("task-payload-import-external-example.desktop-worklog");
  const grant = card.getByTestId("task-plugin-allow-preview");
  const portable = page.getByTestId("task-payload-card-ebpf");
  const search = page.getByTestId("task-payload-catalog-search");
  const manifest = await read("examples/restricted-worklog-plugin.json");
  for (const [platform, legacy, ua, touch, name, status] of [
    ["Android", "Linux armv8l", "(Linux; Android 15)", 5, "Android", "blocked"],
    ["", "MacIntel", "Mozilla/5.0 (Macintosh)", 5, "iOS / iPadOS", "blocked"],
    ["Chrome OS", "Linux x86_64", "(CrOS x86_64)", 0, "ChromeOS", "unsupported"],
    ["", "", "", 0, "无法确认系统", "unknown"],
    ["Windows", "Win32", "(Windows NT 10.0)", 0, "Windows", "available"],
    ["macOS", "MacIntel", "(Macintosh)", 0, "macOS", "available"],
    ["Linux", "Linux x86_64", "(X11; Linux x86_64)", 0, "Linux", "available"],
  ]) {
    // Exercise the production catalog with synthetic browser hints. No native host or API is involved.
    await page.evaluate(([platform, legacy, ua, touch]) => {
      for (const [key, value] of Object.entries({ userAgentData: { platform }, platform: legacy,
        userAgent: ua, maxTouchPoints: touch })) Object.defineProperty(navigator, key, { value, configurable: true });
    }, [platform, legacy, ua, touch]);
    await f.pick(choice, "restricted.json", manifest);
    await confirmation(page).waitFor();
    const review = await confirmation(page).innerText();
    assert.ok(review.includes(name), name);
    assert.match(review, /策略禁用/);
    await f.confirm();
    await card.waitFor();
    const description = card.locator("[data-platform]");
    assert.equal(await description.getAttribute("data-platform"), status, name);
    assert.ok((await description.locator("span").first().innerText()).includes(name));
    assert.deepEqual((await description.locator("span").allTextContents()).slice(1),
      ["可用系统 · Linux, macOS, Windows", "策略禁用 · Android, iOS / iPadOS"]);
    assert.equal(await use.getAttribute("aria-describedby"), await description.getAttribute("id"));
    assert.ok(await description.getAttribute("id"));
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
    assert.equal(await portable.locator("[data-platform]").getAttribute("data-platform"), "portable");
    assert.ok(await portable.getByTestId("task-payload-import-ebpf").isEnabled());
    assert.ok(await use.isDisabled());
    assert.equal(await grant.count(), status === "available" ? 1 : 0);
    if (status === "available") {
      await grant.tap();
      await f.confirm();
      assert.ok(await use.isEnabled());
      await card.getByTestId("task-plugin-revoke").tap();
      assert.ok(await use.isDisabled());
    } else {
      assert.ok(await card.locator("input[type=file]").first().isDisabled());
      await search.fill(name);
      await portable.waitFor({ state: "hidden" });
      await card.waitFor();
      await search.fill("");
    }
    assert.ok(await card.getByTestId("task-plugin-check").isEnabled());
    await card.getByTestId("task-plugin-remove").tap();
    await f.confirm();
    await card.waitFor({ state: "detached" });
  }
  assert.deepEqual(await f.export(), original);
});

test("a change of platform cannot reuse an open grant or replacement review", { timeout: 60000 }, async t => {
  const f = await catalogWorkspace(browser, t);
  const { page } = f;
  const hint = os => page.evaluate(os => {
    Object.defineProperties(navigator, {
      userAgentData: { value: { platform: os }, configurable: true },
      platform: { value: "Linux x86_64", configurable: true },
      userAgent: { value: "", configurable: true },
    });
  }, os);
  const reject = async () => {
    await page.getByRole("dialog").getByRole("button", { name: /^确认/ }).click();
    await page.getByRole("dialog").getByRole("alert").waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "关闭", exact: true }).click();
  };
  const id = "external-example.desktop-worklog";
  const card = page.getByTestId("task-payload-card-" + id);
  const grant = card.getByTestId("task-plugin-allow-preview");
  const use = card.getByTestId("task-payload-import-" + id);
  await hint("Linux");
  await page.getByTestId("task-payload-import-toggle").click();
  await f.pick(page.getByTestId("task-plugin-add"), "restricted.json", await read("examples/restricted-worklog-plugin.json"));
  await f.confirm();
  await grant.click();
  await hint("Android");
  await reject();
  assert.equal(await card.locator("[data-platform]").getAttribute("data-platform"), "blocked");
  assert.ok(await use.isDisabled());
  await hint("Linux");
  await page.getByTestId("task-payload-import-toggle").click();
  await page.getByTestId("task-payload-import-toggle").click();
  await grant.click();
  await f.confirm();
  await card.getByTestId("task-plugin-allow-replace").click();
  await f.confirm();
  await f.choose(id, await read("examples/worklog-input.json"));
  await confirmation(page).waitFor();
  await hint("Android");
  await reject();
  assert.ok(await use.isDisabled());
  await card.getByTestId("task-plugin-revoke").click();
  assert.equal(await card.locator("[data-access]").getAttribute("data-access"), "blocked");
  assert.deepEqual(await f.export(), original);
});
