import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { launchClientBrowser } from "./helpers/clientBrowser.mjs";
import { buildFixture } from "./helpers/compilerDiagnosticsBrowser.mjs";

// Mount the reader with synthetic notes. Only Next navigation is stubbed, no server or worker.
let browser, bundle;
before(async () => {
  bundle = await buildFixture(new URL("./fixtures/markdownDocument.mjs", import.meta.url), {
    "next/link$": fileURLToPath(new URL("./fixtures/eventPageStubs.mjs", import.meta.url)),
  });
  browser = await launchClientBrowser();
});
after(async () => { await browser?.close(); });

async function read(t, markdown, { language = "en", width = 1280 } = {}) {
  const page = await browser.newPage({ offline: true, viewport: { width, height: 720 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => errors.push(request.url()));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(3000);
  await page.setContent('<!doctype html><main class="content"><section id="root" class="panel"></section></main>');
  for (const file of ["globals", "reader", "workspace"]) {
    await page.addStyleTag({ path: fileURLToPath(new URL(`../styles/${file}.css`, import.meta.url)) });
  }
  await page.addScriptTag({ content: bundle });
  await page.evaluate(props => window.renderDocument(props), { markdown, language });
  return page;
}

test("both local and external links stand out in prose before hover and have a keyboard focus ring", async t => {
  const page = await read(t, "See the [minutes](minutes.md) and [calendar](https://example.invalid/).");
  const links = page.getByRole("link");
  assert.equal(await links.count(), 2);
  for (const link of await links.all()) {
    assert.equal(await link.evaluate(a => getComputedStyle(a).textDecorationLine), "underline");
    assert.ok(await link.evaluate(a => getComputedStyle(a).color !== getComputedStyle(a.parentElement).color));
    await page.keyboard.press("Tab");
    assert.ok(await link.evaluate(a => a.matches(":focus-visible") && parseFloat(getComputedStyle(a).outlineWidth) >= 2));
  }
});

test("long prose uses a bounded reading column on wide screens", async t => {
  const page = await read(t, "美術館の読書会で次回の候補を話し合いました。".repeat(20), { language: "ja" });
  const measure = await page.locator("article p").evaluate(p => p.clientWidth / parseFloat(getComputedStyle(p).fontSize));
  assert.ok(measure >= 32 && measure <= 42, `paragraph spans ${measure} em`);
});

test("wrapped instructions belong to each numbered step and a later list can resume at four", async t => {
  const page = await read(t, [
    "1. Choose a book.", "   Open the [catalog](shelf.md) for ideas.",
    "2. Write a summary.", "   Keep it under **two** pages.", "3. Bring a copy.",
    "", "## At the meeting", "", "4. Read aloud.", "5. Share notes.",
    "", "- Saturday", "  Meet at the library.", "- Sunday", "  Meet at the park.", "", "Thank you.",
  ].join("\n"));
  const steps = page.locator("article ol");
  assert.equal(await steps.count(), 2);
  assert.deepEqual(await steps.evaluateAll(lists => lists.map(list => list.start)), [1, 4]);
  assert.deepEqual(await steps.first().getByRole("listitem").allTextContents(), [
    "Choose a book. Open the catalog for ideas.", "Write a summary. Keep it under two pages.", "Bring a copy.",
  ]);
  assert.equal(await steps.first().getByRole("link", { name: "catalog" }).count(), 1);
  assert.equal(await steps.first().locator("strong").textContent(), "two");
  assert.deepEqual(await page.locator("article ul li").allTextContents(), [
    "Saturday Meet at the library.", "Sunday Meet at the park.",
  ]);
  assert.deepEqual(await page.locator("article p").allTextContents(), ["Thank you."]);
});

test("headings keep their hierarchy and sit closer to the following text than the previous section", async t => {
  const page = await read(t, "# Club notes\n\nWelcome\n\n## May\n\nNotes\n\n### Books\n\nTitles\n\n#### Fiction\n\nSelection");
  const headings = await page.getByRole("heading").evaluateAll(items => items.map(h => ({
    size: parseFloat(getComputedStyle(h).fontSize),
    above: h.getBoundingClientRect().top - (h.previousElementSibling?.getBoundingClientRect().bottom ?? h.parentElement.getBoundingClientRect().top),
    below: h.nextElementSibling.getBoundingClientRect().top - h.getBoundingClientRect().bottom,
  })));
  assert.equal(headings.length, 4);
  assert.equal(headings[0].above, 0);
  assert.ok(await page.locator("article h1").evaluate(h => parseFloat(getComputedStyle(h).marginTop) === 0));
  for (const [i, heading] of headings.entries()) {
    assert.ok(heading.below > 0 && heading.below < heading.size, JSON.stringify(heading));
    if (i) assert.ok(heading.size < headings[i - 1].size && heading.above > heading.below);
  }
});

test("long words, inline code, links and lists wrap at 320px with enlarged text", async t => {
  const word = "EncuentroDeLectura".repeat(10);
  const page = await read(t, `# ${word}\n\n${word}\n\n- \`${word}\`\n- [${word}](calendar.md)`, { width: 320, language: "es" });
  for (const percent of [100, 200]) {
    await page.evaluate(value => { document.documentElement.style.fontSize = value + "%"; }, percent);
    assert.equal(await page.locator("article").getAttribute("lang"), "es");
    const size = await page.locator("article").evaluate(a => ({
      total: document.documentElement.scrollWidth, viewport: innerWidth, font: parseFloat(getComputedStyle(a).fontSize),
    }));
    assert.equal(size.font, 16 * percent / 100);
    assert.equal(size.total, size.viewport, `${percent}% text`);
  }
});

test("a short Chinese title does not strand the last character at 200% text", async t => {
  const page = await read(t, "# 读书会纪要", { language: "zh-CN", width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const lines = await page.getByRole("heading").evaluate(heading => {
    const title = heading.firstChild;
    const range = document.createRange();
    range.setStart(title, title.length - 2);
    range.setEnd(title, title.length);
    return range.getClientRects().length;
  });
  assert.equal(lines, 1, "the last two characters should stay together");
});

test("a short Chinese link can move intact to the next line; a longer one still wraps", async t => {
  // A fallback font can fit twenty Chinese characters on a 320px screen.
  const title = "本月读书分享会和下月读书分享会的资料汇总、推荐书单、作者介绍以及会后讨论记录";
  const page = await read(t, [
    "请在下一次见面之前阅读我们的[共读书单](books.md)。",
    "本期推荐 [共读书单](books.md)",
    `[${title}](notes.md)`,
  ].join("\n\n"), { language: "zh-CN", width: 320 });
  const links = page.getByRole("link");
  assert.equal(await links.first().evaluate(a => a.getClientRects().length), 1);
  assert.ok(await links.last().evaluate(a => a.getClientRects().length > 1));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  // Firefox and WebKit can wrap the preceding 的 together with the first link.
  // Measure a separate line with a space so the break before the label is unambiguous.
  assert.ok(await links.nth(1).evaluate(a => {
    const paragraph = a.closest("p"), prefix = document.createRange();
    prefix.selectNodeContents(paragraph);
    prefix.setEndBefore(a);
    const lead = prefix.getBoundingClientRect(), label = a.getBoundingClientRect();
    if (label.top >= lead.bottom || a.getClientRects().length !== 1) return false;
    const halfRoom = lead.width + label.width / 2;
    paragraph.style.maxInlineSize = `${halfRoom}px`;
    return Math.abs(paragraph.getBoundingClientRect().width - halfRoom) < 1 &&
      prefix.getClientRects().length === 1 && a.getClientRects().length === 1 &&
      a.getBoundingClientRect().top > prefix.getBoundingClientRect().bottom;
  }), "a short label starts on the next line without splitting");
});

test("a wide table is named and keyboard-scrollable even with a link, and stops taking focus once it fits", async t => {
  const page = await read(t, [
    "[上期](previous.md)", "", "| 书名 | 作者 | 译者 | 主持 | 日期 |", "| --- | --- | --- | --- | --- |",
    "| [春](spring.md) | Anderson | Nguyễn | Nakamura | September |", "", "[下期](next.md)",
  ].join("\n"), { language: "zh-CN", width: 320 });
  const table = page.getByRole("table");
  const wrapper = table.locator("..");
  assert.equal(await table.getByRole("columnheader").count(), 5);
  assert.ok(await wrapper.evaluate(el => el.scrollWidth > el.clientWidth));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await page.getByRole("group", { name: /书名/ }).waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.ok(await wrapper.evaluate(el => el.matches(":focus-visible") && parseFloat(getComputedStyle(el).outlineWidth) >= 2));
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector("table").parentElement.scrollLeft > 0);
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").textContent(), "春");
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").textContent(), "下期");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForFunction(() => {
    const box = document.querySelector("table").parentElement;
    return box.scrollWidth <= box.clientWidth && box.tabIndex < 0;
  });
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await page.locator(":focus").textContent(), "上期");
});

