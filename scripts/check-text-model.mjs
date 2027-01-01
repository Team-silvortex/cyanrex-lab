#!/usr/bin/env node
// One synthetic request per opt-in. The optional OpenAI check has its own fixed target.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual, promisify } from "node:util";
import { readProjectKey } from "./lib/text-model-key.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const local = { id: "local-text", name: "Local text check", model: "llama3.2:3b",
  base_url: "http://127.0.0.1:11434/v1", credential_ref: null };
const openai = { id: "openai-text", name: "OpenAI text check", model: "gpt-5.4-mini",
  base_url: "https://api.openai.com/v1", credential_ref: "OPENAI_API_KEY" };
const adapters = {
  responses: ["openai_responses", "/responses"],
  chat: ["openai_chat_completions", "/chat/completions"],
  messages: ["anthropic_messages", "/messages"],
};
const usage = "node scripts/check-text-model.mjs [reminder|reminder-zh|reading-zh|deadline|room] [responses|chat|messages] [--openai] [--live [--editor [--revise]]]";
const meeting = "We will hold the discussion in ORCHID-27. The discussion starts at 14:30.";
const samples = {
  reminder: {
    instruction: "Write one concise English reminder on one line (up to 160 characters). "
      + "Include both the exact meeting time and the exact room code. Do not introduce any new information.",
    text: meeting,
  },
  "reminder-zh": {
    instruction: "写一句简短的中文会议提醒，限一行，最多 160 字。原样保留时间和会议室编号，不添加其他信息。",
    text: "会议室编号是 ORCHID-27。会议在 14:30 开始。",
  },
  "reading-zh": {
    instruction: "从合稿和手写补充提取读书会的开始时间、房间编号和要带的物品名称。"
      + "只写一行，按「开始时间 | 房间编号 | 物品名称」的顺序给出原值，用空格和半角竖线分隔，不加标签、书名号或句末标点。",
    text: "1. 时间.txt\n读书会在 14:30 开始。\n\n2. 场地.txt\n房间编号是 ORCHID-27。\n\n手写补充：请带纸质书。",
  },
  room: {
    instruction: "Extract only the room code. Copy it exactly. Return no other text or punctuation.",
    text: meeting,
  },
  deadline: {
    instruction: "Extract the agreed date, the proposed date and the outstanding requirement. "
      + "Copy the dates exactly, including leading zeros. Omit the article before the requirement. "
      + "Return just three plain lines in this format:\n"
      + "Agreed: <date>\nProposed: <date>\nPending: <requirement>",
    text: "The agreed deadline is 03 June. A contributor suggested 06 June. "
      + "The change requires an editor signature. No editor has signed.",
  },
};

// Check a few literal properties of synthetic outputs. Human review of meaning remains essential.
function sampleChecks(name, text) {
  if (name === "room") return { roomOnly: text.trim() === "ORCHID-27" };
  if (name === "reading-zh") {
    const fields = text.trim().split(" | ");
    return { layout: fields.length === 3, time: fields[0] === "14:30", room: fields[1] === "ORCHID-27",
      addition: fields[2] === "纸质书" };
  }
  if (name === "deadline") {
    const lines = text.trim().split(/\r?\n/);
    return {
      agreed: lines.includes("Agreed: 03 June"),
      proposed: lines.includes("Proposed: 06 June"),
      pending: lines.includes("Pending: editor signature"),
      layout: lines.length === 3 && ["Agreed: ", "Proposed: ", "Pending: "].every((s, i) => lines[i].startsWith(s)),
    };
  }
  // The punctuation next to a time may separate the two fields. Keep joined room affixes intact.
  const fields = text.replace(/(?<=\b14:30)(?:——|[/／])|(?:——|[/／])(?=14:30\b)/gu, " ");
  return {
    time: /\b14:30\b/.test(text),
    room: /(?<![\p{Script=Latin}\p{N}\p{Dash}_/／])ORCHID-27(?![\p{Script=Latin}\p{N}\p{Dash}_/／])/u.test(fields),
    numbers: text.match(/\p{Nd}+/gu)?.length === 3,
    compact: text.trim() !== samples[name].text && !/[\r\n\u2028\u2029]/.test(text.trim()) && [...text.trim()].length <= 160,
    ...(name === "reminder-zh" ? { han: /\p{Script=Han}/u.test(text) }
      : { latin: /\p{Script=Latin}{2}/u.test(text.replaceAll("ORCHID-27", "")) }),
  };
}

async function runHost(args, env = {}) {
  const { stdout } = await promisify(execFile)(process.execPath, ["sdk-js/host/run.mjs", ...args], {
    cwd: root, env, timeout: 100_000, maxBuffer: 8192,
  });
  return stdout;
}

async function runEditor(sample, exchange, options) {
  const { reviewInEditor } = await import("./lib/text-model-editor.mjs");
  return reviewInEditor(sample, exchange, options);
}

