import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { doubleText } from "../../../scripts/tests/helpers/documentReadability.mjs";
import { by, firstSave, launch, more, unlock } from "./offlineDraft.mjs";
import { interfaceLocales } from "./interfaceLocales.mjs";

const item = (id, text, filename = "纪要.txt") => ({ id, filename, kind: "text", revision: 3, language: "plaintext", text });
const focused = locator => locator.evaluate(el => el === document.activeElement);
const title = "周末读书会";

async function open(page, payload, heading = title) {
  await by(page, "more").click();
  await by(page, "import").setInputFiles({ name: "minutes.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "cyanrex.task-draft", version: 1, title: heading, payload })) });
  await by(page, "cancel").waitFor();
  assert.ok(await focused(by(page, "cancel")));
}

export async function interruptPromotion(page, revision) {
  // Abort the transaction that would drop the previous edition, after staging succeeds.
  await page.evaluate(revision => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (record, ...rest) {
      const result = put.call(this, record, ...rest);
      if (record.saved?.revision === revision && record.pending === null) this.transaction.abort();
      return result;
    };
  }, revision);
}

export async function checkComparison(t) {
  const f = await launch(t), page = await f.restart();
  const downloads = [];
  page.on("download", () => downloads.push("unexpected"));
  const keep = item("private", "个人笔记", "笔记.txt");
  const original = item("agenda", "周六\n北馆 10:00\n阅读\n归还书籍");
  const incoming = [item("agenda", "周六\n南馆 14:00\n阅读\n整理书架"), item("other", "书单", keep.filename)];
  await open(page, [original, keep]);
  await by(page, "confirm").click();
  await firstSave(page);
  const unsaved = original.text.replace("10:00", "11:00");
  await by(page, "body").fill(unsaved);
  await open(page, incoming);
  const dialog = page.getByRole("dialog");
  const summary = await dialog.innerText();
  assert.match(summary, /仅当前草稿\s*1/);
  assert.match(summary, /仅导入文件\s*1/);
  assert.match(summary, /有变化\s*1/);
  assert.doesNotMatch(summary, /北馆|南馆|个人笔记|书单/);
  const press = key => page.keyboard.press(key);
  await press("Shift+Tab");
  assert.ok(await focused(by(page, "compare")));
  await press("Enter");
  const rows = by(page, "change");
  assert.equal(await rows.count(), 3);
  assert.equal(await by(page, "before-text").textContent(), "北馆 11:00\n");
  assert.equal(await by(page, "after-text").textContent(), "南馆 14:00\n");
  assert.doesNotMatch(await dialog.innerText(), /个人笔记|书单/);
  for (const id of ["before-text", "after-text", "whitespace"]) {
    await by(page, id).press("Enter");
    assert.equal(await by(page, "confirm").count(), 1, id + " must not submit the replacement");
    assert.equal(await by(page, "body").inputValue(), unsaved);
  }
  await by(page, "next").press("Enter");
  assert.equal(await by(page, "before-text").textContent(), "归还书籍");
  assert.equal(await by(page, "after-text").textContent(), "整理书架");
  await by(page, "previous").press("Space");
  assert.equal(await by(page, "after-text").textContent(), "南馆 14:00\n");
  await rows.nth(1).press("Enter");
  assert.equal(await by(page, "before-text").textContent(), keep.text);
  assert.equal(await by(page, "after-text").count(), 0);
  await rows.nth(2).press("Enter");
  assert.equal(await by(page, "before-text").count(), 0);
  assert.equal(await by(page, "after-text").textContent(), "书单");
  await press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.equal(await by(page, "body").inputValue(), unsaved);
  assert.ok(await focused(by(page, "more")));
  await open(page, incoming);
  await by(page, "confirm").click();
  assert.equal(await by(page, "body").inputValue(), incoming[0].text);
  assert.equal(await by(page, "status").getAttribute("data-revision"), "1");
  assert.deepEqual(downloads, []);
  const restart = await f.restart();
  await unlock(restart);
  assert.equal(await by(restart, "body").inputValue(), original.text);
  await by(restart, "items").selectOption("private");
  assert.equal(await by(restart, "body").inputValue(), keep.text);
}

export async function checkComparisonRestore(t) {
  const f = await launch(t), page = await f.restart();
  await by(page, "title").fill(title);
  await by(page, "body").fill("读书会\n周六\n图书馆");
  await firstSave(page);
  await interruptPromotion(page, 2);
  await by(page, "body").fill("读书会\n周日\n图书馆");
  await by(page, "save").click();
  await page.getByRole("alert").waitFor();
  const next = await f.restart();
  await unlock(next);
  await by(next, "recovery").waitFor();
  assert.equal(await by(next, "compare").count(), 1);
  await by(next, "compare").click();
  assert.equal(await by(next, "before-text").textContent(), "周六\n");
  assert.equal(await by(next, "after-text").textContent(), "周日\n");
  await by(next, "use-pending").click();
  await by(next, "cancel").click();
  await by(next, "lock").click();
  await by(next, "key").waitFor();
  assert.doesNotMatch(await next.locator("body").innerText(), /周六|周日/);
  const again = await f.restart();
  await unlock(again);
  await by(again, "recovery").waitFor();
  assert.equal(await by(again, "compare").getAttribute("aria-expanded"), "false");
  await by(again, "keep-saved").click();
  await by(again, "confirm").click();
  assert.equal(await by(again, "body").inputValue(), "读书会\n周六\n图书馆");
  assert.equal(await by(again, "saved").getAttribute("data-revision"), "1");
}

export async function checkComparisonBounds(t) {
  const f = await launch(t), page = await f.restart();
  const text = "<a href='file:example'>读书会</a>\n" + "A\n".repeat(12000);
  const left = [item("agenda", text), item("end", "x\r\n"), item("extra", "个人笔记")];
  await open(page, left);
  await by(page, "confirm").click();
  await open(page, left);
  assert.match(await page.getByRole("dialog").innerText(), /两份草稿一致/);
  assert.equal(await by(page, "compare").count(), 0);
  await by(page, "cancel").click();
  await open(page, [item("agenda", "B\n".repeat(12000)), item("end", "x\n"), { ...left[2], language: "markdown" },
    item("blank", "\r", "空行.txt")], "新纪要");
  const dialog = page.getByRole("dialog");
  assert.match(await dialog.innerText(), /标题有变化/);
  await by(page, "compare").click();
  assert.equal(await readPages(page, "before"), text);
  assert.equal(await readPages(page, "after"), "B\n".repeat(12000));
  assert.equal(await dialog.locator("a").count(), 0);
  assert.ok(await dialog.locator("*").count() < 120);
  assert.match(await dialog.innerText(), /合并显示/);
  await by(page, "change").nth(1).click();
  assert.ok(await by(page, "whitespace").isChecked(), "line-ending-only changes must be visible on first inspection");
  assert.match(await by(page, "before-text").textContent(), /␍/);
  assert.doesNotMatch(await by(page, "after-text").textContent(), /␍/);
  await by(page, "whitespace").uncheck();
  assert.doesNotMatch(await by(page, "before-text").textContent(), /␍/);
  await by(page, "change").nth(2).click();
  assert.match(await dialog.innerText(), /markdown/);
  assert.match(await dialog.innerText(), /正文相同/);
  assert.doesNotMatch(await dialog.innerText(), /个人笔记/);
  await by(page, "change").nth(3).click();
  assert.match(await by(page, "after-text").textContent(), /␍/);
  await by(page, "whitespace").uncheck();
  assert.ok(await by(page, "after-text").evaluate(el => el.clientHeight > 0));
  await by(page, "cancel").click();
  await open(page, [item("agenda", "\r".repeat(2000))]);
  await by(page, "compare").click();
  assert.ok(await by(page, "whitespace").isChecked(), "a whitespace-only replacement must be readable");
  const side = by(page, "after-text");
  assert.equal(await side.textContent(), "␍\n".repeat(1024));
  await by(page, "after-next").press("Enter");
  assert.equal(await side.textContent(), "␍\n".repeat(976));
  const location = await side.getAttribute("aria-label");
  assert.match(location, /1025/);
  await by(page, "whitespace").uncheck();
  assert.equal(await side.getAttribute("aria-label"), location);
  assert.equal(await side.textContent(), "\n".repeat(976));
  assert.ok(await by(page, "after-text").evaluate(el => el.clientHeight > 0));
  assert.equal(await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    return document.querySelectorAll("dialog,textarea,[data-testid=personal-compare]").length;
  }), 0);
}

