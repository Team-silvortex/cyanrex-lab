#!/usr/bin/env node
// Local edit loop. The complete quality gate and live SQL suites remain independent.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
const usage = "Usage: node scripts/check-collaboration-ui.mjs [all|groups|reviews|files] [--browser] [--list]";

function suite(name) {
  if (/^work(?:Group|Identity)\w*\.test\.mjs$/.test(name)) return "groups";
  if (name === "reviewPageAssets.test.mjs") return "assets";
  if (/^review(?:Activity|Center|Confirmation|Live|Receipt|Sync|Thread)\w*\.(?:test|browser)\.mjs$/.test(name)) return "reviews";
  // The large sparse file benchmark remains opt-in.
  if (/^reviewFile\w*\.test\.mjs$/.test(name) || name === "reviewFiles.browser.mjs") return "files";
}

function run(command, argv) {
  const result = spawnSync(command, argv, { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

export function checkCollaborationUi(args, { env = process.env, output = console, execute = run } = {}) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    output.log(usage);
    output.log("The default runs offline Node tests. --list prints selected paths without running them.");
    output.log("--browser adds local Playwright checks. Groups also build the Rust host using Cargo and Bash.");
    return 0;
  }

  const topics = args.filter(arg => arg !== "--browser" && arg !== "--list");
  const topic = topics[0] ?? "all";
  if (topics.length > 1 || new Set(args).size !== args.length || !["all", "groups", "reviews", "files"].includes(topic)) {
    output.error(usage);
    return 2;
  }
  const browser = args.includes("--browser");
  const list = args.includes("--list");
  if (browser && !list && (!env.CYANREX_PLAYWRIGHT_MODULE || !env.CYANREX_CHROMIUM_PATH)) {
    output.error("Set CYANREX_PLAYWRIGHT_MODULE and CYANREX_CHROMIUM_PATH before using --browser.");
    return 2;
  }

  const selected = name => name && (topic === "all" || topic === name || (name === "assets" && topic !== "groups"));
  const tests = readdirSync(new URL("scripts/tests/", root), { withFileTypes: true })
    .filter(entry => entry.isFile() && selected(suite(entry.name))).map(entry => "scripts/tests/" + entry.name).sort();
  const unit = tests.filter(name => name.endsWith(".test.mjs"));
  const chrome = browser ? tests.filter(name => name.endsWith(".browser.mjs")) : [];
  const groups = browser && selected("groups") && "scripts/test-platform-browser-groups.sh";
  if (!unit.length || (browser && topic !== "groups" && !chrome.length)) {
    output.error("No matching test suites.");
    return 2;
  }
  if (list) {
    for (const path of [...unit, ...chrome]) output.log(path);
    if (groups) output.log(groups);
    return 0;
  }

  let status = execute(process.execPath, ["--test", ...unit]);
  if (!status && chrome.length) status = execute(process.execPath, ["--test", "--test-concurrency=1", ...chrome]);
  if (!status && groups) status = execute("bash", [groups]);
  return status;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.exitCode = checkCollaborationUi(process.argv.slice(2));
}