export async function checkTextModel(args, { host = runHost, editor = runEditor, projectKey } = {}) {
  const names = args.filter(arg => Object.hasOwn(samples, arg));
  const apis = args.filter(arg => Object.hasOwn(adapters, arg));
  const live = args.includes("--live");
  const browser = args.includes("--editor");
  const revise = args.includes("--revise");
  const official = args.includes("--openai");
  if (names.length > 1 || apis.length > 1 || (official && apis[0] === "messages") || (browser && !live)
    || (revise && !browser)
    || names.length + apis.length + Number(live) + Number(browser) + Number(official) + Number(revise) !== args.length) {
    return { status: "fail", reason: "usage", attempts: 0 };
  }
  const name = names[0] ?? "reminder";
  const [protocol, suffix] = adapters[apis[0] ?? "responses"];
  const target = official ? openai : local;
  const { model, credential_ref: keyEnv } = target;
  const destination = target.base_url + suffix;
  const sample = Object.freeze(samples[name]);
  const report = { sample: name, protocol, destination, model, editor: browser, attempts: 0 };
  if (revise) report.revise = true;
  const start = performance.now();
  let stage = "temporary-directory";
  let directory;
  let exchanged = false;
  let matches = false;
  const exchange = async job => {
    if (exchanged) {
      stage = "duplicate-attempt";
      throw Error();
    }
    exchanged = true;
    stage = "request-mismatch";
    if (typeof job?.id !== "string" || !/^[0-9a-f]{32}$/.test(job.id)
      || !isDeepStrictEqual(job, { format: "cyanrex.text-request", version: 1, id: job.id, ...sample })) throw Error();
    const input = join(directory, "request.json");
    const path = join(directory, "result.json");
    const profile = join(directory, "profile.json");
    const options = ["--profile", profile, "--request", input];
    stage = "request-file";
    await writeFile(profile, JSON.stringify({ ...target, protocol, enabled: true }), { flag: "wx", mode: 0o600 });
    await writeFile(input, JSON.stringify(job), { flag: "wx", mode: 0o600 });
    stage = "host-preview";
    const plan = JSON.parse(await host(options));
    stage = "profile-mismatch";
    if (plan.destination !== destination || plan.model !== model || plan.keyed !== official || plan.protocol !== protocol) throw Error();
    if (!live) return;

    const submission = [...options, "--model", model, "--send-to", destination, "--output", path];
    const env = {};
    if (keyEnv) {
      stage = "key-unavailable";
      const value = await projectKey?.();
      if (typeof value !== "string" || !/^sk-[A-Za-z0-9_-]{16,8189}$/.test(value)) throw Error();
      env[keyEnv] = value;
      submission.push("--key-env", keyEnv);
    }
    stage = "host-submission";
    report.attempts++;
    const before = performance.now();
    let receipt;
    try {
      receipt = await host(submission, env);
    } catch (error) {
      const stderr = error?.stderr;
      const code = typeof stderr === "string" && /^(http-[45]\d\d|bad-response|transport-failed|canceled)(?:\r?\n)?$/.exec(stderr);
      if (code) report.hostError = code[1];
      throw error;
    } finally {
      report.hostMs = Math.round(performance.now() - before);
    }
    stage = "result-mismatch";
    if (receipt.trim() !== "text-result-saved") throw Error();
    const result = JSON.parse(await readFile(path, "utf8"));
    if (typeof result?.text !== "string" || !result.text.trim() || !isDeepStrictEqual(result,
      { format: "cyanrex.text-result", version: 1, id: job.id, text: result.text })) throw Error();
    report.checks = sampleChecks(name, result.text);
    matches = Object.values(report.checks).every(Boolean);
    stage = "editor-review";
    return { path, text: result.text, matches, expectNumberHint: name === "room" || name === "reading-zh" };
  };
  try {
    directory = await mkdtemp(join(tmpdir(), "cyanrex-text-check-"));
    if (browser) {
      stage = "editor-export";
      const assemble = name === "reading-zh";
      const result = await editor(sample, exchange, { revise, assemble });
      if (!report.checks || result?.review !== (matches ? "reopened" : "canceled")
        || (revise && result.revise !== true) || (assemble && result.assembled !== true)
        || typeof result.build !== "string" || !/^[\w-]{1,64}$/.test(result.build)) throw Error();
      if (assemble) report.assembled = true;
      report.review = result.review;
      report.build = result.build;
    } else {
      await exchange({ format: "cyanrex.text-request", version: 1, id: randomBytes(16).toString("hex"), ...sample });
    }
    stage = "sample-mismatch";
    if (live && !matches) throw Error();
    report.status = live ? "pass" : "preview";
  } catch {
    // Browser and provider errors may contain the full prompt, response or private paths.
    report.status = "fail";
    report.reason = stage;
  } finally {
    if (directory) {
      try { await rm(directory, { recursive: true, force: true }); }
      catch { report.status = "fail"; report.reason ??= "cleanup"; }
    }
  }
  return { ...report, elapsedMs: Math.round(performance.now() - start) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log(usage);
    console.log("Preview only by default. --live submits one synthetic sample to " + local.model + " at " + local.base_url + ".");
    console.log("--openai selects " + openai.model + " at " + openai.base_url + " (responses or chat).");
    console.log("--openai --live reads OPENAI_API_KEY from the private root .env.local and may incur charges.");
    console.log("--editor also checks the built local editor in Chrome.");
    console.log("reading-zh with --editor assembles two synthetic notes locally and checks a manual edit before export.");
    console.log("--revise requires --live and --editor. It checks one Lese edit of the original text. The default adds a new item.");
  } else {
    // Never let an inherited key reach Next or Chrome, or silently select a different account.
    delete process.env.OPENAI_API_KEY;
    const result = await checkTextModel(args, { projectKey: () => readProjectKey(join(root, ".env.local")) });
    console.log(JSON.stringify(result));
    if (result.reason === "usage") console.error(usage);
    if (result.status === "fail") process.exitCode = result.reason === "usage" ? 2 : 1;
  }
}
