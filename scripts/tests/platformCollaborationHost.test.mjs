import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const read = file => readFile(new URL("../../" + file, import.meta.url), "utf8");
const browser = "engine/tests/platform_browser_collaboration/";

test("the platform browser job runs both invitation faults and the independent native collaboration gate", async () => {
  const ci = await read("scripts/test-platform-browser-ci.sh");
  for (const command of ["node --test scripts/tests/platformTaskInvitation.browser.mjs",
    "node --test scripts/tests/reviewFiles.browser.mjs", "bash scripts/test-platform-browser-collaboration.sh"]) {
    assert.equal(ci.split("\n").filter(line => line === command).length, 1, command);
  }
  const runner = await read("scripts/test-platform-browser-collaboration.sh");
  for (const flag of ["CYANREX_TEST_DATABASE_URL:?", "CYANREX_PLAYWRIGHT_MODULE:?", "CYANREX_CHROMIUM_PATH:?",
    "source scripts/lib/review-sql.sh", "run_review_sql_tests platform_browser_collaboration_tdd"]) {
    assert.ok(runner.includes(flag), flag);
  }
  const cases = [...(await read(browser + "mod.rs")).matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)]
    .map(([, name]) => "platform_browser_collaboration::" + name);
  assert.ok(cases.includes("platform_browser_collaboration::postgres_platform_collaboration_handoff_three_sessions"));
  assert.ok(cases.includes("platform_browser_collaboration::postgres_platform_collaboration_refuses_mismatched_provisioning_before_bind"));
  assert.ok(cases.includes("platform_browser_collaboration::postgres_platform_collaboration_tls_rechecks_role_on_live_requests"));
  const files = [...(await read(browser + "files.rs")).matchAll(/#\[ignore[^\n]*\]\s*async fn (\w+)\(/g)]
    .map(([, name]) => "platform_browser_collaboration::files::" + name);
  assert.ok(files.includes("platform_browser_collaboration::files::postgres_platform_files_require_pinned_stores_before_bind"));
  assert.ok(files.includes("platform_browser_collaboration::files::postgres_platform_files_handoff_and_confirm_in_three_sessions"));
  cases.push(...files);
  assert.deepEqual([...runner.matchAll(/platform_browser_collaboration::(?:files::)?\w+/g)].map(([name]) => name).sort(), cases.sort());
  assert.doesNotMatch(runner, /\|\|\s*true|\bDATABASE_URL=|initdb|pg_ctl|\bGRANT\b/);
});

test("collaboration enters through real login and verifies each stage outside the browser", async () => {
  const js = await read(browser + "collaboration.mjs");
  const rust = await read(browser + "mod.rs");
  for (const phase of ["delivered", "discussed", "reviewed", "decided", "reopened", "superseded", "accepted_new", "withdrawn", "complete"]) {
    assert.ok(js.includes('phase: "' + phase + '"'));
    assert.ok(rust.includes('browser.phase("' + phase + '")'));
  }
  for (const value of ['"#login"', '"#delivery-send"', '"#invite-confirm"', '"#confirm-revoke"', '"#message-send"',
    '"#confirm-submit"', '"#confirm-accept"', '"#check-acceptance"', 'ignoreHTTPSErrors: false', 'browser.newContext('])
    assert.ok(js.includes(value), value);
  assert.doesNotMatch(js, /\.route\(|\.fulfill\(|addCookies\(|\.addInitScript\(|waitForTimeout\(|console\.|tracing\./);
  assert.ok(rust.includes("provision::counts(") && rust.includes("storage_helpers::no_connections("));
  assert.ok(rust.includes("safe_threads(") && rust.includes('p.spawn_with("--review-config"'));
});

test("the optional local gate passes an actual third-edition download to the picker and reopens the private fourth", async () => {
  const js = await read(browser + "collaboration.mjs");
  const editions = await read(browser + "editions.mjs");
  const ci = await read("scripts/test-platform-browser-ci.sh");
  assert.equal(ci.split("\n").filter(line => line === "node --test scripts/tests/reviewThreadDates.browser.mjs").length, 1);
  assert.equal(ci.split("\n").filter(line => line === "node --test scripts/tests/reviewThreadContext.browser.mjs").length, 1);
  for (const step of ["prepareEditions(", "chooser.setFiles(", 'owner.click("#date-pairs button")',
    'reviewer.click("#dates-append")', "checkPrivateEdition()"])
    assert.ok(js.includes(step), step);
  assert.ok(js.indexOf("prepareEditions(") < js.indexOf("chooser.setFiles("));
  assert.ok(js.indexOf("checkPrivateEdition()") > js.indexOf('phase: "discussed"'));
  for (const step of ["bookmarkServer(", "browserProfile(", "fromServiceWorker()", "saveAs(", "readFile(", "thirdEdition"])
    assert.ok(editions.includes(step), step);
  assert.doesNotMatch(editions, /\.route\(|\.fulfill\(|addCookies\(|\.addInitScript\(|waitForTimeout\(|console\.|tracing\./);
});

test("one actual third message crosses restarts without carrying a reviewer's private reference", async () => {
  const page = await read(browser + "collaboration.mjs");
  const host = await read(browser + "files.rs");
  const reference = await read(browser + "reference.mjs");
  assert.match(page, /phase: "discussed".*referenceDuringReview\(.*phase\("referenced"\).*publishFiles\(/s);
  assert.equal(page.split("thread(reviewer, yun, discussion)").length - 1, 2);
  assert.equal(page.split("thread(owner, yun, discussion)").length - 1, 2);
  assert.match(page, /thread\(reviewer, yun, discussion\).*compareAfterRestart\(.*await signOut\(\).*thread\(reviewer, yun, discussion\)/s);
  assert.match(host, /phase\("discussed"\).*\[3, 5, 0, 0, 2\].*phase\("referenced"\).*\[3, 5, 0, 0, 3\].*phase\("snapshot"\)/s);
  for (const visit of ["post(owner, condition)", '"#extra-keep"', '"#extra-source:focus"', '"#dates-append"',
    '[[0, "send-message"]]', "return [question, answer, condition]"]) assert.ok(reference.includes(visit), visit);
  assert.doesNotMatch(reference, /\.route\(|\.fulfill\(|addCookies\(|\.addInitScript\(|waitForTimeout\(|console\.|tracing\./);
});

test("a failed handoff identifies the innermost known helper without disclosing error text or paths", async () => {
  const { failurePoint } = await import("../../engine/tests/platform_browser_collaboration/failure.mjs");
  const stack = [
    "Error: private detail (file:///private/localHandoff.mjs:900:17)",
    "    at async tab (file:///private/personalBrowser.mjs:71:21)",
    "    at async openDelivery (file:///private/localHandoff.mjs:47:16)",
    "    at async visit (file:///private/library.mjs:11:12)",
    "    at async run (file:///private/collaboration.mjs:388:18)",
  ];
  assert.equal(failurePoint({ stack: stack.join("\n") }), "-profile-71");
  assert.equal(failurePoint({ stack: stack.slice(2).join("\n") }), "-handoff-47");
  assert.equal(failurePoint({ stack: stack.slice(3).join("\n") }), "-library-11");
  assert.equal(failurePoint({ stack: "    at prepareEditions (file:///private/editions.mjs:41:7)\n" + stack.join("\n") }),
    "-editions-41");
  assert.equal(failurePoint({ stack: stack.at(-1) }), "-388");
  assert.equal(failurePoint({ stack: "    at referenceDuringReview (file:///private/reference.mjs:28:12)" }), "-reference-28");
  assert.equal(failurePoint({ stack: "    at file:///tmp/files.mjs:316:20" }), "-316");
  for (const value of [undefined, null, {}, { stack: 7 }, { stack: stack[0] },
    { stack: "    at file:///tmp/secret.mjs:33:22" }, { stack: "    at file:///tmp/files.mjs:12345:6" }]) {
    assert.equal(failurePoint(value), "");
  }
});

test("a terminal reply waits for profile cleanup and preserves the original failure", async () => {
  const { runToCleanup } = await import("../../engine/tests/platform_browser_collaboration/failure.mjs");
  for (const failRun of [false, true]) {
    for (const failCleanup of [false, true]) {
      const events = [];
      const failure = await runToCleanup({
        stage: () => "offline-import",
        async run() {
          events.push("run");
          if (failRun) throw { name: "TimeoutError", stack: "    at visit (file:///private/library.mjs:11:14)" };
        },
        async cleanup() {
          await new Promise(resolve => setImmediate(resolve));
          events.push("cleanup");
          if (failCleanup) throw new Error("private path");
        },
      });
      assert.deepEqual(events, ["run", "cleanup"]);
      assert.deepEqual(failure, failRun
        ? { phase: "failure", stage: "offline-import-library-11", check: "browser-wait-timeout" }
        : failCleanup ? { phase: "failure", stage: "cleanup", check: "fixture-assertion" } : null);
    }
  }
});

test("both host guides route operators and collaborators to the opt-in path", async () => {
  for (const locale of ["en", "zh-CN"]) {
    const guide = await read("docs/" + locale + "/platform-loopback-host.md");
    const workflow = await read("docs/" + locale + "/review-http.md");
    for (const value of ["--review-config /absolute/private/reviews.json", "workspace_config",
      "session_binding", "thread_oids", "test-platform-browser-collaboration.sh", "review-http.md"])
      assert.ok(guide.includes(value), locale + " host " + value);
    for (const value of ["--review-config", "platform-loopback-host.md", "/platform/reviews/receipt",
      "/platform/v1/reviews/audience", "owner_id", "reviewer_id"])
      assert.ok(workflow.includes(value), locale + " workflow " + value);
  }
});

test("file handoff runs through a fresh browser sign-in, checkpoint recovery and the combined offline profile",async()=>{
  const page=await read(browser+"collaboration.mjs");
  const files=await read(browser+"files.mjs");
  const host=await read(browser+"files.rs");
  for(const name of ["snapshot","private","small_granted","received","small_revoked","resumed","streamed","recovered","empty_received"]) {
    assert.ok(files.includes('phase("'+name+'")'),name);
    assert.ok(host.includes('browser.phase("'+name+'")'),name);
  }
  assert.ok(page.includes("launchPersistentContext") && page.includes('phase("checkpoint")'));
  assert.equal(host.split('browser.phase("reauthorize")').length-1,2);
  assert.doesNotMatch(files,/\.route\(|\.fulfill\(|addCookies\(|\.addInitScript\(|waitForTimeout\(|console\.|tracing\./);
  const runner=await read("scripts/test-platform-browser-library.sh");
  for(const command of ["npm --prefix frontend run build:personal",
    "CYANREX_TEST_LOCAL_HANDOFF=1 bash scripts/test-platform-browser-collaboration.sh"])
    assert.ok(runner.includes(command),command);
  assert.ok(page.includes("CYANREX_TEST_LOCAL_HANDOFF"));
  const library=await read(browser+"library.mjs");
  for(const name of ["received.cyanrex","received.bin","exportSelection","openDelivery"])
    assert.ok(library.includes(name),name);
});

test("the opt-in GiB test adds real blocks and independent local verification to the standard browser flow",async()=>{
  const rust=await read(browser+"files.rs");
  const js=await read(browser+"files.mjs");
  for (const token of ["CYANREX_TEST_GIB_HANDOFF","scale_uploaded","scale_received","scale_verified"])
    assert.ok(rust.includes(token),token);
  assert.ok(js.includes('import("./fileScale.mjs")'));
  const scale=await read(browser+"fileScale.mjs");
  for (const token of ["256","crypto.subtle.digest","file.slice(","#files-confirm","#pick-destination"])
    assert.ok(scale.includes(token),token);
  assert.doesNotMatch(scale,/\.route\(|\.fulfill\(|addCookies\(|\.addInitScript\(|waitForTimeout\(|console\.|tracing\.|file\.arrayBuffer\(/);
});

test("the opt-in boundary sample crosses 32-bit byte offsets with one short final block",async()=>{
  const {scalePlan} = await import("../../engine/tests/platform_browser_collaboration/fileScale.mjs");
  const gib = 1024**3;
  for (const size of [1,4]) {
    const available = 5*size*gib;
    const plan = scalePlan(size,available);
    assert.equal(plan.length,size*gib+19);
    assert.equal(plan.blocks,size*256);
    assert.equal(plan.blocks*4*1024**2,plan.length-19);
    assert.throws(()=>scalePlan(size,available-1));
  }
  for (const invalid of [0,-1,2,3,4.5,20,true,"4",NaN]) {
    assert.throws(()=>scalePlan(invalid,128*gib));
  }
});

test("bilingual file setup examples follow the installed store table order and keep all pins distinct",async()=>{
  const stores=["uploads","journal","publications","publishers","recipients"];
  const examples=[];
  for (const language of ["zh-CN","en"]) {
    const doc=await read("docs/"+language+"/conversation-files.md");
    const value=JSON.parse(doc.split("```json\n")[1].split("\n```")[0]);
    examples.push(value);
    assert.equal(value.max_chunks,16384);
    assert.equal(value.max_bytes,64*1024**3);
    const ids=[value.thread_oid];
    for(const [i,name] of stores.entries()) {
      const line=doc.split("\n").find(line=>line.startsWith("| `"+name+"` |"));
      const schema="00"+(18+i);
      const path=line?.match(/\(\.\.\/\.\.\/(engine\/migrations\/\d{4}_collaboration_file_\w+\.sql)\)/)?.[1];
      assert.ok(path?.startsWith("engine/migrations/"+schema+"_"),language+" "+name);
      const names=Array.from((await read(path)).matchAll(/^CREATE TABLE collaboration_file_(\w+)/gm),m=>m[1]);
      assert.equal(names.length,value[name].relation_oids.length);
      assert.equal(line.split("|")[3].trim(),names.map(n=>"`"+n+"`").join(", "));
      ids.push(value[name].namespace_oid,...value[name].relation_oids);
    }
    assert.equal(new Set(ids).size,ids.length);
    assert.equal(new Set(stores.map(key=>value[key].installation_id)).size,stores.length);
  }
  assert.deepEqual(examples[0],examples[1]);
});

test("only the opt-in GiB collaboration gate optimizes file digests and preserves every test", async t => {
  const bin = await mkdtemp(join(tmpdir(), "review-runner-"));
  t.after(() => rm(bin, { recursive: true, force: true }));
  const calls = join(bin, "calls");
  await writeFile(join(bin, "cargo"), `#!/bin/bash
printf '%s\\n' "$*" >> "$CALLS"
if [[ "$*" == *--list ]]; then printf 'sample: test\\n'; fi
`, { mode: 0o700 });
  for (const [target, flag, optimize] of [
    ["platform_browser_collaboration_tdd", "", false],
    ["platform_review_browser_tdd", "1", false],
    ["platform_browser_collaboration_tdd", "1", true],
    ["platform_browser_collaboration_tdd", "4", true],
    ["platform_review_browser_tdd", "4", false],
  ]) {
    await writeFile(calls, "");
    execFileSync("bash", ["-euc", 'source scripts/lib/review-sql.sh; run_review_sql_tests "$1" sample',
      "review-sql", target], {
      cwd: new URL("../../", import.meta.url),
      env: { PATH: bin + ":/usr/bin:/bin", CALLS: calls, CYANREX_TEST_GIB_HANDOFF: flag },
      timeout: 10000,
    });
    const cmd = "test --manifest-path engine/Cargo.toml --locked --test " + target
      + (optimize ? " --config profile.test.package.sha2.opt-level=3" : "");
    assert.deepEqual((await readFile(calls, "utf8")).trim().split("\n"),
      [cmd + " -- --ignored --list", cmd + " sample -- --ignored --exact --nocapture"]);
  }
});
