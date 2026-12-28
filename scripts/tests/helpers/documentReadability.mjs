import assert from "node:assert/strict";

// Match the repository's large-text simulation without changing the page's CSP or viewport rules.
export async function doubleText(page) {
  await page.setViewportSize({ width: 320, height: 640 });
  assert.equal(await page.evaluate(() => {
    const root = document.documentElement;
    root.style.fontSize = "200%";
    return parseFloat(getComputedStyle(root).fontSize);
  }), 32);
}

// Native selects can clip their value even when the page and control both report no overflow.
export async function optionFits(select) {
  const { label, available, needed } = await select.evaluate(el => {
    const style = getComputedStyle(el);
    const context = document.createElement("canvas").getContext("2d");
    context.font = style.font;
    const label = el.selectedOptions[0].text;
    const available = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 16;
    return { label, available, needed: context.measureText(label).width };
  });
  assert.ok(needed <= available + 1, `"${label}" needs ${Math.ceil(needed)} px, only ${available} px available`);
}
