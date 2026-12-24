import assert from "node:assert/strict";
import { taskDraft, textItem } from "./taskPayloadEditorBrowser.mjs";

export const state = (page, value) => page.locator(`[data-testid="lese-status"][data-state="${value}"]`).waitFor();
export async function openAssistant(page) {
  const toggle = page.getByTestId("lese-toggle");
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await state(page, "locked");
}
export async function consentTarget(page, action, locale) {
  const button = page.getByTestId(`lese-${action}`);
  const box = await button.boundingBox();
  assert.ok(box && box.width >= 96 && box.height >= 48, `${locale} ${action}: ${box?.width} × ${box?.height}`);
  assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width, `${locale} ${action} outside viewport`);
  return button;
}
export async function grant(page) {
  await openAssistant(page);
  await page.getByTestId("lese-grant").click();
  await state(page, "ready");
}
export async function submit(page, title) {
  await page.getByTestId("lese-title").fill(title);
  await page.getByTestId("lese-run").click();
}

// Compare the rendered list's exact IDs with the controller's normal downloaded JSON.
// Neither of these observations comes from the Lese execution report.
export async function checkDraft(f, title, count) {
  assert.equal(await f.page.getByTestId("task-title").inputValue(), title);
  const ids = await f.ids();
  assert.equal(ids.length, count);
  assert.deepEqual(await f.export(), taskDraft(ids.map(id => textItem(id)), title));
  return ids;
}
export async function checkSuccess(f, title, t) {
  await state(f.page, "verified");
  assert.equal(await f.page.locator('[data-testid="lese-plan"] [data-step-state="done"]').count(), 3);
  const outcome = JSON.parse(await f.page.getByTestId("lese-report").textContent());
  assert.equal(outcome.status, "verified");
  assert.equal(outcome.plan.task, "prepare_draft");
  assert.match(outcome.plan.summary, /256 UTF-8 bytes/);
  assert.equal(outcome.plan.arguments.title, title);
  assert.match(outcome.plan.source, /gui\.set_text/);
  assert.match(outcome.plan.source, /gui\.click/);
  const run = JSON.parse(outcome.report);
  assert.equal(run.kind, "javascript_task_run");
  assert.deepEqual(run.result, { type: "string", value: title });
  const [id] = await checkDraft(f, title, 1);
  const field = name => run.objects_after.find(object => object.identifier === name);
  assert.equal(field("title").value, title);
  assert.equal(field("model_title").value, title);
  assert.equal(field("add_text").clicks, 1);
  assert.equal(field("add_text").value, field("model_items").value);
  assert.equal(field("model_items").value, id);
  assert.ok(run.effects > 0);
  await f.current(textItem(id));
  t.diagnostic(JSON.stringify({ status: outcome.status, effects: run.effects,
    pageTitle: field("title").value, modelTitle: field("model_title").value, confirmedItems: field("add_text").clicks }));
}

export async function disposeEffect(gate) {
  if (!gate) return;
  try { await gate.evaluate(old => old.release()); } finally { await gate.dispose(); }
}

// Delay one native Wasm exchange on its original instance. The request and
// reply cases bracket the real JS dispatch without introducing application hooks.
export async function holdAddEffect(page, phase) {
  return page.evaluateHandle(phase => {
    const { Suspending, Instance } = WebAssembly;
    const instances = new WeakMap();
    const decoder = new TextDecoder();
    const open = Promise.withResolvers();
    const held = Promise.withResolvers();
    const returned = Promise.withResolvers();
    let gated = false;
    function restore() {
      WebAssembly.Suspending = Suspending;
      WebAssembly.Instance = Instance;
    }
    WebAssembly.Suspending = new Proxy(Suspending, {
      construct(target, [exchange]) {
        const wrapped = new target(async (ptr, length, ...args) => {
          const instance = instances.get(wrapped);
          if (instance && !gated) {
            const request = JSON.parse(decoder.decode(new Uint8Array(instance.exports.memory.buffer, ptr, length)));
            if (request.operation === "gui.click") {
              gated = true;
              restore();
              try {
                const reply = phase === "reply" ? await exchange(ptr, length, ...args) : undefined;
                held.resolve({ operation: request.operation, scope: request.epoch, target: request.arguments.target.name });
                await open.promise;
                const result = phase === "reply" ? reply : await exchange(ptr, length, ...args);
                returned.resolve(result);
                return result;
              } catch (error) { returned.reject(error); throw error; }
            }
          }
          return exchange(ptr, length, ...args);
        });
        return wrapped;
      },
    });
    WebAssembly.Instance = new Proxy(Instance, {
      construct(target, args) {
        const instance = Reflect.construct(target, args);
        const exchange = args[1]?.lese?.exchange;
        if (exchange && typeof instance.exports.lese_run === "function") instances.set(exchange, instance);
        return instance;
      },
    });
    return { held: held.promise, returned: returned.promise, release() { restore(); open.resolve(); } };
  }, phase);
}

export function holdFirstCompilation(page) {
  return page.evaluateHandle(() => {
    const compile = WebAssembly.compile;
    const held = Promise.withResolvers(), release = Promise.withResolvers();
    WebAssembly.compile = async bytes => {
      WebAssembly.compile = compile;
      const module = await compile(bytes);
      held.resolve();
      await release.promise;
      return module;
    };
    return { held: held.promise, resume: release.resolve };
  });
}
