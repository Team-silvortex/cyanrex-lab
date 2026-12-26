import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFile } from "node:fs/promises";
import { setup, published, saved, TASK, SESSION, INDEX, active, invalid, failed, conflict } from "./platformTaskBody/browserFixture.mjs";
import { content, entry, page, id, copy, hash } from "./platformTasks/data.mjs";
import { encodeTextHandoff } from "../../engine/src/bin/cyanrex-platform/session_ui/task-save/taskTextHandoff.js";
import { fingerprint } from "../../engine/src/bin/cyanrex-platform/session_ui/delivery-contract.js";

// Real production modules, Playwright downloads and file pickers. The loopback host here
// supplies synthetic HTTP responses. Separate PostgreSQL coverage owns durable evidence.
let browser, bytes;
const path = TASK + id(10), publish = path + "/text-artifacts", attach = path + "/content", lookup = path + "/delivery-receipts/6";
const chosen = { kind: "text", filename: "记录 🐲.md", language: "markdown", text: "Third\r\n<mark>only me</mark>\n" };
before(async () => {
  assert.ok(process.env.CYANREX_PLAYWRIGHT_MODULE && process.env.CYANREX_CHROMIUM_PATH);
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE);
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
  bytes = Buffer.from(await encodeTextHandoff(3, chosen));
});
after(async () => browser?.close());

async function fixture(t, options = {}) {
  const texts = options.texts ?? ["kept text\r\n🐲"];
  const row = entry(10, { payload_items: texts.length, ...options.row });
  const original = content(row, texts);
  let snapshot = original, evidence = null, reads = 0;
  const f = await setup(browser, { capability: "enabled", singleRequest: true, ...options, api: async (record, host) => {
    if (record.path === SESSION) return host.respond(record, 200, active);
    if (record.path === INDEX) return host.respond(record, 200, page([row]));
    if (record.path === path) {
      if (++reads === 2 && options.fresh) return options.fresh(record, host, copy(original));
      return host.respond(record, 200, snapshot);
    }
    if (record.path === publish) {
      const ack = published(record, original);
      if (options.post) return options.post(record, host, ack);
      return host.respond(record, 201, ack);
    }
    if (record.path === attach) {
      const ack = saved(record, original);
      evidence = { schema_version: 1, reference: ack.task.reference, owner: ack.task.owner, revision: ack.task.revision,
        fingerprint: await fingerprint(ack.task, ack.task.revision, ack.manifest.payload) };
      snapshot = { ...ack, contents: [...original.contents, { artifact: ack.task.input_refs.at(-1), text: chosen.text }] };
      if (options.put) return options.put(record, host, ack);
      return host.respond(record, 200, ack);
    }
    if (record.path === lookup) {
      if (options.lookup) return options.lookup(record, host, evidence);
      return host.respond(record, evidence ? 200 : 404, evidence ?? failed);
    }
    return host.respond(record, 404, failed);
  } });
  t.after(async () => {
    try {
      await f.safe();
      for (const record of f.api()) {
        const key = record.method + " " + record.url;
        assert.ok(["GET " + SESSION, "GET " + INDEX + "?limit=20", "GET " + path, "GET " + lookup,
          "POST " + publish, "PUT " + attach].includes(key));
        assert.equal(record.headers["x-cyanrex-platform-request"], "1");
        if (record.method === "GET") assert.equal(record.body, "");
      }
    } finally { await f.close(); }
  });
  f.original = original;
  f.advance = () => { snapshot.task.revision = 8; snapshot.task.title = snapshot.manifest.title = "Later"; };
  await open(f);
  return f;
}

async function open(f) {
  await f.page.goto(f.origin + "/platform/"); await f.session(); await f.ready();
  assert.ok(await f.page.locator("#task-delivery").isHidden());
  await f.page.locator("#load-tasks").click(); await f.readState("listed"); await f.ready();
  await f.page.locator("#task-list button").click(); await f.ready();
  await f.page.locator("#task-content").waitFor();
}

