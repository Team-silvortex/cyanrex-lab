import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { baseUrl, setupTask, taskDraft, textItem } from "./helpers/taskPayloadEditorBrowser.mjs";

let browser;
before(async () => {
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

async function fixture(t, options) {
  const f = await setupTask(browser, options);
  t.after(async () => {
    try { await f.assertLocalOnly(); } finally { await f.close(); }
  });
  return f;
}

test("繁體中文 persists from login and shows the actual language of each course source", { timeout: 60000 }, async t => {
  const { page } = await fixture(t, { initialLocale: null, viewport: { width: 390, height: 900 } });
  await page.goto(baseUrl + "/login");
  const selector = page.locator("select");
  assert.equal(await selector.inputValue(), "en");
  await selector.selectOption({ label: "繁體中文" });
  await page.getByRole("heading", { name: "登入工作區", exact: true }).waitFor();
  await page.getByRole("button", { name: "登入", exact: true }).waitFor();
  await page.reload();
  await page.waitForFunction(() => document.documentElement.lang === "zh-Hant");
  assert.equal(await selector.inputValue(), "zh-Hant");
  assert.equal(await page.evaluate(() => localStorage.getItem("cyanrex_locale")), "zh-Hant");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.CYANREX_UI_SCREENSHOTS) await page.screenshot({
    path: process.env.CYANREX_UI_SCREENSHOTS + "/traditional-chinese-login.png", fullPage: true,
  });

  const article = page.locator(".markdown-document"), requests = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/course/")) requests.push(path);
  });
  const missing = route => route.fulfill({ status: 404, body: "" });
  await page.route("**/course/zh-Hant/editor.md", missing);
  await page.goto(baseUrl + "/learn/editor");
  await page.getByText("這份教材暫無繁體中文版，目前顯示簡體中文版。", { exact: true }).waitFor();
  await article.getByRole("heading", { name: "任务 payload 编辑", exact: true }).waitFor();
  assert.equal(await article.getAttribute("lang"), "zh-CN");
  const start = requests.indexOf("/course/zh-Hant/editor.md");
  assert.ok(start >= 0 && requests[start + 1] === "/course/zh-CN/editor.md");

  await page.route("**/course/zh-CN/editor.md", missing);
  await page.reload();
  await page.getByText("這份教材暫無繁體中文版，目前顯示英文版。", { exact: true }).waitFor();
  await article.getByRole("heading", { name: "Task payload editing", exact: true }).waitFor();
  assert.equal(await article.getAttribute("lang"), "en");
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-Hant");

  await page.route("**/course/zh-Hant/editor.md", route => route.fulfill({
    contentType: "text/markdown; charset=utf-8", body: "# 繁體教材範例",
  }));
  await page.reload();
  await article.getByRole("heading", { name: "繁體教材範例", exact: true }).waitFor();
  assert.equal(await article.getAttribute("lang"), "zh-Hant");
  assert.equal(await page.getByText(/這份教材暫無繁體中文版/).count(), 0);
});

test("switching scripts and cancelling removal preserve mixed-script task contents and model", { timeout: 60000 }, async t => {
  const f = await fixture(t), { page } = f;
  const item = { filename: "说明.txt", language: "plaintext", text: "简体原文 / 繁體原文 / 😀" };
  await f.import(taskDraft([textItem("hant_item", item)], "试阅內容"));
  await f.current(item);
  const draft = await f.export(), model = await page.evaluateHandle(() => window.monaco.editor.getModels()[0]);
  try {
    await page.locator(".sidebar-footer select").selectOption("zh-Hant");
    await page.waitForFunction(() => document.documentElement.lang === "zh-Hant");
    assert.equal(await page.getByTestId("language-select").locator('option[value="plaintext"]').textContent(), "純文字");
    assert.equal(await page.locator('.monaco-editor [role="textbox"]').getAttribute("aria-label"), "程式碼編輯器");
    assert.deepEqual(await f.export(), draft);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.getByTestId("task-payload-remove").click();
    const dialog = page.getByRole("dialog", { name: "確認操作", exact: true });
    await dialog.getByText(item.filename, { exact: true }).waitFor();
    await dialog.getByText(/確定要從本機草稿移除.*無法復原/).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(await f.export(), draft);
    assert.equal(await model.evaluate(m => !m.isDisposed() && m === window.monaco.editor.getModels()[0]), true);
  } finally { await model.dispose(); }
});