test("text zoom adds a table tab stop and zooming back preserves the reader's place", async t => {
  const page = await read(t, [
    "| 月 | 日 | 曜日 | 会場 |", "| --- | --- | --- | --- |", "| 5 | 6 | 日 | 本館 |", "", "[次回](next.md)",
  ].join("\n"), { language: "ja", width: 560 });
  const wrapper = page.getByRole("table").locator("..");
  assert.ok(await wrapper.evaluate(box => box.scrollWidth <= box.clientWidth && box.tabIndex < 0));
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.getByRole("group", { name: /会場/ }).waitFor();
  await page.keyboard.press("Tab");
  assert.ok(await wrapper.evaluate(box => box.matches(":focus-visible")));
  await page.evaluate(() => { document.documentElement.style.fontSize = "100%"; });
  await page.waitForFunction(() => document.querySelector("table").parentElement.tabIndex < 0);
  assert.ok(await wrapper.evaluate(box => box.matches(":focus-visible")), "focus stayed at the same table");
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").textContent(), "次回");
});

test("a reading link in bold works by keyboard and sample markup stays literal", async t => {
  const page = await read(t, "**Book club · [Reading list](#reading-list)** and `[draft](draft.md)`\n\n"
    + "June notes\n\n".repeat(24) + "## Reading list", { width: 320 });
  const link = page.getByRole("link", { name: "Reading list", exact: true });
  assert.equal(await link.count(), 1);
  assert.equal(await page.locator("strong a").count(), 1);
  assert.equal(await page.locator("code").innerText(), "[draft](draft.md)");
  await page.keyboard.press("Tab");
  assert.ok(await link.evaluate(el => el === document.activeElement));
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "reading-list");
});

test("filenames with brackets and code labels remain readable without raw syntax", async t => {
  const page = await read(t, "[`Book[June]`](../../../books/list[June].txt) · [`Index`](index.md)", { width: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  assert.deepEqual(await page.getByRole("link").allTextContents(), ["Index"]);
  assert.equal(await page.locator("a code").innerText(), "Index");
  await page.getByRole("button", { name: "Book[June]", exact: true }).click();
  assert.equal(await page.locator("article > p > code").innerText(), "books/list[June].txt");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
});

test("reference-style citations use their explicit address without loading it or showing a URL appendix", async t => {
  const page = await read(t, "See [June minutes][club] and `[example][club]`.\n\n"
    + "[club]: https://example.invalid/minutes#june", { width: 320 });
  const citation = page.getByRole("link", { name: "June minutes" });
  assert.equal(await citation.count(), 1);
  assert.equal(await citation.getAttribute("href"), "https://example.invalid/minutes#june");
  assert.equal(await citation.getAttribute("rel"), "noreferrer");
  assert.equal(await citation.getAttribute("target"), "_blank");
  assert.equal(await page.getByRole("article").innerText(), "See June minutes and [example][club].");
});