async function expand(f) {
  await f.page.locator("#task-delivery summary").click();
  await f.page.waitForFunction(() => !document.getElementById("delivery-check").disabled);
}

async function choose(f, data = bytes, check = false) {
  const button = check ? "#delivery-check" : "#delivery-open";
  const [chooser] = await Promise.all([f.page.waitForEvent("filechooser"), f.page.locator(button).click()]);
  await chooser.setFiles({ name: "local.json", mimeType: "application/json", buffer: data });
}

async function preview(f) {
  await choose(f);
  await f.page.locator("#delivery-dialog[open]").waitFor(); await f.ready();
  assert.equal(await f.page.locator("#delivery-text").textContent(), chosen.text);
  assert.equal(await f.page.locator("#delivery-text mark").count(), 0);
  assert.ok(await f.page.locator("#delivery-cancel").evaluate(el => document.activeElement === el));
  assert.ok(await f.page.locator("#delivery-send").isDisabled());
  assert.equal(await f.page.locator("#delivery-owner").textContent(), f.original.task.owner.principal_id);
  assert.equal(await f.page.locator("#delivery-host").textContent(), f.origin);
  assert.equal(await f.page.locator("#delivery-workspace").textContent(), id(2));
  assert.equal(await f.page.locator("#delivery-target").textContent(), f.original.task.title);
  assert.equal(await f.page.locator("#delivery-filename").textContent(), chosen.filename);
  assert.match(await f.page.locator("#delivery-edition").textContent(), /3 · markdown/);
  assert.match(await f.page.locator("#delivery-next").textContent(), /5 → 6/);
  assert.ok(await f.page.locator("#delivery-authority").isHidden());
  const text = await f.page.locator("#delivery-dialog").textContent();
  for (const value of [f.origin, id(1), id(2), id(10), f.original.task.title, chosen.filename, chosen.language]) assert.ok(text.includes(value));
  assert.ok(!text.includes("kept text"));
}

async function download(f) {
  const [file] = await Promise.all([f.page.waitForEvent("download"), f.page.locator("#delivery-download").click()]);
  assert.match(file.suggestedFilename(), /^cyanrex-check-r6-[a-f0-9]{10}\.json$/);
  const data = await readFile(await file.path());
  assert.doesNotMatch(data.toString(), /Third|only me|kept text|记录|credential|token|session|Discussion/);
  assert.ok(await f.page.locator("#delivery-send").isEnabled());
  return data;
}

async function deliver(f) {
  await expand(f); await preview(f);
  const data = await download(f);
  await f.page.locator("#delivery-send").click(); await f.ready();
  assert.ok(await f.page.locator("#delivery-dialog").isHidden());
  assert.equal(await f.page.locator("#delivery-text").textContent(), "");
  return data;
}

async function state(f, expected) {
  await f.page.locator('#delivery-state[data-state="' + expected + '"]').waitFor();
  await f.ready();
}

test("only the opted-in host opens delivery on an eligible saved task, with no ambient file or API activity", async t => {
  const disabled = await fixture(t, { capability: "disabled" });
  assert.ok(await disabled.page.locator("#task-delivery").isHidden());
  assert.ok(!disabled.records.some(r => r.path.includes("/delivery")));
  for (const opts of [{ row: { status: "ready" } }, { texts: Array(32).fill("full") }]) {
    const f = await fixture(t, opts);
    await expand(f);
    assert.ok(await f.page.locator("#delivery-open").isDisabled());
    assert.ok(await f.page.locator("#delivery-check").isEnabled());
    assert.equal(f.writes().length, 0);
  }
});

