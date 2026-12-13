// Run against a local production build. Use fresh, routed contexts without an HTTP cache.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { baseUrl, setupTask, taskDraft, textItem } from "../tests/helpers/taskPayloadEditorBrowser.mjs";

const input = "abcdefghijklmnopqrstuvwx";
const idleDraft = () => Array.from({ length: 32 }, (_, i) => textItem("text_" + i, {
  filename: "text-" + i + ".txt", text: i ? "x".repeat(256 * 1024) : "",
}));
const ascii = ("a".repeat(75) + "\n").repeat(3280);
const longDocuments = { ascii, chinese: ("文".repeat(33) + "\n").repeat(2430), mixed: ascii + "测" };
const scriptMs = async cdp => (await cdp.send("Performance.getMetrics")).metrics
  .find(metric => metric.name === "ScriptDuration").value * 1000;

// ScriptDuration counts main-thread JavaScript through two animation frames. Wall time
// counts the keystroke burst itself, including browser automation but excluding those frames.
async function burst(page, cdp, key) {
  const frames = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await frames();
  const before = await scriptMs(cdp);
  const start = performance.now();
  await page.keyboard.type(input);
  const wall = performance.now() - start;
  await frames();
  return { [key + "WallMs"]: wall, [key + "ScriptMs"]: await scriptMs(cdp) - before };
}

async function editMiddle(f, cdp, key, text) {
  const offset = Math.floor(text.length / 2);
  await f.page.evaluate(position => {
    const editor = window.monaco.editor.getEditors()[0];
    editor.setPosition(editor.getModel().getPositionAt(position));
    editor.focus();
  }, offset);
  const timing = await burst(f.page, cdp, key);
  assert.equal(await f.source(), text.slice(0, offset) + input + text.slice(offset));
  return timing;
}

async function edits(f, cdp) {
  const { page } = f;
  const items = idleDraft();
  await f.import(taskDraft(items));
  await f.current(items[0]);
  await page.getByTestId("task-title").focus();
  const result = await burst(page, cdp, "title");
  await page.evaluate(() => window.monaco.editor.getEditors()[0].focus());
  Object.assign(result, await burst(page, cdp, "body"));
  const saved = await f.export();
  assert.equal(saved.title, input);
  assert.equal(saved.payload[0].text, input);
  assert.deepEqual(saved.payload.slice(1), items.slice(1));

  // Edit in the middle of a large active document, independently of the large idle payloads above.
  for (const [key, text] of Object.entries(longDocuments)) {
    const item = textItem(key, { text });
    await f.import(taskDraft([item]));
    await f.current(item);
    Object.assign(result, await editMiddle(f, cdp, key, text));
  }
  return result;
}

// Compare consecutive bursts on warm editors without an entire cold start between builds.
async function typing(browser, builds) {
  const pages = [], results = {};
  try {
    for (const [name, uiBaseUrl] of Object.entries(builds)) {
      const f = await setupTask(browser, { uiBaseUrl });
      const cdp = await f.page.context().newCDPSession(f.page);
      pages.push({ f, cdp, name });
      await cdp.send("Performance.enable");
      results[name] = { median: {}, runs: Array.from({ length: 19 }, () => ({})) };
    }
    for (const [key, text] of Object.entries({ body: "", ...longDocuments })) {
      const items = key === "body" ? idleDraft() : [textItem(key, { text })];
      for (const { f } of pages) {
        await f.page.bringToFront();
        await f.import(taskDraft(items));
        await f.current(items[0]);
      }
      for (let i = -1; i < 19; i++) {
        for (const { f, cdp, name } of i % 2 ? [...pages].reverse() : pages) {
          await f.page.bringToFront();
          if (i >= 0) await f.setSource(text);
          const row = await editMiddle(f, cdp, key, text);
          if (i >= 0) for (const [k, v] of Object.entries(row)) results[name].runs[i][k] = Number(v.toFixed(2));
        }
      }
      for (const { f } of pages) {
        await f.page.bringToFront();
        const saved = await f.export();
        assert.equal(saved.payload[0].text, await f.source());
        assert.deepEqual(saved.payload.slice(1), items.slice(1));
        await f.assertLocalOnly();
      }
    }
    for (const { runs, median } of Object.values(results)) {
      for (const key of Object.keys(runs[0])) median[key] = runs.map(row => row[key]).sort((a, b) => a - b)[9];
    }
    return results;
  } finally { await Promise.all(pages.map(({ f }) => f.close())); }
}