async function readPages(page, side) {
  const next = by(page, side + "-next");
  let result = "";
  for (let n = 0; n < 40; n++) {
    const piece = await by(page, side + "-text").textContent();
    assert.ok(piece.length <= 8192 && piece.isWellFormed(), "the visible passage must be bounded and preserve Unicode");
    assert.ok((piece.match(/\r\n?|\n/g)?.length ?? 0) <= 1024);
    result += piece;
    if (!await next.count() || await next.getAttribute("aria-disabled") === "true") return result;
    await next.press("Enter");
  }
  assert.fail("review could not reach the end");
}

export async function checkLongDraft(t) {
  const f = await launch(t, true), page = await f.restart();
  const rtl = item("rtl", "مرحبا\n" + "\n".repeat(32000) + "完");
  const long = item("long", "x".repeat(8191) + "📚" + "b".repeat(8190) + "\r\n结尾");
  await open(page, [rtl, long]);
  // Exercise the native field, including its direction after switching the active item.
  // An eagerly assigned dir=auto makes Chrome rescan the value as it inserts each break.
  await page.evaluate(() => {
    const proto = HTMLTextAreaElement.prototype;
    window.eagerDirection = false;
    for (const key of ["defaultValue", "value"]) {
      const original = Object.getOwnPropertyDescriptor(proto, key);
      Object.defineProperty(proto, key, { ...original, set(value) {
        if (value.length >= 32000 && this.dir === "auto" && !this.isConnected) window.eagerDirection = true;
        original.set.call(this, value);
      } });
    }
  });
  await by(page, "confirm").click();
  const body = by(page, "body");
  assert.equal(await body.inputValue(), rtl.text);
  assert.equal(await body.evaluate(el => getComputedStyle(el).direction), "rtl");
  assert.equal(await page.evaluate(() => window.eagerDirection), false);
  await by(page, "items").selectOption("long");
  assert.equal(await body.evaluate(el => getComputedStyle(el).direction), "ltr");
  await open(page, [rtl, { ...long, text: "second" }]);
  await by(page, "compare").click();
  assert.equal(await readPages(page, "before"), long.text);
  await by(page, "before-previous").press("Space");
  assert.equal(await by(page, "before-text").textContent(), "📚" + "b".repeat(8190));
  await by(page, "cancel").tap();
  await by(page, "items").selectOption("rtl");
  assert.equal(await body.inputValue(), rtl.text);
  assert.equal(await body.evaluate(el => getComputedStyle(el).direction), "rtl");

  const prefix = "会议纪要".repeat(5000) + "定于周";
  const minutes = day => item("minutes", prefix + day + "下午");
  await open(page, [minutes("六")]);
  await by(page, "confirm").tap();
  await open(page, [minutes("日")]);
  await by(page, "compare").tap();
  for (const [side, day] of [["before", "六"], ["after", "日"]]) {
    const preview = by(page, side + "-text");
    assert.ok((await preview.textContent()).endsWith("周" + day + "下午"), "open at the first actual difference");
    assert.ok(await preview.evaluate(el => {
      const text = el.getBoundingClientRect(), mark = el.querySelector("mark")?.getBoundingClientRect();
      return mark && mark.top >= text.top && mark.bottom <= text.bottom;
    }), "the changed character must be inside the visible part of the passage");
    await by(page, side + "-previous").tap();
    await by(page, side + "-previous").tap();
    assert.equal(await readPages(page, side), minutes(day).text);
  }
  await by(page, "cancel").tap();
  assert.equal(await body.inputValue(), minutes("六").text);
}

