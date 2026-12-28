import assert from "node:assert/strict";
import test from "node:test";
import { workshop } from "../group-demo/workshop.mjs";

test("MS06 · two-sided prototype controls use real local histories, deliberate approval and receipt-only recovery",
  { timeout: 120000 }, async t => {
    const { page, teams } = await workshop(t);
    const panel = index => page.locator("#team-" + index);
    const button = (where, name) => where.getByRole("button", { name, exact: true }).first();
    const act = async (where, name, key = false) => {
      const target = button(where, name);
      if (key) await target.press("Enter");
      else await target.click();
      await page.locator('main[aria-busy="false"]').waitFor();
      assert.equal(await page.locator("#error").isVisible(), false);
    };
    const count = async index => panel(index).locator("li").count();
    const review = async (where, next) => {
      const prompt = where.locator(".decision p");
      assert.ok(await prompt.evaluate(el => el === document.activeElement));
      await page.keyboard.press("Enter");
      assert.equal(await page.locator("main").getAttribute("aria-busy"), "false");
      assert.ok(await prompt.evaluate(el => el === document.activeElement));
      await page.keyboard.press("Tab");
      assert.ok(await button(where, next).evaluate(el => el === document.activeElement));
    };
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll("section, li, button")].every(el => el.scrollWidth <= el.clientWidth + 1));
    const [a, b] = [panel(0), panel(1)];
    assert.ok(await fits());
    assert.deepEqual(await Promise.all([count(0), count(1)]), [2, 2]);
    assert.equal(await a.getByRole("button", { name: "申请转述" }).count(), 1);
    const note = await a.locator("li p").last().textContent();

    await act(a, "申请转述", true);
    assert.ok(!(await b.textContent()).includes(note));
    await review(b, "同意接收");
    assert.equal((await teams[0].peer.stats()).bodies, 0);
    await act(b, "拒绝");
    assert.equal(await count(1), 2);
    await act(a, "申请转述");
    await act(b, "同意接收");
    assert.ok(!(await b.textContent()).includes(note));
    await act(page, "暂停交换");
    assert.equal(await button(a, "确认转述").isEnabled(), false);
    await act(a, "补一条示例");
    await act(b, "补一条示例");
    await act(b, "撤回同意");
    await act(page, "恢复交换");
    assert.equal((await teams[0].peer.stats()).bodies, 0);
    assert.deepEqual(await Promise.all([count(0), count(1)]), [3, 3]);

    await act(a, "申请转述");
    await act(b, "同意接收", true);
    await review(a, "确认转述");
    await page.locator("#lose").check();
    await act(a, "确认转述");
    assert.equal(await count(1), 4);
    assert.ok((await b.textContent()).includes(note));
    assert.equal((await teams[0].peer.stats()).state, "unknown");
    await page.setViewportSize({ width: 320, height: 740 });
    assert.ok(await fits());
    await act(a, "只核对回执", true);
    assert.ok(await fits());
    assert.equal((await teams[0].peer.stats()).state, "confirmed");
    assert.equal((await teams[0].peer.stats()).bodies, 1);
    assert.equal((await teams[1].peer.stats()).writes, 1);
    assert.equal(await count(1), 4);
    assert.equal(await a.getByRole("button", { name: "申请转述" }).count(), 1);
    assert.equal(await a.getByText("已转述", { exact: true }).count(), 1);
    assert.ok(await page.locator('[data-action="offer"]').evaluateAll(buttons => buttons.every(button =>
      document.getElementById(button.getAttribute("aria-describedby")) === button.closest("li").querySelector("p"))));

    await act(b, "申请转述");
    await act(a, "同意接收");
    await act(b, "确认转述");
    assert.equal(await count(0), 4);
    assert.equal((await teams[1].peer.stats()).bodies, 1);
    assert.ok(await fits());
    assert.ok(!(await a.textContent()).includes(await b.locator("li p").first().textContent()));
    assert.ok(!(await b.textContent()).includes(await a.locator("li p").first().textContent()));
    await page.reload();
    await page.locator('main[aria-busy="false"]').waitFor();
    assert.equal(await page.locator("#error").isVisible(), false);
    assert.deepEqual(await Promise.all([count(0), count(1)]), [4, 4]);
    assert.equal((await teams[1].peer.stats()).bodies, 1);
  });
