import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile, stat, symlink } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../host/run.mjs", import.meta.url));
const key = "only-a-mock-credential";
const endpoint = "https://provider.invalid/v1/responses";
const profile = { id: "demo", name: "Team", protocol: "openai_responses", base_url: "https://provider.invalid/v1",
  model: "example-v1", enabled: true, credential_ref: "TEAM_KEY" };
const request = { format: "cyanrex.text-request", version: 1, id: "01".repeat(16),
  instruction: "Private input", text: "Private sample" };

async function setup(t) {
  const cwd = await mkdtemp(join(tmpdir(), "cyanrex-text-host-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "p.json"), JSON.stringify(profile));
  await writeFile(join(cwd, "in.json"), JSON.stringify(request));
  await writeFile(join(cwd, "stub.mjs"), [
    'globalThis.fetch = async (url, init) => {',
    '  console.log("attempt");',
    '  if (url !== "' + endpoint + '" || init.headers.authorization !== "Bearer " + process.env.TEAM_KEY) throw Error();',
    '  if (process.env.FAIL_TEST) throw Error("Private transport error");',
    '  return Response.json({status:"completed",output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"Private result"}]}]});',
    '};',
  ].join("\n"));
  function run(args, env = {}) {
    const result = spawnSync(process.execPath, ["--import", "./stub.mjs", entry, "--profile", "p.json", "--request", "in.json", ...args],
      { cwd, env: { TEAM_KEY: key, ...env }, encoding: "utf8", timeout: 10000 });
    const log = result.stdout + result.stderr;
    assert.doesNotMatch(log, /only-a-mock-credential|Private|Bearer |TEAM_KEY/);
    return { status: result.status, log, calls: log.match(/attempt/g)?.length ?? 0 };
  }
  return { cwd, run, output: join(cwd, "out.json") };
}
const flags = ["--output", "out.json", "--key-env", "TEAM_KEY", "--model", profile.model, "--send-to", endpoint];

test("preview is local, and only an exact approval creates a private result without overwriting", async t => {
  const { run, output } = await setup(t);
  const preview = run([]);
  assert.equal(preview.calls, 0);
  assert.equal(preview.status, 0, preview.log);
  assert.match(preview.log, /example-v1/);
  assert.match(JSON.parse(preview.log).guidance, /Cyanrex/);
  for (const args of [flags.slice(0, -2), [...flags, "--send-to", endpoint], [...flags, "--api-key", key],
    flags.map(value => value === profile.model ? "wrong" : value), flags.map(value => value === endpoint ? endpoint + "/" : value),
    flags.map(value => value === "TEAM_KEY" ? "OTHER" : value)]) {
    const refused = run(args);
    assert.notEqual(refused.status, 0);
    assert.equal(refused.calls, 0);
  }
  await assert.rejects(stat(output), { code: "ENOENT" });
  const success = run(flags);
  assert.equal(success.status, 0, success.log);
  assert.equal(success.calls, 1);
  const before = await readFile(output, "utf8");
  assert.deepEqual(JSON.parse(before), { format: "cyanrex.text-result", version: 1, id: request.id, text: "Private result" });
  if (process.platform !== "win32") assert.equal((await stat(output)).mode & 0o077, 0);
  const duplicate = run(flags);
  assert.notEqual(duplicate.status, 0);
  assert.equal(duplicate.calls, 0);
  assert.equal(await readFile(output, "utf8"), before);
});

test("key, transport and input failures are terminal and leave no result", async t => {
  const { cwd, run, output } = await setup(t);
  for (const [env, calls] of [[{ TEAM_KEY: "" }, 0], [{ NODE_TLS_REJECT_UNAUTHORIZED: "0" }, 0], [{ FAIL_TEST: "1" }, 1]]) {
    const result = run(flags, env);
    assert.notEqual(result.status, 0);
    assert.equal(result.calls, calls);
    await assert.rejects(stat(output), { code: "ENOENT" });
  }
  await writeFile(join(cwd, "in.json"), "x".repeat(512 * 1024 + 1));
  assert.equal(run(flags).calls, 0);
  if (process.platform !== "win32") {
    await writeFile(join(cwd, "linked.json"), JSON.stringify(request));
    await rm(join(cwd, "in.json"));
    await symlink("linked.json", join(cwd, "in.json"));
    assert.equal(run(flags).calls, 0);
  }
});