export async function checkComparisonZoom(t) {
  const f = await launch(t, true), page = await f.restart();
  const filename = "book".repeat(30) + ".md";
  await open(page, [item("entry", "a".repeat(1200), filename)]);
  await by(page, "confirm").click();
  await doubleText(page);
  for (const locale of interfaceLocales) {
    await by(page, "locale").selectOption(locale);
    await open(page, [item("entry", "語".repeat(800), filename)], "x".repeat(240));
    await by(page, "compare").tap();
    const dialog = page.getByRole("dialog");
    assert.equal(await by(page, "compare").getAttribute("aria-expanded"), "true");
    for (const side of ["before-text", "after-text"]) {
      const area = by(page, side);
      assert.ok(await area.evaluate(el => el.tabIndex === 0 && el.scrollHeight > el.clientHeight));
      assert.ok(await area.getAttribute("aria-label"));
    }
    assert.ok(await dialog.evaluate(el => [el, ...el.querySelectorAll("button, pre, bdi, p")].every(
      node => node.scrollWidth <= node.clientWidth + 1)), locale + " comparison should wrap");
    await by(page, "cancel").tap();
    assert.equal(await by(page, "body").inputValue(), "a".repeat(1200));
  }
}

export async function checkComparisonSwitch(t) {
  const f = await launch(t, true), page = await f.restart();
  const weeks = label => Array.from({ length: 32 }, (_, i) =>
    item("club" + i, (label + " · 资料\n").repeat(90), "读书会 · 第" + (i + 1) + "周.txt"));
  await page.setViewportSize({ width: 320, height: 510 });
  await open(page, weeks("周六"));
  await by(page, "confirm").tap();
  await open(page, weeks("周日"));
  await by(page, "compare").tap();
  const rows = by(page, "change");
  assert.equal(await rows.count(), 32);
  for (const index of [1, 2, 0, 31]) {
    const row = rows.nth(index);
    await row.tap();
    assert.equal(await row.getAttribute("aria-expanded"), "true");
    assert.ok(await row.evaluate(el => {
      const rect = el.getBoundingClientRect(), dialog = el.closest("dialog").getBoundingClientRect();
      return rect.top >= dialog.top && rect.bottom <= dialog.bottom;
    }), "expanded heading stays visible after the previous passage collapses");
  }
  await by(page, "cancel").tap();
  assert.match(await by(page, "body").inputValue(), /周六/);
}