async function sample(browser, uiBaseUrl, hoverMs) {
  const f = await setupTask(browser, { uiBaseUrl });
  try {
    const { page } = f;
    await page.waitForFunction(() => document.documentElement.lang === "zh-CN");
    const add = page.getByTestId("task-payload-add");
    assert.equal(await page.evaluate(() => performance.getEntriesByType("resource")
      .some(e => e.name.includes("/monaco/"))), false);
    if (hoverMs) {
      await add.hover();
      await page.waitForTimeout(hoverMs);
    }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const before = await scriptMs(cdp);
    // A DOM click avoids Playwright's actionability waits and synthetic pointer entry.
    const result = await add.evaluate(button => new Promise((resolve, reject) => {
      const longTasks = [];
      const tasks = new PerformanceObserver(list => longTasks.push(...list.getEntries()));
      tasks.observe({ type: "longtask" });
      const timeout = setTimeout(() => {
        observer.disconnect(); tasks.disconnect(); reject(new Error("Editor timed out"));
      }, 10000);
      const observer = new MutationObserver(() => {
        if (!document.querySelector(".monaco-editor") ||
          !document.querySelector('[data-testid="editor-filename"]:enabled')) return;
        observer.disconnect();
        const readyMs = performance.now() - start;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          clearTimeout(timeout);
          const framesMs = performance.now() - start;
          longTasks.push(...tasks.takeRecords());
          tasks.disconnect();
          const longestTaskMs = Math.max(0, ...longTasks.map(task => task.duration));
          const assets = performance.getEntriesByType("resource").filter(e => e.name.includes("/monaco/"));
          const core = assets.filter(e => e.name.includes("/editor.api-cyanrex-"));
          const css = assets.filter(e => e.name.endsWith("/editor/editor.main.css"));
          if (core.length !== 1 || css.length !== 1) return reject(new Error("Missing or duplicate Monaco assets"));
          resolve({ readyMs, framesMs, longestTaskMs, coreStartMs: core[0].startTime - start, cssEndMs: css[0].responseEnd - start,
            requests: assets.length, encodedBytes: assets.reduce((sum, e) => sum + e.encodedBodySize, 0) });
        }));
      });
      observer.observe(document.body, { childList: true, attributes: true, subtree: true });
      const start = performance.now();
      button.click();
    }));
    result.startupScriptMs = await scriptMs(cdp) - before;
    assert.equal(await page.evaluate(() => window.monaco.editor.getModels().length), 1);
    if (!hoverMs) Object.assign(result, await edits(f, cdp));
    await cdp.detach();
    await f.assertLocalOnly();
    return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, Number(value.toFixed(2))]));
  } finally { await f.close(); }
}

const builds = { current: baseUrl };
if (process.env.CYANREX_UI_BASELINE_URL) builds.baseline = process.env.CYANREX_UI_BASELINE_URL;
for (const url of Object.values(builds)) {
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error("Use loopback URLs for both production builds");
  }
}
async function startup(browser) {
  const hoverMs = 600;
  const results = {};
  for (const [name, url] of Object.entries(builds)) {
    results[name] = { median: {}, runs: { cold: [], hover: [] } };
    await sample(browser, url, 0);
  }
  for (let i = 0; i < 9; i++) {
    const order = Object.entries(builds);
    if (i % 2) order.reverse();
    for (const [name, url] of order) {
      results[name].runs.cold.push(await sample(browser, url, 0));
      results[name].runs.hover.push(await sample(browser, url, hoverMs));
    }
  }
  for (const { median, runs } of Object.values(results)) {
    for (const [name, series] of Object.entries(runs)) {
      median[name] = Object.fromEntries(Object.keys(series[0]).map(key =>
        [key, series.map(row => row[key]).sort((a, b) => a - b)[4]]));
    }
  }
  return { hoverMs, results };
}

const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
try {
  const report = process.argv.includes("--typing") ? { typing: await typing(browser, builds) } : await startup(browser);
  console.log(JSON.stringify({ browser: browser.version(), ...report }, null, 2));
} finally { await browser.close(); }
