import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import test from "node:test";
import { createCredential, unlockCredential, validPhrase, newGroupConfig } from "../../engine/src/bin/cyanrex-platform/session_ui/groups/credential.js";

const phrase = "a synthetic work phrase 🫖";
const origin = "http://127.0.0.1:17305";
const authority = crypto.randomUUID();

test("offline work credentials reopen without a product session and prove a specific request", async () => {
  const file = await createCredential(phrase);
  const { actor, salt, iv, wrapped } = JSON.parse(file);
  assert.match(actor, /^[0-9a-f]{64}$/);
  assert.equal(salt.length,32);
  assert.equal(iv.length,24);
  assert.ok(wrapped.length >= 128);
  assert.ok(!file.includes(phrase));
  const signer = await unlockCredential(file, phrase);
  assert.deepEqual(Object.keys(signer).sort(), ["actor", "close", "sign"]);
  assert.equal(signer.actor,actor);
  const challenge = {schema_version:1,actor,origin,authority,nonce:crypto.randomUUID()};
  const payload = JSON.stringify({kind:"home"});
  const signed = await signer.sign(challenge,payload);
  const pub = createPublicKey({key:{kty:"OKP",crv:"Ed25519",x:Buffer.from(actor,"hex").toString("base64url")},format:"jwk"});
  const verifyProof = fields => verify(null, Buffer.from(JSON.stringify(fields)), pub, Buffer.from(signed.signature,"hex"));
  const fields=["cyanrex.group",1,origin,authority,actor,challenge.nonce,payload];
  assert.ok(verifyProof(fields));
  for (const i of [0,1,2,3,4,5,6]) assert.ok(!verifyProof(fields.with(i,"changed")));
  for (const patch of [{actor: "0".repeat(64)}, {nonce:null}, {schema_version:2}, {origin: "untrusted"}, {auth:"private"}])
    await assert.rejects(signer.sign({...challenge,...patch},payload));
  signer.close();
  await assert.rejects(signer.sign(challenge,payload));
});

test("one lost credential cannot be reset, relabelled or replaced using the same phrase", async () => {
  const file = await createCredential(phrase);
  const other = await createCredential(phrase);
  const obj = JSON.parse(file);
  assert.notEqual(obj.actor,JSON.parse(other).actor);
  await assert.rejects(unlockCredential(file,phrase+"X"));
  for (const value of [{...obj,actor:JSON.parse(other).actor},{...obj,wrapped:"00".repeat(64)},
    {...obj,iv:"ff".repeat(12)}, {...obj,salt:"00".repeat(16)}, {...obj,version:2},{...obj,role:"owner"}])
    await assert.rejects(unlockCredential(JSON.stringify(value),phrase));
  for (const changed of [file+"\n", file.replace("{", '{"actor":"shadow",'),"X".repeat(4097)])
    await assert.rejects(unlockCredential(changed,phrase));
  for (const short of ["", " ".repeat(16),"🫖".repeat(11), "a".repeat(1025),phrase+"\udabc"]) {
    assert.equal(validPhrase(short),false);
    await assert.rejects(createCredential(short));
  }
});

test("a new host configuration contains public data only and matches the native loopback address rules",async()=>{
  const actor=JSON.parse(await createCredential(phrase)).actor;
  for (const origin of ["http://127.0.0.1:1024","https://[::1]:65535"]) {
    const config=newGroupConfig(actor,origin);
    assert.deepEqual(config,{schema_version:1,origin,authority:config.authority,founder:actor});
    assert.match(config.authority,/^[a-f0-9-]{36}$/);
    assert.notEqual(config.authority,newGroupConfig(actor,origin).authority);
  }
  for (const candidate of ["http://127.0.0.1:1023","https://localhost:8443","http://127.0.0.1:06500",
    "http://[::1]:65536","http://127.0.0.1","http://127.0.0.2:8080","http://0.0.0.0:8080",
    "http://127.0.0.1:4321/path","https://[::1]:3020/","https://[::1]:3020?args","file://127.0.0.1:3020",
    "http://127.0.0.1:1234\n",null]) assert.throws(()=>newGroupConfig(actor,candidate));
  for(const invalid of ["",actor.toUpperCase(),{actor},null]) assert.throws(()=>newGroupConfig(invalid,origin));
});
