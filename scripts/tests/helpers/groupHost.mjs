// A fresh, non-root, loopback-only platform process. Never open an operator's directory.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const program = process.env.CYANREX_TEST_GROUP_BINARY ||
  fileURLToPath(new URL("../../../engine/target/debug/cyanrex-platform",import.meta.url));
// The platform requires a capability-free process, including the inheritable set.
const guard = ["/usr/bin/setpriv", ["--no-new-privs","--inh-caps=-all","--ambient-caps=-all",program]];
const execute = promisify(execFile);
const run = (args,options) => execute(guard[0],[...guard[1],...args],options);
const childEnv = { env: { LANG:"C" }, timeout:10000, maxBuffer:2048 };

export async function freeBind() {
  const probe=createServer();
  probe.listen(0,"127.0.0.1");
  await once(probe,"listening");
  const bind="127.0.0.1:"+probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  return bind;
}

export async function groupHost(t, founder, existing, closeClients, template) {
  assert.equal(process.platform,"linux");
  assert.notEqual(process.getuid(),0);
  const bind=existing || await freeBind();
  assert.match(bind,/^127\.0\.0\.1:\d+$/);
  const directory = await mkdtemp(join(tmpdir(),"cyanrex-rooms-"));
  const path = join(directory,"host.json");
  const origin = "http://" + bind;
  const config = {schema_version:1, authority:crypto.randomUUID(), origin, founder};
  await writeFile(path,template || JSON.stringify(config),{mode:0o600,flag:"wx"});
  const status = await readFile("/proc/thread-self/status","utf8");
  const groups = status.split("\n").find(s=>s.startsWith("Groups:")).slice(7).trim();
  const args = ["--uid",String(process.getuid()),"--gid",String(process.getgid()),
    "--groups",groups ? groups.split(/\s+/).join(",") : "none","--group-config",path];
  const start = ["serve-loopback",...args,"--bind",bind,"--session-ui"];
  let child=null, exit;
  async function stop() {
    if (!child) return;
    const direct=child;
    if (direct.exitCode===null && direct.signalCode===null) direct.kill("SIGTERM");
    const timer=setTimeout(()=>direct.kill("SIGKILL"),10000);
    try {
      const [code,signal]=await exit;
      assert.equal(code,0);
      assert.equal(signal,null);
    } finally { clearTimeout(timer); child=null; }
  }
  t.after(async()=>{
    try { await closeClients?.(); }
    finally {
      try { await stop(); } finally { await rm(directory,{recursive:true,force:true}); }
    }
  });
  async function initialize() {
    await assert.rejects(run(start,childEnv),e=>e.code===1);
    const init=["init-groups",...args];
    const installed=await run(init,childEnv);
    assert.equal(installed.stdout,"platform groups initialized; no host started\n");
    assert.equal(installed.stderr,"");
    await assert.rejects(run(init,childEnv),e=>e.code===1);
    for (const invalid of [start.slice(0,-1),[...start.slice(0,-1),"--task-text-publication","--session-ui"],
      [...init,"--session-ui"],[...start,"--group-config",path]]) {
      await assert.rejects(run(invalid,childEnv),e=>e.code===64);
    }
  }
  async function launch() {
    assert.equal(child,null);
    child=spawn(guard[0],[...guard[1],...start],{env:childEnv.env,stdio:["ignore","pipe","pipe"]});
    exit=once(child,"exit");
    const timer=setTimeout(()=>child?.kill("SIGKILL"),15000);
    try {
      const ready=await Promise.race([once(child.stdout,"data").then(([s])=>s.toString()),exit.then(()=>"")]);
      assert.equal(ready,"platform loopback host ready\n");
    } finally { clearTimeout(timer); }
  }
  return { directory, path, origin, bind, initialize, launch, stop,
    async ledger(){
      const bytes=await readFile(join(directory,"groups-v1.ledger"),"utf8");
      return JSON.parse(bytes.slice(65));
    } };
}
