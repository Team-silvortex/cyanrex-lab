import assert from "node:assert/strict";
import { access, chmod, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkTextModel } from "../check-text-model.mjs";

// Exercise the complete CLI file exchange offline. Never use a live provider in the default gate.
const target = { model: "llama3.2:3b", destination: "http://127.0.0.1:11434/v1/responses",
  protocol: "openai_responses", keyed: false };
const reminder = "Discussion at 14:30 in ORCHID-27.";
const deadline = "Agreed: 03 June\nProposed: 06 June\nPending: editor signature";
const build = "fixtureBuild";

function fixture({ answer = reminder, plan = {}, patch = {}, failOnSend = false } = {}) {
  const state = { previews: 0, sends: 0, ids: [], requests: [], outputs: [] };
  state.host = async args => {
    const get = key => args[args.indexOf(key) + 1];
    const input = get("--request");
    const job = JSON.parse(await readFile(input, "utf8"));
    assert.equal(job.format, "cyanrex.text-request");
    assert.match(job.id, /^[0-9a-f]{32}$/);
    assert.equal((await stat(input)).mode & 0o077, 0);
    assert.deepEqual(Object.keys(job).sort(), ["format", "id", "instruction", "text", "version"]);
    if (!args.includes("--send-to")) {
      state.previews++;
      state.requests.push(input);
      state.ids.push(job.id);
      assert.deepEqual(args, ["--profile", get("--profile"), "--request", input]);
      return JSON.stringify({ ...target, ...plan });
    }
    state.sends++;
    assert.equal(job.id, state.ids.at(-1));
    assert.equal(input, state.requests.at(-1));
    assert.equal(get("--send-to"), plan.destination ?? target.destination);
    assert.equal(get("--model"), target.model);
    assert.ok(!args.includes("--key-env"));
    const output = get("--output");
    state.outputs.push(output);
    if (failOnSend) throw Error("example-private-host-error");
    await writeFile(output, JSON.stringify({ format: "cyanrex.text-result", version: 1,
      id: job.id, text: answer, ...patch }), { flag: "wx" });
    return "text-result-saved\n";
  };
  return state;
}

test("preview and invalid flags never request inference or launch a browser", async () => {
  const f = fixture();
  const preview = await checkTextModel([], f);
  assert.equal(preview.status, "preview");
  assert.equal(preview.destination, target.destination);
  assert.doesNotMatch(JSON.stringify(preview), /ORCHID|14:30/);
  for (const args of [["--live", "--live"], ["--editor"], ["--live", "--key-env", "SECRET"],
    ["chat", "messages", "--live"], ["responses", "responses"], ["--live", "custom"], ["--live", "constructor"],
    ["--live", "--send-to", "elsewhere"], ["--live", "/private/source"], ["reminder", "deadline"]]) {
    assert.equal((await checkTextModel(args, f)).reason, "usage");
  }
  assert.equal(f.previews, 1);
  assert.equal(f.sends, 0);
  await assert.rejects(access(f.requests[0]), { code: "ENOENT" });
});

test("local protocols are explicit and never fall back to another protocol", async () => {
  for (const [name, protocol, path] of [["responses", "openai_responses", "/responses"],
    ["chat", "openai_chat_completions", "/chat/completions"], ["messages", "anthropic_messages", "/messages"]]) {
    const base = "http://127.0.0.1:11434/v1";
    const f = fixture({ plan: { protocol, destination: base + path } });
    let pinned;
    const result = await checkTextModel([name, "--live"], {
      host: async args => {
        const profile = JSON.parse(await readFile(args[args.indexOf("--profile") + 1], "utf8"));
        assert.equal(profile.credential_ref, null);
        assert.equal(profile.enabled, true);
        assert.equal(profile.base_url, base);
        assert.equal(profile.model, target.model);
        assert.equal(profile.protocol, protocol);
        if (pinned) assert.deepEqual(profile, pinned);
        pinned = profile;
        return f.host(args);
      },
    });
    assert.equal(result.status, "pass", name);
    assert.equal(result.protocol, protocol);
    assert.equal(f.sends, 1);
  }
});

