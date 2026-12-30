import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

// The standard CI runner explicitly supplies a Chrome executable. Additional engines are opt-in.
export async function launchClientBrowser() {
  const module = process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright";
  const playwright = await import(isAbsolute(module) ? pathToFileURL(module) : module);
  const engine = process.env.CYANREX_TASK_TEST_BROWSER || "chromium";
  const executablePath = process.env.CYANREX_CHROMIUM_PATH;
  if (engine === "chromium") return playwright.chromium.launch({ executablePath });
  if (executablePath || !["webkit", "firefox"].includes(engine)) throw Error("Conflicting or unknown task test browser");
  return playwright[engine].launch();
}
