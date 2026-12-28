// Disposable FD05 pair for the ordinary group pages. No real peer or trust
// store is used. Only the two synthetic operators exchange comparison codes.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createServer } from "node:net";

const execute = promisify(execFile);
const bin = process.env.CYANREX_TEST_GROUP_BINARY ?
  dirname(process.env.CYANREX_TEST_GROUP_BINARY) : fileURLToPath(new URL("../../../engine/target/debug/",import.meta.url));
const env = { LANG:"C" };
const opts = { env, timeout:12000, maxBuffer:65536 };
const secure = ["/usr/bin/setpriv", "--no-new-privs", "--inh-caps=-all", "--ambient-caps=-all"];

async function material(root) {
  const run = args => execute("/usr/bin/openssl", args.split(" "),{...opts,cwd:root});
  const key = "-new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes";
  await run("req "+key+" -x509 -days 1 -subj /CN=GroupFixtureCA -addext basicConstraints=critical,CA:TRUE"+
    " -addext keyUsage=critical,keyCertSign,cRLSign -keyout ca.key -out ca.pem");
  await run("req "+key+" -subj /CN=GroupFixture -keyout listener.key -out listener.csr");
  await writeFile(join(root,"server.ext"),"subjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\n"+
    "keyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n",{mode:0o600,flag:"wx"});
  await run("x509 -req -in listener.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out listener.pem -days 1 -extfile server.ext");
  for (const name of ["ca.pem","listener.pem","listener.key"]) await chmod(join(root,name),0o600);
  return { ca:join(root,"ca.pem"),cert:join(root,"listener.pem"),key:join(root,"listener.key") };
}

async function nodeAt(path) {
  await mkdir(path,{mode:0o700});
  const status=await readFile("/proc/thread-self/status","utf8");
  const groups=status.split("\n").find(line=>line.startsWith("Groups:")).slice(7).trim();
  const args=["--uid",String(process.getuid()),"--gid",String(process.getgid()),
    "--groups",groups?groups.split(/\s+/).join(","):"none","--directory",path];
  const result=await execute(secure[0],[...secure.slice(1),join(bin,"cyanrex-node"),"identity-init",...args],opts);
  const pin=JSON.parse(result.stdout).node_fingerprint;
  assert.match(pin,/^[a-f0-9]{64}$/);
  const command=(mode,...extra)=>[...secure.slice(1),join(bin,"cyanrex-pair"),mode,...args,"--local-node",pin,...extra];
  const start=await execute(secure[0],command("init"),opts);
  assert.equal(JSON.parse(start.stdout).revision,0);
  return { command,pin,path };
}

function command(t,args) {
  const child=spawn(secure[0],args,{env,stdio:["pipe","pipe","ignore"],timeout:35000,killSignal:"SIGKILL"});
  const end=once(child,"exit");
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  t.after(async()=>{
    if(child.exitCode===null && child.signalCode===null) child.kill("SIGKILL");
    await end;
  });
  return {
    async read(kind) {
      const line=await lines.next();
      assert.ok(!line.done && line.value.length<=65536,"missing pairing response: "+kind);
      const data=JSON.parse(line.value);
      assert.equal(data.kind,kind);
      return data;
    },
    send(line) { child.stdin.write(line+"\n"); },
    async verify() { assert.deepEqual(await end,[0,null]); },
  };
}

export async function groupPair(t) {
  const root=await mkdtemp(join(tmpdir(),"cyanrex-group-pair-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const tls=await material(root);
  const [a,b]=await Promise.all([nodeAt(join(root,"a")),nodeAt(join(root,"b"))]);
  const peer=n=>["--peer-node",n.pin,"--protocol","3","--port"];
  const server=command(t,b.command("accept-local",...peer(a),"0","--cert",tls.cert,"--key",tls.key));
  const slot=await server.read("ready");
  const client=command(t,a.command("connect-local",...peer(b),String(slot.port),"--ca",tls.ca));
  const both=[client,server];
  const [l,r]=await Promise.all(both.map(p=>p.read("review")));
  assert.ok(l.local_node===a.pin && l.peer_node===b.pin && r.local_node===b.pin && r.peer_node===a.pin);
  assert.ok(/^[a-f0-9]{64}$/.test(l.comparison_code) && r.comparison_code===l.comparison_code);
  server.send("approve "+l.comparison_code);
  client.send("approve "+r.comparison_code);
  const [x,y]=await Promise.all(both.map(p=>p.read("approval")));
  server.send("peer "+x.signature);
  client.send("peer "+y.signature);
  for(const p of both) {
    assert.equal((await p.read("saved")).revision,1);
    await p.verify();
  }
  // Keep this port reserved while the two independent UI origins are chosen.
  // The real listener must still bind successfully on its first attempt.
  const reservation=createServer(socket=>socket.destroy());
  reservation.listen(0,"127.0.0.1");
  await once(reservation,"listening");
  const port=reservation.address().port;
  const release=async()=>{
    if (reservation.listening) await new Promise((resolve,reject)=>reservation.close(e=>e?reject(e):resolve()));
  };
  t.after(release);
  const origin={local_ip:"127.0.0.1",peer_ip:"127.0.0.1",port};
  async function configure(here,there,listen) {
    const [local,remote]=listen?[b,a]:[a,b];
    const {host,room,owner}=here;
    await release();
    assert.equal(new Set([here.host.bind,there.host.bind,"127.0.0.1:"+port]).size,3);
    const config=JSON.parse(await readFile(host.path,"utf8"));
    config.exchange={
      group:room,owner,peer_authority:there.authority,peer_group:there.room,peer_owner:there.owner,
      label:there.name,directory:local.path,local_node:local.pin,peer_node:remote.pin,revision:1,protocol:3,
      endpoint:listen?{...origin,role:"listen",cert:tls.cert,key:tls.key}:{...origin,role:"connect",ca:tls.ca},
    };
    await writeFile(host.path,JSON.stringify(config),{mode:0o600});
  }
  async function revoke() {
    const p=command(t,b.command("revoke","--revision","1","--peer-node",a.pin));
    assert.equal((await p.read("confirm_revoke")).peer_node,a.pin);
    p.send("revoke "+a.pin);
    assert.equal((await p.read("registry")).revision,2);
    await p.verify();
  }
  async function disable({host}) {
    const config=JSON.parse(await readFile(host.path,"utf8"));
    delete config.exchange;
    await writeFile(host.path,JSON.stringify(config),{mode:0o600});
  }
  async function withoutListenerCertificate(check) {
    const away=tls.cert+".unavailable";
    await rename(tls.cert,away);
    try { await check(); }
    finally { await rename(away,tls.cert); }
  }
  return { configure,disable,revoke,port,withoutListenerCertificate };
}
