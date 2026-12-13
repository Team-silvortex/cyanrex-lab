import assert from "node:assert/strict";

export async function mobileViewport(page) {
  const content = await page.locator('meta[name="viewport"]').getAttribute("content");
  assert.match(content, /interactive-widget=resizes-content/);
  assert.doesNotMatch(content, /user-scalable|maximum-scale/);
  assert.ok(await page.evaluate(() => matchMedia("(pointer: coarse)").matches
    && document.documentElement.scrollWidth <= innerWidth));
}

export async function reachable(control, { afterResize = false } = {}) {
  if (afterResize) {
    // Verify where the page placed the focused control before Playwright can scroll it.
    await control.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    assert.ok(await control.evaluate(node => document.activeElement === node));
  } else await control.scrollIntoViewIfNeeded();
  assert.ok(await control.evaluate(node => {
    const r = node.getBoundingClientRect();
    return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth
      && r.top >= -1 && r.bottom <= innerHeight + 1
      && node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  }), `${control} must be fully visible, tappable and at least 44 × 44 CSS pixels`);
}
