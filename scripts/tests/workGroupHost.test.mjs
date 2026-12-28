import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { checkCombinedScript, embeddedScripts, staticGraph } from "./helpers/embeddedScripts.mjs";
import { identityLabels } from "../../engine/src/bin/cyanrex-platform/session_ui/groups/identity-labels.js";
import { groupLabels } from "../../engine/src/bin/cyanrex-platform/session_ui/groups/labels.js";

const host="engine/src/bin/cyanrex-platform/";
const ui=host+"session_ui/groups/";
const read=path=>readFile(new URL("../../"+path,import.meta.url),"utf8");

test("the optional real group gate is mandatory in the existing browser job and has no database or product login",async()=>{
  const ci=await read("scripts/test-platform-browser-ci.sh");
  const file="scripts/test-platform-browser-groups.sh";
  assert.equal(ci.split("\n").filter(line=>line==="bash "+file).length,1);
  const gate=await read(file);
  for (const value of ["set -euo pipefail","CYANREX_CHROMIUM_PATH:?","CYANREX_PLAYWRIGHT_MODULE:?",
    "cargo build --manifest-path engine/Cargo.toml --locked --bin cyanrex-platform",
    "node --test --test-concurrency=1","--with-draft","npm --prefix frontend run build:personal"]) assert.ok(gate.includes(value),value);
  const suites=(await readdir(new URL(".",import.meta.url))).filter(name=>/^work(?:Group|Identity).*\.browser\.mjs$/.test(name));
  assert.ok(suites.length>=5);
  for (const suite of suites) assert.equal(gate.split("scripts/tests/"+suite).length,2,suite);
  assert.doesNotMatch(gate,/DATABASE_URL|npm (?:ci|install)|--test-skip|\|\| true|--ignored|\bsudo\b/);
});

const scripts = embeddedScripts(name => read(name.startsWith("task-save/")
  ? host + "session_ui/" + name : ui + name), ["identity.js", "session.js"]);

test("group startup stays within thirteen script requests, including the shared text format", async () => {
  const graph = await staticGraph("app.js", scripts.scriptSource);
  assert.ok(graph.size <= 13, "cold scripts: " + graph.size);
  assert.ok(graph.has("task-save/taskTextHandoff.js"));
});

