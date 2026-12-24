#!/usr/bin/env node
// One local file in, one user-approved model call, one new private file out.
// This entry point never starts a listener, runs commands or reads Engine sessions.
import { constants } from "node:fs";
import { open, lstat, unlink } from "node:fs/promises";
import { decodeFlat, prepareJob, runJob } from "./text-host.mjs";

const usage = [
  "cyanrex-text --profile PROFILE.json --request REQUEST.json",
  "From a source checkout after building sdk-js:",
  "node sdk-js/host/run.mjs --profile PROFILE.json --request REQUEST.json",
  "Review the model and exact endpoint first. No request is sent in preview.",
  "To submit once, repeat with --model MODEL --send-to FULL_URL --output NEW.json",
  "For a keyed profile also pass --key-env VARIABLE_NAME. Never pass a key value.",
].join("\n");
const fail = code => { throw new Error(code); };
const flags = new Set(["--profile", "--request", "--model", "--send-to", "--key-env", "--output"]);
function options(args) {
  const values = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    if (!flags.has(key) || values.has(key) || !value || value.startsWith("--")) fail("usage");
    values.set(key, value);
  }
  if (!values.has("--profile") || !values.has("--request")) fail("usage");
  return values;
}

async function read(path, limit) {
  let handle;
  try {
    if (!(await lstat(path)).isFile()) fail("bad-file");
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit || !info.size) fail("bad-file");
    const bytes = Buffer.alloc(info.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await handle.read(bytes, used, bytes.length - used, null);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used !== info.size) fail("bad-file");
    return decodeFlat(bytes.subarray(0, used));
  } catch { return fail("bad-file"); }
  finally { await handle?.close(); }
}

async function submit(plan, destination, keyEnv, path) {
  // Reserve first, so an existing result or a second concurrent submission to the
  // same path cannot incur another charge. Never overwrite a caller's file.
  let handle;
  try { handle = await open(path, "wx", 0o600); }
  catch { return fail("output-unavailable"); }
  let saved = false;
  try {
    const result = await runJob(plan, { destination, keyEnv, resolve: symbol => {
      if (!keyEnv || symbol !== keyEnv || !Object.hasOwn(process.env, keyEnv)) fail("key-unavailable");
      return process.env[keyEnv];
    } });
    await handle.writeFile(JSON.stringify(result), "utf8");
    await handle.sync();
    saved = true;
  } finally {
    const original = await handle.stat().catch(() => null);
    await handle.close();
    if (!saved && original) {
      const current = await lstat(path).catch(() => null);
      if (current?.isFile() && original.dev === current.dev && original.ino === current.ino) {
        await unlink(path);
      }
    }
  }
}

async function main(args) {
  if (args.length === 1 && args[0] === "--help") { console.log(usage); return; }
  const values = options(args);
  const profile = await read(values.get("--profile"), 32 * 1024);
  const request = await read(values.get("--request"), 512 * 1024);
  const plan = prepareJob(profile, request);
  if (values.size === 2) {
    // Escape terminal controls and bidirectional marks. Do not print the key reference or the text.
    console.log(JSON.stringify(plan).replace(/\p{Cf}|\p{Zl}|\p{Zp}/gu, "�"));
    return;
  }
  const destination = values.get("--send-to"), keyEnv = values.get("--key-env"), output = values.get("--output");
  if (destination !== plan.destination || values.get("--model") !== plan.model
    || (keyEnv ?? null) !== profile.credential_ref || !output || !output.endsWith(".json")) fail("approval-required");
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") fail("tls-required");
  await submit(plan, destination, keyEnv, output);
  console.log("text-result-saved");
}

try { await main(process.argv.slice(2)); }
catch (error) {
  const code = /^(?:usage|bad-(?:file|request|response|profile)|http-[45]\d\d|approval-required|output-unavailable|key-unavailable|transport-failed|canceled|tls-required)$/;
  const message = code.test(error?.message) ? error.message : "host-failed";
  console.error(message === "usage" ? usage : message);
  process.exitCode = 1;
}