test("six languages on a narrow touch screen preserve a complete inert preview, cancel and scope", async t => {
  const f = await fixture(t, { viewport: { width: 360, height: 740 }, touch: true });
  assert.ok(!f.records.some(r => r.path.includes("/delivery")));
  await expand(f);
  const count = f.api().length;
  for (const locale of ["en", "zh-CN", "es", "ja", "ko", "zh-Hant"]) {
    await f.page.locator("#locale").selectOption(locale);
    await preview(f);
    await f.page.locator("#delivery-ids summary").click();
    assert.equal(await f.page.locator("#delivery-task-id").innerText(), id(10));
    assert.equal(await f.page.locator("#delivery-authority").innerText(), id(1));
    assert.ok(await f.page.evaluate(() => {
      const dialog = document.getElementById("delivery-dialog");
      return dialog.scrollWidth <= dialog.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1
        && Array.from(dialog.querySelectorAll("[data-delivery-label]"), el => el.textContent).every(text => !!text.trim());
    }));
    await f.page.locator("#delivery-send").dispatchEvent("click");
    await f.page.locator("#delivery-cancel").click();
    for (const id of ["owner", "host", "workspace", "target", "task-id", "authority", "source", "text", "next"])
      assert.equal(await f.page.locator("#delivery-" + id).textContent(), "");
  }
  await preview(f); await download(f); await f.page.keyboard.press("Escape");
  assert.equal(await f.page.locator("#delivery-text").textContent(), "");
  assert.equal(f.api().length, count);
});

test("a changed copy or a check file for another target fails locally", async t => {
  const f = await fixture(t);
  await expand(f);
  const count = f.api().length;
  await choose(f, Buffer.from(bytes.toString().replace("Third", "Injected"))); await state(f, "invalid");
  await preview(f);
  const data = await download(f); await f.page.locator("#delivery-cancel").click();
  await choose(f, Buffer.from(data.toString().replace(id(10), id(11))), true); await state(f, "invalid");
  assert.equal(f.api().length, count);
});

test("both empty and populated drafts accept exactly one POST and one conditional PUT", async t => {
  for (const texts of [[], ["existing\r\n", "still here"]]) {
    const f = await fixture(t, { texts });
    const data = await deliver(f);
    await state(f, "saved");
    assert.match(await f.page.locator("#delivery-state").textContent(), /6/);
    assert.equal(await f.page.locator("#task-payload-select").inputValue(), String(texts.length));
    assert.equal(await f.page.locator("#task-text").textContent(), chosen.text);
    assert.deepEqual(f.api().slice(-3).map(r => r.path), [path, publish, attach]);
    const post = JSON.parse(f.posts()[0].body), put = JSON.parse(f.puts()[0].body);
    assert.equal(post.text, chosen.text);
    assert.deepEqual(post.expected, { task: f.original.task, manifest: f.original.manifest });
    assert.equal(put.expected_revision, f.original.task.revision);
    assert.deepEqual(put.manifest.payload.slice(0, -1), f.original.manifest.payload);
    assert.equal(put.manifest.title, f.original.task.title);
    assert.equal(put.manifest.payload.at(-1).artifact.sha256, hash(chosen.text));
    assert.ok(!f.writes().some(r => /handoff|delivery-check|fingerprint|checksum/.test(r.body)));
    await choose(f, data, true); await state(f, "matched");
    assert.equal(f.writes().length, 2);
    assert.equal(f.api(lookup).length, 1);
  }
});

test("a destination change or a failed fresh read cannot start a publication", async t => {
  for (const [status, fresh] of [["conflict", (r, host, value) => {
    value.task.revision++;
    host.respond(r, 200, value);
  }], ["conflict", (r, host, value) => {
    value.task.owner.principal_id = id(19); host.respond(r, 200, value);
  }], ["stale", (r, host) => host.respond(r, 503, failed)]]) {
    const f = await fixture(t, { fresh });
    await deliver(f); await state(f, status);
    assert.equal(f.writes().length, 0);
    assert.ok(await f.page.locator("#delivery-open").isDisabled());
  }
});

test("missing or malformed publication responses cannot attach a task or trigger a retry", async t => {
  for (const post of [(r, host, value) => {
    value.artifact.reference.sha256 = "c".repeat(64); host.respond(r, 201, value);
  }, r => r.response.destroy()]) {
    const f = await fixture(t, { post });
    const data = await deliver(f);
    await state(f, "unknown");
    await choose(f, data, true); await f.ready();
    assert.equal(f.api(lookup).length, 1);
    await state(f, "unknown");
    assert.equal(f.posts().length, 1);
    assert.equal(f.puts().length, 0);
  }
});

