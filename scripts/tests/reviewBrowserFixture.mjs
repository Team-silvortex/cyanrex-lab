// The shipped CSP in a real browser, with synthetic replies for non-happy paths.
// reviewReceipt.live.mjs covers the separate two-Session Axum/SQL acceptance.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before } from "node:test";
import { launchClientBrowser } from "../../frontend/tests/helpers/clientBrowser.mjs";
import { coldScriptLimits, receiptScripts, fileScripts, scriptSource } from "./reviewPageAssets.mjs";

const root = new URL("../../engine/src/platform_http/review/", import.meta.url);
const origin = "https://receipt-fixture.invalid";
const base = "/platform/reviews/";
const api = "/platform/v1/reviews/";
const pageUrl = origin + base + "receipt";
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const receipt = { schema_version: 1, delegation_id: id(1), delegation_revision: 1 };
const task = { ...receipt, task_id: id(2), task_revision: 3, policy: { name: "sample.review", version: 1 } };
const choice = { ...task, review_id: id(3), review_revision: 1 };
const markup = "<b>Budget</b> & <img src=/private>";
const opinion = { ...choice, reviewer_id: id(4), verdict: "approved", comment: markup };
const accepted = { ...choice, accepted_at: "2026-12-12T04:05:06Z" };
const pin = (n, bytes) => ({
  artifact_id: id(n), revision_id: id(n + 1), sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes_base64: Buffer.from(bytes).toString("base64"),
});
const work = { ...task, title: "Meeting", definition: null, owner_id: id(5), review_state: "invited", status: "draft",
  manifest: null, inputs: [pin(6, markup), pin(8, Buffer.from([0, 255]))] };
const assets = new Map([
  ["receipt", ["receipt.html", "text/html"]],
  ...receiptScripts.map(k => [k, [k, "text/javascript"]]),
  ...["review.css", "receipt.css"].map(k => [k, [k, "text/css"]]),
]);
const centerAssets = new Map([
  ["messages", ["receipt.html", "text/html"]],
  ["receipt-center.js", ["receipt-center.js", "text/javascript"]],
  ["receipt-center.css", ["receipt-center.css", "text/css"]],
]);
const fileAssets = new Map([
  ...fileScripts.map(name => [name, [name, "text/javascript"]]),
  ["files.css", ["files.css", "text/css"]],
]);

let browser;
before(async () => { browser = await launchClientBrowser(); });
after(async () => browser?.close());

async function setup(t, replies, locale = "en", width = 390, listed = false, threads = false, messages = false,
  live = false, workspace = false, files = false) {
  const context = await browser.newContext({ viewport: { width, height: 812 }, locale, serviceWorkers: "block",
    isMobile: width <= 500 && browser.browserType().name() !== "firefox", hasTouch: width <= 500 });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const csp = (await readFile(new URL("ui.rs", root), "utf8")).match(/const POLICY: &str = "([^"]+)";/)[1];
  const calls = [], errors = [], scripts = [];
  const flags = (listed ? " data-reviewers" : "") + (threads ? " data-threads" : "")
    + (messages ? " data-messages" : "") + (messages && live ? " data-live" : "") + (workspace ? " data-workspace" : "")
    + (files ? " data-files" : "");
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  page.on("pageerror", () => errors.push("script error"));
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const invalid = () => { errors.push("unexpected request"); return route.abort(); };
    if (url.origin !== origin || url.search || url.hash) return invalid();
    if (req.method() === "GET" && url.pathname.startsWith(base)) {
      const name = url.pathname.slice(base.length);
      const file = assets.get(name) ?? (threads && messages && live ? centerAssets.get(name) : undefined)
        ?? (threads && messages && live && workspace && files && fileAssets.get(name));
      const center = name === "messages";
      if (!file) return invalid();
      if (file[1] === "text/javascript") scripts.push(name);
      let body = file[1] === "text/javascript" ? await scriptSource(file[0])
        : await readFile(new URL("ui/" + file[0], root), "utf8");
      if (flags && file[0] === "receipt.html") {
        body = body.replace('<html lang="en">', '<html lang="en"' + flags + (center ? " data-center" : "") + '>');
      }
      if (files && file[0] === "receipt.html") {
        const dialog = await readFile(new URL("ui/files.html", root), "utf8");
        body = body.replace("</head>", '<link rel="stylesheet" href="/platform/reviews/files.css"></head>')
          .replace("</body>", dialog + "</body>");
      }
      if (center) body = body.replace("<!--center-assets-->",
        '<link rel="stylesheet" href="/platform/reviews/receipt-center.css">');
      return route.fulfill({ status: 200, contentType: file[1] + "; charset=utf-8",
        headers: { "content-security-policy": csp, "cache-control": "no-store", "x-content-type-options": "nosniff" },
        body });
    }
    const headers = await req.allHeaders();
    const action = url.pathname.slice(api.length);
    if (!url.pathname.startsWith(api) || req.method() !== "POST" || !Object.hasOwn(replies, action)
      || headers.origin !== origin || headers["x-cyanrex-platform-request"] !== "1") return invalid();
    // The file client must never send the document path, even on a same-origin POST.
    if (action.startsWith("files/") && headers.referer != null && headers.referer !== origin + "/") return invalid();
    const data = req.postDataJSON();
    calls.push({ action, data });
    const result = await replies[action](data);
    const responseHeaders = files && action.startsWith("files/") ? { "cache-control":"no-store" } : {};
    if (files && action === "files/chunk" && result instanceof Response && result.ok) {
      return route.fulfill({ status: result.status, headers: { ...Object.fromEntries(result.headers), ...responseHeaders },
        body: Buffer.from(await result.arrayBuffer()) });
    }
    if (result instanceof Response) {
      return route.fulfill({ status: result.status, headers: responseHeaders, contentType: "application/json", body: await result.text() });
    }
    return result ? route.fulfill({ status: 200, headers: responseHeaders, contentType: "application/json", body: JSON.stringify(result) })
      : route.abort("failed");
  });
  const state = phase => page.locator('#status[data-state="' + phase + '"]').waitFor();
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(pageUrl);
  await state("draft");
  const attachments = scripts.filter(name => fileAssets.has(name)).length;
  assert.ok(scripts.length - attachments <= coldScriptLimits.receipt, "cold receipt requests");
  assert.ok(attachments <= (files ? coldScriptLimits.files : 0), "cold file requests");
  await fits();
  assert.equal(await page.inputValue("#locale"), locale);
  if (!workspace) await page.fill("#receipt", JSON.stringify(receipt, null, 2));
  assert.deepEqual(calls, []);
  return { page, calls, state, fits };
}

const entry = { ...receipt, task_id: task.task_id, task_revision: task.task_revision, title: markup,
  owner_id: work.owner_id, review_state: "invited" };

const sent = { ...receipt, task_id: task.task_id, task_revision: task.task_revision, title: markup,
  reviewer_id: opinion.reviewer_id, review_state: "approved" };

export { accepted, choice, entry, id, markup, opinion, pageUrl, pin, receipt, sent, setup, task, work };
