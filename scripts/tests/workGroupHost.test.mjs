import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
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

test("the optional group entry serves the complete module graph locally, independent of the ordinary workspace",async()=>{
  const assets=await read(host+"groups/assets.rs");
  const names=await readdir(new URL("../../"+ui,import.meta.url));
  for (const name of names) {
    assert.ok(assets.includes("groups/"+name),name);
    const text=await read(ui+name);
    assert.doesNotMatch(text,/innerHTML|document\.write|eval\(|(?:https?:)?\/\/(?:cdn\.|fonts\.)|\/auth\/login|\/platform\/v1\//);
    for(const [,dependency] of text.matchAll(/from "\.\/([^"]+\.js)"/g)) assert.ok(assets.includes('"'+dependency+'"'),dependency);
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

test("the local group instructions and both course mirrors preserve the explicit opt-in and recovery path",async()=>{
  for (const locale of ["zh-CN","en"]) {
    const path=locale+"/work-groups.md";
    const guide=await read("docs/"+path);
    for (const entry of ["node scripts/build-work-identity.mjs","out/cyanrex-work-identity.html","cyanrex-group-config.json",
      "--group-config","init-groups","groups-v1.ledger","--session-ui","http://127.0.0.1:17483/platform/",
      "cyanrex.text-handoff","test-platform-browser-groups.sh --with-draft"]) assert.ok(guide.includes(entry),entry);
    assert.ok(guide.includes(locale==="zh-CN"?"核对回执":"Check receipt"));
    assert.ok(guide.includes(locale==="zh-CN"?"明文":"plaintext"));
    for (const entry of ["README","development-order","reference-index","platform-loopback-host","testing-guide"]) {
      const topic=await read("docs/"+locale+"/"+entry+".md");
      assert.ok(topic.includes("](work-groups.md)"),entry);
    }
    assert.equal(await read("frontend/public/course/"+path),guide);
  }
});