test("lost PUT response can be checked after a new page opens a later revision, with zero resends", async t => {
  const f = await fixture(t, { put: r => r.response.destroy() });
  const data = await deliver(f);
  await state(f, "unknown");
  f.advance();
  await open(f); await expand(f);
  await choose(f, data, true); await state(f, "matched");
  assert.match(await f.page.locator("#delivery-state").textContent(), /6/);
  assert.equal(f.api(lookup).length, 1);
  assert.equal(f.posts().length, 1); assert.equal(f.puts().length, 1);
});

test("a conflicting PUT, a different event and insufficient evidence remain distinguishable", async t => {
  const f = await fixture(t, {
    put: (r, host) => host.respond(r, 409, conflict),
    lookup: (r, host, evidence) => host.respond(r, 200, { ...evidence, fingerprint: null }),
  });
  const data = await deliver(f); await state(f, "conflict");
  await choose(f, data, true); await state(f, "conflict");
  assert.match(await f.page.locator("#delivery-state").textContent(), /6/);
  assert.equal(f.writes().length, 2);
  const g = await fixture(t, { lookup: (r, host, value) => host.respond(r, 200, { ...value, owner: {} }) });
  const check = await deliver(g); await state(g, "saved");
  await choose(g, check, true); await state(g, "unknown");
  assert.equal(g.writes().length, 2);
});

test("a chooser from a previous opening cannot provide files to the reopened task", async t => {
  const f = await fixture(t);
  await expand(f);
  const [chooser] = await Promise.all([f.page.waitForEvent("filechooser"), f.page.locator("#delivery-open").click()]);
  await f.page.locator("#task-list button").click(); await f.ready();
  await f.readState("opened"); await expand(f);
  await chooser.setFiles({ name: "stale.json", mimeType: "application/json", buffer: bytes });
  await f.ready();
  assert.ok(await f.page.locator("#delivery-dialog").isHidden());
  assert.equal(await f.page.locator("#delivery-text").textContent(), "");
  assert.equal(await f.page.locator("#delivery-copy-file").inputValue(), "");
  assert.equal(f.writes().length, 0);
  await preview(f); await f.page.locator("#delivery-cancel").click();
});

test("a late chooser cannot replace a newer picker when the same target is opened twice", async t => {
  const f = await fixture(t);
  const openPicker = async () => {
    const [picker] = await Promise.all([f.page.waitForEvent("filechooser"), f.page.locator("#delivery-open").click()]);
    return picker;
  };
  await expand(f);
  const old = await openPicker();
  await f.page.locator("#task-list button").click(); await f.ready();
  await f.readState("opened"); await expand(f);
  const active = await openPicker();
  await old.setFiles({ name: "old.json", mimeType: "application/json", buffer: bytes });
  await f.ready();
  assert.ok(await f.page.locator("#delivery-dialog").isHidden());
  assert.equal(await f.page.locator("#delivery-text").textContent(), "");
  await active.setFiles({ name: "new.json", mimeType: "application/json", buffer: bytes });
  await f.page.locator("#delivery-dialog[open]").waitFor();
  assert.equal(await f.page.locator("#delivery-text").textContent(), chosen.text);
  await f.page.locator("#delivery-cancel").click();
  assert.equal(f.writes().length, 0);
});

test("a denied fresh read, publication or manifest save clears the view and stops all later steps", async t => {
  for (const [name, count] of [["fresh", 0], ["post", 1], ["put", 2]]) {
    const f = await fixture(t, { [name]: (r, host) => host.respond(r, 401, invalid) });
    await deliver(f);
    await f.page.locator("#task-content").waitFor({ state: "hidden" });
    for (const id of ["task-text", "delivery-owner", "delivery-text", "delivery-state"])
      assert.equal(await f.page.locator("#" + id).textContent(), "");
    assert.equal(f.writes().length, count);
    assert.equal(f.api(lookup).length, 0);
  }
});

