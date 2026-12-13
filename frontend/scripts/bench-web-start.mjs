// Measure an existing local production build. Browser runs use only the task fixture's mock reads.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";
import { baseUrl, setupTask, taskDraft, textItem } from "../tests/helpers/taskPayloadEditorBrowser.mjs";

const root = new URL("../.next/", import.meta.url);
const { pages } = JSON.parse(await readFile(new URL("build-manifest.json", root), "utf8"));
const sizes = {};
for (const route of ["/_app", "/login", "/tasks/new"]) {
  const files = new Set([...pages["/_app"], ...pages[route]]);
  let raw = 0, gzip = 0;
  for (const file of files) {
    if (!file.endsWith(".js")) continue;
    const content = await readFile(new URL(file, root));
    raw += content.byteLength;
    gzip += gzipSync(content).byteLength;
  }
  sizes[route] = { raw, gzip };
}

// Wall time for a burst of actual keystrokes including browser automation, excluding import/export.
async function typing(f) {
  const input = "abcdefghijklmnopqrstuvwx";
  const items = Array.from({ length: 32 }, (_, i) => textItem("text_" + i, {
    filename: "text-" + i + ".txt", text: i ? "x".repeat(256 * 1024) : "",
  }));
  await f.import(taskDraft(items));
  await f.current(items[0]);
  await f.page.getByTestId("task-title").focus();
  const start = performance.now();
  await f.page.keyboard.type(input);
  const title24Ms = performance.now() - start;
  await f.page.evaluate(() => window.monaco.editor.getEditors()[0].focus());
  const editorStart = performance.now();
  await f.page.keyboard.type(input);
  const text24Ms = performance.now() - editorStart;
  const saved = await f.export();
  assert.equal(saved.title, input);
  assert.equal(saved.payload[0].text, input);
  assert.deepEqual(saved.payload.slice(1), items.slice(1));
  return { title24Ms, text24Ms };
}

async function sample(browser) {
  const f = await setupTask(browser);
  try {
    const { page } = f;
    await page.waitForFunction(() => document.documentElement.lang === "zh-CN");
    const taskMs = await page.evaluate(() => performance.now());
    const editorStart = await page.evaluate(() => performance.now());
    await f.add();
    const editorMs = await page.evaluate(() => performance.now()) - editorStart;
    const switchMs = await page.evaluate(async () => {
      const select = document.querySelector(".sidebar-footer select");
      const start = performance.now();
      for (const locale of ["zh-Hant", "ko", "es", "ja", "en", "zh-CN"]) {
        select.value = locale;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        while (document.documentElement.lang !== locale) {
          if (performance.now() - start > 10000) throw new Error("Locale switch timed out");
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
      }
      return performance.now() - start;
    });
    const edits = await typing(f);
    await f.assertLocalOnly();
    return { taskMs, editorMs, switchMs, ...edits };
  } finally { await f.close(); }
}

const result = { initialScriptBytes: sizes };
if (process.argv.includes("--browser")) {
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseUrl).hostname)) {
    throw new Error("Use a loopback CYANREX_UI_BASE_URL");
  }
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  const browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
  try {
    result.browser = browser.version();
    await sample(browser);
    const runs = [];
    for (let i = 0; i < 9; i++) runs.push(await sample(browser));
    result.median = Object.fromEntries(Object.keys(runs[0]).map(key =>
      [key, Number(runs.map(run => run[key]).sort((a, b) => a - b)[4].toFixed(2))]));
    result.runs = runs;
  } finally { await browser.close(); }
}
console.log(JSON.stringify(result, null, 2));