test("the optional group entry serves the complete module graph locally, independent of the ordinary workspace",async()=>{
  const assets=await read(host+"groups/assets.rs");
  const modules = new Map();
  for (const [, args] of assets.matchAll(/asset!\(([^)]*)\)/g)) {
    const [name, ...parts] = Array.from(args.matchAll(/"([^"]+)"/g), match => match[1]);
    assert.ok(!modules.has(name), name);
    assert.deepEqual(parts, (await scripts.scriptParts(name)).map(part =>
      part.startsWith("task-save/") ? part : "groups/" + part), name);
    modules.set(name, parts);
    if (parts.length > 1) checkCombinedScript(name, await scripts.scriptSource(name));
  }
  // A page fetched before an upgrade can still request its original script paths.
  for (const name of ["credential", "identity-labels", "identity-panel", "client", "updates", "labels"]) {
    assert.deepEqual(modules.get(name + ".js"), ["groups/" + name + ".js"]);
  }
  for (const file of await staticGraph("app.js", scripts.scriptSource)) assert.ok(modules.has(file), file);
  const names=await readdir(new URL("../../"+ui,import.meta.url));
  for (const name of names) {
    assert.ok(assets.includes("groups/"+name) || modules.get(name)?.length > 1, name);
    const text=await read(ui+name);
    assert.doesNotMatch(text,/innerHTML|document\.write|eval\(|(?:https?:)?\/\/(?:cdn\.|fonts\.)|\/auth\/login|\/platform\/v1\//);
    for (const [,dependency] of text.matchAll(/from "\.\/([^"]+\.js)"/g)) {
      assert.ok(modules.has(dependency) || modules.get(name)?.includes("groups/" + dependency), dependency);
    }
  }
  const html=await read(ui+"index.html");
  const locales=Array.from(html.matchAll(/<option value="([^"]+)"/g),m=>m[1]);
  assert.deepEqual(locales,["en","zh-CN","es","ja","ko","zh-Hant"]);
  const labels={...identityLabels,...groupLabels};
  for (const [key,values] of Object.entries(labels)) {
    assert.equal(values.length,locales.length,key);
    assert.ok(values.every(v=>typeof v==="string" && v.trim()),key);
  }
  for (const source of names) {
    const text=await read(ui+source);
    for(const [,key] of text.matchAll(/(?:\bt\("|data-label="|\bask\("|\bbutton\("|\bparagraph\(t\(")([A-Za-z]+)"/g)) {
      assert.ok(Object.hasOwn(labels,key),source+" "+key);
    }
  }
});

test("group panels have no transport, credentials or receipt store of their own",async()=>{
  for (const name of ["view","controls","discussion","lobby","members","archive","exchange"]) {
    const path=ui+name+".js";
    const source=await read(path);
    assert.doesNotMatch(source,/\b(?:fetch|localStorage|sessionStorage|indexedDB|groupClient|WebSocket|XMLHttpRequest)\b|from ["']\.\/(?:app|client|credential|session|identity)\.js/,name);
    await import(new URL("../../"+path,import.meta.url));
  }
  assert.doesNotMatch(await read(ui+"drafts.js"),/\b(?:document|window|fetch|localStorage|sessionStorage|indexedDB)\b/);
});

test("the local group instructions and both course mirrors preserve the explicit opt-in and recovery path",async()=>{
  for (const locale of ["zh-CN","en"]) {
    const path=locale+"/work-groups.md";
    const guide=await read("docs/"+path);
    for (const entry of ["node scripts/build-work-identity.mjs","out/cyanrex-work-identity.html","cyanrex-group-config.json",
      "--group-config","init-groups","groups-v1.ledger","--session-ui","http://127.0.0.1:17483/platform/",
      "cyanrex.text-handoff","test-platform-browser-groups.sh --with-draft"]) assert.ok(guide.includes(entry),entry);
    assert.ok(guide.includes(locale==="zh-CN"?"核对回执":"Check receipt"));
    assert.ok(guide.includes(locale==="zh-CN"?"明文":"plaintext"));
    const guidance=guide.split(/\n\s*\n/).find(p=>p.includes("403") && p.includes("cross-site"));
    assert.ok(guidance?.includes(locale==="zh-CN"?"地址栏":"address bar"),path+" direct navigation after a blocked link");
    for (const entry of ["README","development-order","reference-index","platform-loopback-host","testing-guide"]) {
      const topic=await read("docs/"+locale+"/"+entry+".md");
      assert.ok(topic.includes("](work-groups.md)"),entry);
    }
    assert.equal(await read("frontend/public/course/"+path),guide);
  }
});

test("operators get matching, opt-in contact examples for both ordinary group hosts", async()=>{
  let previous;
  for(const lang of ["zh-CN","en"]) {
    const guide=await read("docs/"+lang+"/work-groups.md");
    const examples=Array.from(guide.matchAll(/```json\n([^\x60]+)\n```/g),m=>JSON.parse(m[1]))
      .filter(item=>item.exchange);
    assert.equal(examples.length,2,lang);
    const [a,b]=examples.map(item=>item.exchange);
    assert.equal(a.endpoint.role,"listen");
    assert.equal(b.endpoint.role,"connect");
    assert.ok(a.endpoint.cert && a.endpoint.key && b.endpoint.ca);
    assert.equal(a.endpoint.port,b.endpoint.port);
    assert.equal(a.protocol,b.protocol);
    for(const [local,remote] of [[a,b],[b,a]]) {
      assert.equal(local.group,remote.peer_group);
      assert.equal(local.owner,remote.peer_owner);
      assert.equal(local.local_node,remote.peer_node);
      assert.equal(local.endpoint.local_ip,remote.endpoint.peer_ip);
      assert.ok(local.revision>0 && local.directory.startsWith("/") && local.endpoint.interface);
      assert.ok(local.peer_authority && local.peer_authority!==remote.peer_authority);
    }
    if(previous) assert.deepEqual(examples,previous);
    previous=examples;
    assert.ok(guide.includes("workGroupPeer.browser.mjs"));
    assert.ok(guide.includes("cyanrex-pair show"));
    assert.ok(guide.includes("TLS 1.3"));
    assert.ok(guide.includes(lang==="en"?"Other group":"跨组协作"));
  }
});
