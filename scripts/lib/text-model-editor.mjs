import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { launchClientBrowser } from "../../frontend/tests/helpers/clientBrowser.mjs";
import { setupTask } from "../../frontend/tests/helpers/taskPayloadEditorBrowser.mjs";
import { runTextReview } from "../../frontend/tests/helpers/textModelReview.mjs";
export { readRevision } from "../../frontend/tests/helpers/textModelReview.mjs";

async function withPage(browser, uiBaseUrl, build, check) {
  const f = await setupTask(browser, { path: "/editor", uiBaseUrl });
  try {
    assert.equal(await f.page.evaluate(() => window.__NEXT_DATA__.buildId), build);
    const result = await check(f);
    await f.assertLocalOnly();
    return result;
  } finally { await f.close(); }
}

// Serve this checkout's existing build only on an ephemeral loopback port. The browser
// fixture mocks session/unread reads and denies other Engine requests. Only the CLI calls the model.
export async function reviewInEditor(sample, exchange, { revise = false, assemble = false } = {}) {
  const frontend = new URL("../../frontend/", import.meta.url);
  const buildFile = new URL(".next/BUILD_ID", frontend);
  const build = await readFile(buildFile, "utf8");
  assert.match(build, /^[\w-]{1,64}$/);
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  const next = createRequire(new URL("package.json", frontend))("next");
  const app = next({ dev: false, dir: fileURLToPath(frontend), quiet: true });
  let browser, server;
  try {
    await app.prepare();
    server = createServer(app.getRequestHandler());
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    browser = await launchClientBrowser();
    const uiBaseUrl = "http://127.0.0.1:" + server.address().port;
    const outcome = await withPage(browser, uiBaseUrl, build, f => runTextReview(f, sample, exchange, { revise, assemble }));
    if (outcome) {
      const { saved, target } = outcome;
      // A no-op import must not pass by reading the first page's still-open draft.
      await withPage(browser, uiBaseUrl, build, async f => {
        assert.ok(!(await f.ids()).includes(target.id));
        await f.import(saved);
        await f.item(target.id).click();
        await f.current(target);
        assert.deepEqual(await f.export(), saved);
      });
    }
    assert.equal(await readFile(buildFile, "utf8"), build);
    return { build, review: outcome ? "reopened" : "canceled",
      ...(revise ? { revise: true } : {}), ...(assemble ? { assembled: true } : {}) };
  } finally {
    try { await browser?.close(); }
    finally {
      if (server?.listening) {
        const closed = new Promise(resolve => server.close(resolve));
        server.closeAllConnections();
        await closed;
      }
      await app.close();
    }
  }
}
