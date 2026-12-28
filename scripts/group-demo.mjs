// Local, interactive MS06 experiment. No operator data or real peer addresses.
import { isAbsolute } from "node:path";
import { access } from "node:fs/promises";
import { workshop } from "./group-demo/workshop.mjs";

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.length === 1 && args[0] !== "--check") {
    throw new Error("Usage: node scripts/group-demo.mjs [--check]");
  }
  if (process.platform !== "linux" || process.getuid() === 0) throw new Error("Requires non-root Linux.");
  for (const key of ["CYANREX_PLAYWRIGHT_MODULE", "CYANREX_CHROMIUM_PATH"]) {
    if (!isAbsolute(process.env[key] || "")) throw new Error("Set " + key + " to an absolute path.");
    await access(process.env[key]).catch(() => { throw new Error("Check " + key + "."); });
  }
  if (args[0] === "--check") {
    await import("./tests/workGroupDemo.browser.mjs");
    return;
  }
  const cleanups = [], closed = Promise.withResolvers();
  const finish = () => closed.resolve();
  process.on("SIGINT", finish).on("SIGTERM", finish).on("SIGHUP", finish);
  try {
    console.log("正在创建两个临时小组。仅使用本机回环和合成纪要。");
    const { page } = await workshop({ after: fn => cleanups.push(fn), diagnostic: () => {} }, { visible: true });
    page.once("close", finish);
    console.log("演练已就绪。关闭窗口或按 Ctrl+C 结束。");
    if (!page.isClosed()) await closed.promise;
  } catch {
    throw new Error("Cannot start demo. Check the display, browser and local group build. See docs/en/work-groups.md.");
  } finally {
    let failed = false;
    for (const close of cleanups.reverse()) {
      try { await close(); } catch { failed = true; }
    }
    process.off("SIGINT", finish).off("SIGTERM", finish).off("SIGHUP", finish);
    if (failed) throw new Error("Could not verify the cleanup of all isolated fixtures.");
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
