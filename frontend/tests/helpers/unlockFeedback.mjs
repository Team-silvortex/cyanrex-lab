import assert from "node:assert/strict";

export async function delayWriteFailure(page, control, key = "Enter") {
  await page.evaluate(() => {
    const original = crypto.subtle.encrypt;
    crypto.subtle.encrypt = () => new Promise((_, reject) => {
      window.failWrite = () => {
        delete window.failWrite;
        crypto.subtle.encrypt = original;
        reject(new Error("synthetic local failure"));
      };
    });
  });
  await control.press(key);
  await page.waitForFunction(() => !!window.failWrite);
  return () => page.evaluate(() => window.failWrite());
}

export async function checkWriteFocus(page, prefix, phrase) {
  const by = key => page.getByTestId(prefix + "-" + key);
  const open = by(prefix === "files" ? "persist" : "save");
  await open.press("Enter");
  for (const id of ["key", "repeat"]) await by(id).fill(phrase);
  const failWrite = await delayWriteFailure(page, by("confirm"));
  const dialog = page.getByRole("dialog");
  const heading = dialog.getByRole("heading");
  const visibleFocus = field => field.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const r = el.getBoundingClientRect();
    const modal = el.closest("dialog").getBoundingClientRect();
    const bounds = el.closest(".popup-content")?.getBoundingClientRect() ?? modal;
    return document.activeElement === el && r.top >= Math.max(0, bounds.top, modal.top) - 1 &&
      r.bottom <= Math.min(innerHeight, bounds.bottom, modal.bottom) + 1;
  });
  assert.ok(await visibleFocus(heading), "working dialog keeps visible focus");
  assert.equal(await dialog.getAttribute("aria-busy"), "true");
  const description = await heading.getAttribute("aria-describedby");
  assert.ok(description);
  assert.equal(description, await by("confirm").getAttribute("id"));
  assert.ok(await by("confirm").isDisabled());
  assert.ok(await by("cancel").isDisabled());
  await page.keyboard.press("Escape");
  assert.ok(await dialog.isVisible());
  await failWrite();
  const alert = dialog.getByRole("alert");
  await alert.waitFor();
  assert.notEqual(await dialog.getAttribute("aria-busy"), "true");
  assert.ok(await visibleFocus(alert), "late error takes focus inside the dialog");
  assert.equal(await by("saved").count(), 0);
  await page.keyboard.press("Tab");
  assert.ok(await visibleFocus(by("cancel")));
  await page.keyboard.press("Enter");
  await dialog.waitFor({ state: "detached" });
  assert.ok(await open.evaluate(el => document.activeElement === el));
}

export async function checkUnlockFeedback(page, prefix, locale) {
  await page.setViewportSize({ width: 320, height: 340 });
  const field = page.getByTestId(prefix + "-key");
  const button = page.getByTestId(prefix + "-unlock");
  const language = page.getByTestId(prefix + "-" + locale);
  for (const mode of ["keyboard", "button", "move focus"]) {
    await field.fill("incorrect fixture phrase");
    if (mode === "move focus") {
      // Model a user moving to an unrelated control while the local read is pending.
      await field.evaluate(node => {
        const observer = new MutationObserver(() => {
          if (!node.disabled) return;
          observer.disconnect();
          document.querySelector("header select").focus();
        });
        observer.observe(node, { attributes: true, attributeFilter: ["disabled"] });
      });
    }
    if (mode === "button") await button.click();
    else await field.press("Enter");
    const message = page.getByRole("alert");
    await message.waitFor();
    await page.locator("input[type=password]:enabled").waitFor();
    assert.equal(await field.inputValue(), "");
    assert.equal(await page.getByTestId(prefix + "-saved").count(), 0);
    if (mode === "move focus") {
      assert.ok(await language.evaluate(node => node === document.activeElement));
      continue;
    }
    assert.ok(await field.evaluate(node => node === document.activeElement), "retry after " + mode);
    assert.equal(await field.getAttribute("aria-describedby"), await message.getAttribute("id"));
    assert.ok(await message.getAttribute("id"));
    for (const control of [field, message]) {
      assert.ok(await control.evaluate(node => {
        const r = node.getBoundingClientRect();
        return r.top >= -1 && r.bottom <= innerHeight + 1;
      }), "visible input and error after " + mode);
    }
  }
}