test("an intentional room-only extract omits the time and requests the review hint", async () => {
  const f = fixture({ answer: "ORCHID-27" });
  f.editor = async (sample, exchange) => {
    assert.match(sample.text, /14:30/);
    const reviewed = await exchange({ ...sample, format: "cyanrex.text-request", version: 1, id: "f".repeat(32) });
    assert.equal(reviewed.expectNumberHint, true);
    assert.equal(reviewed.matches, true);
    return { build, review: "reopened" };
  };
  const result = await checkTextModel(["room", "--live", "--editor"], f);
  assert.equal(result.status, "pass");
  assert.equal(result.build, build);
  assert.equal(f.sends, 1);
  const extra = await checkTextModel(["room", "--live"], fixture());
  assert.equal(extra.reason, "sample-mismatch");
});

test("--revise requires both --editor and --live and cannot be repeated", async () => {
  const f = fixture();
  let opened = 0;
  f.editor = () => { opened++; };
  for (const flags of [[], ["--editor"], ["--live"], ["--editor", "--live", "--revise"]]) {
    const report = await checkTextModel(["--revise", ...flags], f);
    assert.deepEqual(report, { status: "fail", reason: "usage", attempts: 0 });
  }
  assert.deepEqual([opened, f.previews, f.sends], [0, 0, 0]);
});

test("only an explicit revision with matching editor evidence can pass as a revision", async () => {
  for (const mode of ["append", "revise", "missing-proof", "mismatch"]) {
    const revise = mode !== "append";
    const f = fixture({ answer: mode === "mismatch" ? "private" : "ORCHID-27" });
    f.editor = async (sample, exchange, options) => {
      assert.equal(options?.revise ?? false, revise);
      const result = await exchange({ ...sample, format: "cyanrex.text-request", version: 1, id: "d".repeat(32) });
      assert.equal(result.expectNumberHint, true);
      return { build, review: result.matches ? "reopened" : "canceled",
        ...(revise && mode !== "missing-proof" ? { revise: true } : {}), details: "private" };
    };
    const report = await checkTextModel(["room", "--editor", "--live", ...(revise ? ["--revise"] : [])], f);
    const failure = { "missing-proof": "editor-review", mismatch: "sample-mismatch" }[mode];
    assert.equal(report.status, failure ? "fail" : "pass", mode);
    assert.equal(report.reason, failure, mode);
    assert.equal(report.revise, revise ? true : undefined);
    assert.deepEqual([f.previews, f.sends, report.attempts], [1, 1, 1]);
    assert.doesNotMatch(JSON.stringify(report), /private|ORCHID|14:30|\.json|[0-9a-f]{32}/);
  }
});

test("a revision needs a verified Lese action and exactly one edit of the original body", async () => {
  const { readRevision } = await import("../lib/text-model-editor.mjs");
  const receipt = { task: "revise_text", status: "verified", effects: 1 };
  const original = { id: "minutes", revision: 3, filename: "minutes.txt", text: "original" };
  const other = { id: "other", text: "unchanged" };
  const draft = { title: "private", payload: [original, other] };
  const updated = { ...original, revision: 4, text: reminder };
  const saved = { ...draft, payload: [updated, other] };
  const read = (report, exported) => {
    let verified = false;
    const page = {
      locator(selector) {
        assert.equal(selector, '[data-testid="lese-body-status"][data-state="verified"]');
        return { waitFor() { verified = true; } };
      },
      getByTestId(id) {
        assert.equal(id, "lese-body-report");
        assert.ok(verified);
        return { textContent: () => JSON.stringify(report) };
      },
    };
    return readRevision({ page, current: item => assert.deepEqual(item, updated), export: () => exported }, draft, reminder);
  };
  assert.deepEqual(await read(receipt, saved), saved);
  for (const patch of [{ task: "append_text" }, { status: "running" }, { effects: 0 }, { effects: -1 },
    { effects: "1" }, { effects: 1.5 }, { effects: undefined }, { extra: "unexpected" }]) {
    await assert.rejects(read({ ...receipt, ...patch }, saved));
  }
  for (const change of [{ id: "new" }, { revision: 3 }, { revision: 5 }, { text: "different" }, { filename: "other" }]) {
    await assert.rejects(read(receipt, { ...saved, payload: [{ ...updated, ...change }, other] }));
  }
  for (const invalid of [draft, { ...saved, title: "different" }, { ...saved, payload: [updated, other, original] },
    { ...saved, payload: [updated, { ...other, text: "changed" }] }]) {
    await assert.rejects(read(receipt, invalid));
  }
});