test("a blocked check-file download leaves the reviewed copy in place without enabling delivery", async t => {
  const f = await fixture(t, { init: () => { URL.createObjectURL = () => { throw new Error("private failure"); }; } });
  await expand(f); await preview(f);
  await f.page.locator("#delivery-download").click();
  assert.ok(await f.page.locator("#delivery-download-error").isVisible());
  assert.ok(await f.page.locator("#delivery-send").isDisabled());
  await f.page.locator("#delivery-send").dispatchEvent("click");
  assert.doesNotMatch(await f.page.locator("#delivery-dialog").textContent(), /private failure/);
  assert.equal(await f.page.locator("#delivery-text").textContent(), chosen.text);
  await f.page.locator("#delivery-cancel").click();
  assert.equal(f.writes().length, 0);
});

test("leaving while a file is being read fences the late text and cannot publish it", async t => {
  const f = await fixture(t, { init: () => {
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function() {
      const bytes = await original.call(this);
      await new Promise(resolve => { window.releaseCopy = resolve; });
      return bytes;
    };
  } });
  await expand(f); await choose(f);
  await f.page.waitForFunction(() => typeof window.releaseCopy === "function");
  await f.page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.releaseCopy();
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await f.session(); await f.ready();
  await f.page.locator("#load-tasks").click(); await f.readState("listed");
  await f.page.locator("#task-list button").click(); await f.readState("opened");
  await expand(f);
  assert.ok(await f.page.locator("#delivery-dialog").isHidden());
  assert.equal(await f.page.locator("#delivery-text").textContent(), "");
  assert.equal(f.writes().length, 0);
});

test("pagehide erases the preview and a denied lookup clears the private view", async t => {
  const f = await fixture(t, { lookup: (r, host) => host.respond(r, 401, invalid) });
  await expand(f); await preview(f);
  const data = await download(f);
  await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  assert.ok(await f.page.locator("#delivery-dialog").isHidden());
  assert.equal(await f.page.locator("#delivery-text").textContent(), "");
  await f.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await f.session(); await f.ready();
  await f.page.locator("#load-tasks").click(); await f.readState("listed");
  await f.page.locator("#task-list button").click(); await f.readState("opened");
  await expand(f); await choose(f, data, true);
  await f.page.locator("#task-content").waitFor({ state: "hidden" });
  assert.equal(await f.page.locator("#task-text").textContent(), "");
  assert.equal(f.writes().length, 0);
});

test("a dropped response on reused HTTP connections never creates a new application attempt", async t => {
  // A browser can replay an outstanding transport request after a stale socket is closed.
  // Count application sends separately and require every wire duplicate to be identical.
  for (const kind of ["post", "put"]) {
    let drops = 0;
    const f = await fixture(t, {
      singleRequest: false,
      init: () => {
        const send = window.fetch;
        window.applicationWrites = [];
        window.fetch = (path, init) => {
          if (init.method !== "GET") window.applicationWrites.push(init.method);
          return send(path, init);
        };
      },
      [kind]: (record, host) => {
        if (!drops++) return record.response.destroy();
        return host.respond(record, 409, conflict);
      },
    });
    const data = await deliver(f);
    const observed = await f.page.locator("#delivery-state").getAttribute("data-state");
    assert.equal(observed, drops === 1 ? "unknown" : "conflict");
    const writes = f.writes().length;
    await choose(f, data, true);
    await state(f, kind === "post" ? "unknown" : "matched");
    assert.equal(f.writes().length, writes);
    assert.deepEqual(await f.page.evaluate(() => window.applicationWrites), kind === "post" ? ["POST"] : ["POST", "PUT"]);
    assert.equal(new Set(f.posts().map(r => r.body)).size, 1);
    assert.equal(new Set(f.puts().map(r => r.body)).size, kind === "post" ? 0 : 1);
    assert.equal(f.api(lookup).length, 1);
  }
});