export async function checkIndependentCopies(t) {
  const author = await launch(t), reader = await launch(t, true);
  const a = await author.restart(), b = await reader.restart();
  async function exchange(from, to) {
    await more(from, "export");
    const downloading = from.waitForEvent("download");
    await by(from, "confirm").click();
    const path = await (await downloading).path();
    await by(to, "more").click();
    await by(to, "import").setInputFiles(path);
    await by(to, "cancel").waitFor();
    return JSON.parse(await readFile(path, "utf8"));
  }
  const initial = "周末读书会\n待定";
  await by(a, "title").fill(title);
  await by(a, "body").fill(initial);
  await firstSave(a);
  const shared = await exchange(a, b);
  assert.equal(shared.payload.length, 1);
  await by(b, "confirm").tap();
  assert.equal(await by(b, "body").inputValue(), initial);
  await firstSave(b);
  const mine = "周末读书会\n周六", theirs = "周末读书会\n周日";
  await by(a, "body").fill(mine);
  await by(a, "more").click();
  await a.getByRole("button", { name: "添加文本项" }).click();
  await by(a, "body").fill("私人笔记");
  await by(b, "body").fill(theirs);
  for (const page of [a, b]) {
    await by(page, "save").click();
    await by(page, "saved").waitFor();
    assert.equal(await by(page, "saved").getAttribute("data-revision"), "2");
  }
  const reply = await exchange(b, a);
  assert.deepEqual(reply.payload, [{ ...shared.payload[0], text: theirs, revision: shared.payload[0].revision + 1 }]);
  await by(a, "compare").click();
  assert.equal(await by(a, "before-text").textContent(), "周六");
  assert.equal(await by(a, "after-text").textContent(), "周日");
  assert.equal(await by(a, "change").count(), 2);
  await by(a, "cancel").click();
  assert.equal(await by(a, "body").inputValue(), "私人笔记");
  const a2 = await author.restart(), b2 = await reader.restart();
  await unlock(a2);
  await unlock(b2);
  assert.equal(await by(a2, "body").inputValue(), mine);
  await by(a2, "items").selectOption({ index: 1 });
  assert.equal(await by(a2, "body").inputValue(), "私人笔记");
  assert.equal(await by(b2, "body").inputValue(), theirs);
  assert.equal(await by(b2, "items").count(), 0);
}