test("the editor cancels a mismatched sample while the model check stays failed", async () => {
  const f = fixture({ answer: deadline.replace("editor signature", "private") });
  let reviews = 0;
  f.editor = async (sample, exchange) => {
    const result = await exchange({ ...sample, format: "cyanrex.text-request", version: 1, id: "f".repeat(32) });
    assert.equal(result.matches, false);
    reviews++;
    return { build, review: "canceled" };
  };
  const result = await checkTextModel(["deadline", "--editor", "--live"], f);
  assert.equal(reviews, 1);
  assert.equal(result.status, "fail");
  assert.equal(result.reason, "sample-mismatch");
  assert.equal(result.review, "canceled");
  assert.equal(f.sends, 1);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test("a missing or failed UI readback cannot turn a successful host reply into an editor pass", async () => {
  for (const reply of [undefined, { build, review: "canceled" }, { review: "reopened" },
    { build: "path/private.txt", review: "reopened" }, { build, review: "private-error" }]) {
    const f = fixture();
    f.editor = async (sample, exchange) => {
      await exchange({ ...sample, format: "cyanrex.text-request", version: 1, id: "f".repeat(32) });
      return reply;
    };
    const report = await checkTextModel(["--live", "--editor"], f);
    assert.equal(report.status, "fail");
    assert.equal(report.reason, "editor-review");
    assert.equal(f.sends, 1);
    assert.doesNotMatch(JSON.stringify(report), /private/);
  }
});

test("each explicit iteration previews then submits one new request, without printing the body", async () => {
  const f = fixture();
  for (let i = 0; i < 2; i++) {
    const report = await checkTextModel(["reminder", "--live"], f);
    assert.equal(report.status, "pass");
    assert.deepEqual(report.checks, { time: true, room: true, numbers: true, compact: true, latin: true });
    assert.equal(report.attempts, 1);
    assert.doesNotMatch(JSON.stringify(report), /ORCHID|14:30|\.json|[0-9a-f]{32}/);
  }
  assert.equal(f.previews, 2);
  assert.equal(f.sends, 2);
  assert.notEqual(f.ids[0], f.ids[1]);
  for (const path of [...f.requests, ...f.outputs]) await assert.rejects(access(path), { code: "ENOENT" });
});

test("two correct fields alone are not a reminder in either language", async () => {
  for (const name of ["reminder", "reminder-zh"]) {
    for (const answer of ["14:30 · ORCHID-27", "ORCHID-27 14:30", "14:30 | ORCHID-27!"]) {
      const report = await checkTextModel([name, "--live"], fixture({ answer }));
      assert.equal(report.reason, "sample-mismatch");
      assert.equal(report.checks.time && report.checks.room && report.checks.numbers, true);
    }
  }
});

test("a Chinese reminder can place the exact room code next to Han text, but needs Chinese text", async () => {
  const ok = await checkTextModel(["reminder-zh", "--live"], fixture({ answer: "请于14:30在ORCHID-27开会。" }));
  assert.equal(ok.status, "pass");
  assert.equal(ok.checks.han, true);
  const wrong = await checkTextModel(["reminder-zh", "--live"], fixture());
  assert.equal(wrong.reason, "sample-mismatch");
  assert.equal(wrong.checks.han, false);
});

test("a room suffix or prefix joined by a slash is not the exact requested identifier", async () => {
  for (const room of ["ORCHID-27/B", "ORCHID-27／B", "A/ORCHID-27", "A／ORCHID-27"]) {
    const f = fixture({ answer: "Please meet at 14:30 in " + room + "." });
    const result = await checkTextModel(["--live"], f);
    assert.equal(result.checks.room, false);
    assert.equal(result.reason, "sample-mismatch");
  }
});

test("a Chinese double dash may separate the time and room without changing either field", async () => {
  const f = fixture({ answer: "会议提醒：14:30——ORCHID-27。" });
  const result = await checkTextModel(["reminder-zh", "--live"], f);
  assert.equal(result.checks.room, true);
  assert.equal(result.status, "pass");
  for (const text of ["ANNEX——ORCHID-27", "ORCHID-27——B"]) {
    const joined = await checkTextModel(["reminder-zh", "--live"], fixture({ answer: "会议提醒：14:30在" + text + "。" }));
    assert.equal(joined.checks.room, false);
  }
});

test("a source echo or a multi-line response does not satisfy a compact reminder", async () => {
  for (const answer of ["We will hold the discussion in ORCHID-27. The discussion starts at 14:30.",
    reminder + "\nDone.", reminder + " very".repeat(50)]) {
    const report = await checkTextModel(["--live"], fixture({ answer }));
    assert.equal(report.reason, "sample-mismatch");
    assert.equal(report.checks.compact, false);
  }
});

test("a missing proposal is distinguishable from formatting or approval errors without echoing text", async () => {
  const result = await checkTextModel(["deadline", "--live"],
    fixture({ answer: deadline.replace("06 June", "private comment") }));
  assert.equal(result.reason, "sample-mismatch");
  assert.deepEqual(result.checks, { agreed: true, proposed: false, pending: true, layout: true });
  assert.doesNotMatch(JSON.stringify(result), /private comment|June|signature/);
});

test("a different target, model, protocol or keyed profile stops at preview", async () => {
  for (const plan of [{ destination: "https://example.invalid" }, { model: "other" },
    { protocol: "custom" }, { keyed: true }, { keyed: undefined }]) {
    const f = fixture({ plan });
    assert.equal((await checkTextModel(["--live"], f)).reason, "profile-mismatch");
    assert.equal(f.sends, 0);
  }
});

test("a failed local host identifies only exact, safe CLI error codes", async () => {
  for (const stderr of ["http-404\n", "http-503\r\n", "bad-response", "transport-failed\n", "canceled\n",
    "http-200", "transport-failed: private", "private\nhttp-503", "http-404\nprivate", "bad-response\n\n", {}]) {
    const result = await checkTextModel(["--live"], {
      async host(args) {
        if (!args.includes("--send-to")) return JSON.stringify(target);
        throw Object.assign(Error("private"), { stderr, stdout: "private" });
      },
    });
    assert.equal(result.reason, "host-submission");
    assert.equal(result.attempts, 1);
    const safe = ["http-404\n", "http-503\r\n", "bad-response", "transport-failed\n", "canceled\n"];
    assert.equal(result.hostError, safe.includes(stderr) ? stderr.trim() : undefined);
    assert.doesNotMatch(JSON.stringify(result), /private|http-200/);
  }
});

test("only the fixed synthetic request from the editor may reach the host, once", async () => {
  const job = { format: "cyanrex.text-request", version: 1, id: "9".repeat(32) };
  for (const change of [{ text: "private body" }, { instruction: "other" }, { title: "private" }, { id: "?" }]) {
    const f = fixture();
    f.editor = (sample, exchange) => exchange({ ...job, ...sample, ...change });
    assert.equal((await checkTextModel(["--editor", "--live"], f)).reason, "request-mismatch");
    assert.equal(f.sends, 0);
  }
  const f = fixture();
  f.editor = async (sample, exchange) => {
    const request = { ...job, ...sample };
    const reply = await exchange(request);
    assert.equal(reply.text, reminder);
    assert.equal(JSON.parse(await readFile(reply.path, "utf8")).id, job.id);
    await exchange(request);
  };
  assert.equal((await checkTextModel(["--editor", "--live"], f)).reason, "duplicate-attempt");
  assert.equal(f.sends, 1);
});

test("unconfirmed, malformed, unrelated or incomplete results fail without retry or disclosure", async () => {
  for (const options of [{ failOnSend: true }, { patch: { id: "unrelated" } },
    { patch: { title: "private" } }, { patch: { version: 2 } }, { answer: "" },
    { answer: "ORCHID-27 at 114:30" }, { answer: "14:30 ORCHID-270" },
    { answer: "14:30 ORCHID-27-B" }, { answer: "14:30 ANNEX-ORCHID-27" },
    { answer: "14:30 in ORCHID-27–B." }, { answer: "14:30 in ANNEX‑ORCHID-27" },
    { answer: "14:30 ORCHID-27－B" }, { answer: "14:30 in ORCHID-27−B." },
    { answer: "14:30 ORCHID-27 on 9 September" }]) {
    const f = fixture(options);
    const result = await checkTextModel(["--live"], f);
    assert.equal(result.status, "fail");
    assert.equal(f.sends, 1);
    assert.doesNotMatch(JSON.stringify(result), /private|ORCHID|14:30|unrelated/);
    await assert.rejects(access(f.outputs[0]), { code: "ENOENT" });
  }
});

test("the deadline sample keeps the agreed and proposed dates separate and the signature pending", async () => {
  for (const answer of [deadline, deadline.replaceAll("\n", "\r\n"),
    "Agreed: 03 June\nPending: editor signature", deadline.replace("06 June", "03 June"),
    deadline.replace("03 June", "06 June"), deadline.replace("Pending", "Received"),
    deadline.replace("editor signature", "no signature"), deadline + "\nConfirmed."]) {
    const result = await checkTextModel(["deadline", "--live"], fixture({ answer }));
    assert.equal(result.status, answer.replaceAll("\r", "") === deadline ? "pass" : "fail");
  }
});

const official = { model: "gpt-5.4-mini", destination: "https://api.openai.com/v1/responses",
  protocol: "openai_responses", keyed: true };
const keySymbol = "OPENAI_API_KEY";
const standIn = ["sk", "synthetic", "test", "only", "no", "account"].join("-");

test("the OpenAI preview is explicit, unkeyed in transit and never reads a secret", async () => {
  const f = fixture({ plan: official });
  let reads = 0;
  f.projectKey = () => { reads++; return standIn; };
  const preview = await checkTextModel(["--openai"], f);
  assert.equal(preview.status, "preview");
  assert.equal(preview.model, official.model);
  assert.equal(preview.destination, official.destination);
  assert.equal(preview.attempts, 0);
  for (const flags of [["messages"], ["--openai"], ["--key-env", "OTHER"], ["--model", "other"],
    ["--key-file", "somewhere"], ["--send-to", "elsewhere"], ["responses", "chat"]]) {
    const report = await checkTextModel(["--openai", "--live", ...flags], f);
    assert.equal(report.reason, "usage");
    assert.equal(report.attempts, 0);
  }
  assert.deepEqual([f.previews, f.sends, reads], [1, 0, 0]);
});

test("the two OpenAI formats pass only the fixed reference and a host-only environment after preview", async () => {
  for (const [name, plan] of [["responses", official], ["chat", { ...official, protocol: "openai_chat_completions",
    destination: "https://api.openai.com/v1/chat/completions" }]]) {
    const steps = [];
    let expectedRequest;
    const report = await checkTextModel(["--live", "--openai", name, "--editor"], {
      projectKey() { steps.push("key"); return standIn; },
      async editor(sample, exchange) {
        assert.ok(!JSON.stringify(sample).includes(standIn));
        const reply = await exchange({ ...sample, format: "cyanrex.text-request", version: 1, id: "c".repeat(32) });
        assert.equal(reply.text, reminder);
        assert.ok(!JSON.stringify(reply).includes(standIn));
        return { review: "reopened", build };
      },
      async host(args, env = {}) {
        const get = k => args[args.indexOf(k) + 1];
        const profile = JSON.parse(await readFile(get("--profile"), "utf8"));
        const input = JSON.parse(await readFile(get("--request"), "utf8"));
        assert.equal(profile.credential_ref, keySymbol);
        assert.equal(profile.protocol, plan.protocol);
        assert.equal(profile.base_url, "https://api.openai.com/v1");
        assert.equal(profile.model, plan.model);
        assert.ok(!JSON.stringify({ args, profile, input }).includes(standIn));
        if (!args.includes("--send-to")) {
          steps.push("preview");
          assert.deepEqual(env, {});
          assert.ok(!args.includes("--key-env"));
          expectedRequest = input;
          return JSON.stringify(plan);
        }
        steps.push("send");
        assert.deepEqual(input, expectedRequest);
        assert.deepEqual(Object.keys(env), [keySymbol]);
        assert.ok(env[keySymbol] === standIn);
        assert.equal(get("--send-to"), plan.destination);
        assert.equal(get("--model"), plan.model);
        assert.equal(get("--key-env"), keySymbol);
        await writeFile(get("--output"), JSON.stringify({ format: "cyanrex.text-result",
          version: 1, id: input.id, text: reminder }), { flag: "wx" });
        return "text-result-saved";
      },
    });
    assert.equal(report.status, "pass");
    assert.equal(report.attempts, 1);
    assert.deepEqual(steps, ["preview", "key", "send"]);
    assert.ok(!JSON.stringify(report).includes(standIn));
  }
});

test("local sends and drifted official previews never resolve credentials", async () => {
  let reads = 0;
  const projectKey = () => { reads++; return standIn; };
  const local = fixture();
  const fast = await checkTextModel(["--live"], { projectKey, host: (args, env = {}) => {
    assert.deepEqual(env, {});
    return local.host(args);
  } });
  assert.equal(fast.status, "pass");
  for (const patch of [{ keyed: false }, { protocol: "anthropic_messages" }, { model: "other" },
    { destination: "https://example.invalid/v1/responses" }, { destination: target.destination }]) {
    const f = fixture({ plan: { ...official, ...patch } });
    const report = await checkTextModel(["--openai", "--live"], { ...f, projectKey });
    assert.equal(report.reason, "profile-mismatch");
    assert.equal(report.attempts, 0);
    assert.equal(f.sends, 0);
  }
  assert.equal(reads, 0);
});

test("missing credentials and paid failures do not disclose, retry or fall back", async () => {
  for (const key of [undefined, "", "fake\nheader", standIn]) {
    let sends = 0;
    const report = await checkTextModel(["--openai", "--live"], {
      projectKey() { if (key === undefined) throw Error("private"); return key; },
      async host(args) {
        if (!args.includes("--send-to")) return JSON.stringify(official);
        sends++;
        throw Object.assign(Error("private"), { stderr: "http-429\n", stdout: standIn });
      },
    });
    assert.equal(report.reason, key === standIn ? "host-submission" : "key-unavailable");
    assert.equal(sends, key === standIn ? 1 : 0);
    assert.equal(report.attempts, sends);
    assert.equal(report.hostError, sends ? "http-429" : undefined);
    assert.ok(!JSON.stringify(report).includes(standIn));
    assert.doesNotMatch(JSON.stringify(report), /private|fake|header/);
  }
});

test("the optional project key comes from one private regular file and never loads unrelated settings", async t => {
  const { readProjectKey } = await import("../lib/text-model-key.mjs");
  const dir = await mkdtemp(join(tmpdir(), "cyanrex-key-fixture-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, ".env.local");
  const write = body => writeFile(file, body, { mode: 0o600 });
  await assert.rejects(readProjectKey(file));
  await write('CYANREX_UNUSED_SENTINEL=never-loaded\nOPENAI_API_KEY="' + standIn + '"\n');
  assert.ok(await readProjectKey(file) === standIn);
  assert.equal(process.env.CYANREX_UNUSED_SENTINEL, undefined);
  if (process.platform !== "win32") {
    await chmod(file, 0o644);
    await assert.rejects(readProjectKey(file));
    await chmod(file, 0o600);
    await symlink(file, join(dir, "link"));
    await assert.rejects(readProjectKey(join(dir, "link")));
  }
  for (const body of ["", "OTHER=unused", "OPENAI_API_KEY=", "OPENAI_API_KEY=" + standIn + "\nOPENAI_API_KEY=other",
    "OPENAI_API_KEY=" + "x".repeat(140000)]) {
    await write(body);
    await assert.rejects(readProjectKey(file));
  }
});

const readingInput = "1. 时间.txt\n读书会在 14:30 开始。\n\n2. 场地.txt\n房间编号是 ORCHID-27。\n\n手写补充：请带纸质书。";
const readingAnswer = "14:30 | ORCHID-27 | 纸质书";

test("reading-zh requires the fixed two-source assembly including the manual addition, never the other item", async () => {
  for (const variant of ["append", "revise", "extra", "missing", "stale", "no-proof", "bad-answer"]) {
    const f = fixture({ answer: variant === "bad-answer" ? "14:30 | ORCHID-27 | 电子书" : readingAnswer });
    const revise = variant !== "append";
    f.editor = async (sample, exchange, options) => {
      assert.equal(options.assemble, true);
      assert.equal(options.revise, revise);
      assert.equal(sample.text, readingInput);
      assert.doesNotMatch(sample.instruction, /14:30|ORCHID|纸质书/);
      const job = { ...sample, format: "cyanrex.text-request", version: 1, id: "0".repeat(32) };
      if (variant === "extra") job.text += "\nnot part of this request";
      if (variant === "missing") job.text = job.text.split("\n\n手写")[0];
      if (variant === "stale") job.text = job.text.replace("14:30", "15:30");
      const reply = await exchange(job);
      assert.equal(reply.expectNumberHint, true);
      return { build, review: reply.matches ? "reopened" : "canceled", assembled: variant !== "no-proof",
        revise, body: "sensitive mock" };
    };
    const refused = ["extra", "missing", "stale"].includes(variant);
    const report = await checkTextModel(["reading-zh", "--live", "--editor", ...(revise ? ["--revise"] : [])], f);
    const failure = refused ? "request-mismatch" : { "no-proof": "editor-review", "bad-answer": "sample-mismatch" }[variant];
    assert.equal(report.status, failure ? "fail" : "pass", variant);
    assert.equal(report.reason, failure, variant);
    assert.equal(report.assembled, refused || variant === "no-proof" ? undefined : true);
    assert.equal(report.attempts, refused ? 0 : 1);
    assert.equal(f.sends, report.attempts);
    assert.equal(f.previews, report.attempts);
    assert.doesNotMatch(JSON.stringify(report), /ORCHID|14:30|纸质|手写|private|sensitive|\.txt|[0-9a-f]{32}/);
  }
});

test("reading-zh preview never reads the key and an isolated host sample carries no browser evidence", async () => {
  const f = fixture({ plan: official });
  f.projectKey = () => assert.fail("preview does not need a credential");
  const report = await checkTextModel(["reading-zh", "--openai"], f);
  assert.equal(report.status, "preview");
  assert.equal(f.sends, 0);
  assert.equal(report.assembled, undefined);
  const local = await checkTextModel(["reading-zh", "--live"], fixture({ answer: readingAnswer }));
  assert.equal(local.status, "pass");
  assert.equal(local.assembled, undefined);
});

test("the assembled revision checks the selected target even when it is the last item", async () => {
  const { readRevision } = await import("../lib/text-model-editor.mjs");
  const first = { id: "a", text: "same", revision: 2 }, last = { ...first, id: "z" };
  const expected = { ...last, revision: 3, text: readingAnswer };
  const before = { title: "private", payload: [first, last] };
  const page = {
    locator: () => ({ waitFor() {} }),
    getByTestId: () => ({ textContent: () => JSON.stringify({ task: "revise_text", status: "verified", effects: 6 }) }),
  };
  const read = (payload, id) => readRevision({ page, current: item => assert.deepEqual(item, expected),
    export: () => ({ ...before, payload }) }, before, readingAnswer, id);
  assert.deepEqual((await read([first, expected], last.id)).payload, [first, expected]);
  await assert.rejects(read([first, expected], "gone"));
  await assert.rejects(read([{ ...expected, id: "a" }, last], last.id));
  await assert.rejects(read([{ ...first, text: "changed" }, expected], last.id));
});
