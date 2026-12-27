// Produce an offline identity kit from the same fixed assets as the optional group host.
// No bundler, service worker or connection to a group is required for first use.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const directory = new URL("../engine/src/bin/cyanrex-platform/session_ui/groups/", import.meta.url);
const read = async name => (await readFile(new URL(name, directory), "utf8")).replace(/\r\n?/g, "\n");
const hash = source => "'sha256-" + createHash("sha256").update(source).digest("base64") + "'";

export async function buildWorkIdentity(out) {
  const [page, style, crypto, labels, panel] = await Promise.all(
    ["index.html", "style.css", "credential.js", "identity-labels.js", "identity-panel.js"].map(read));
  const js = [crypto, labels, panel, "mountIdentity({createCredential, unlockCredential, validPhrase, newGroupConfig}, identityLabels);"].join("\n");
  if (/<\/script/i.test(js) || /<\/style/i.test(style)) throw new Error("Unexpected markup in identity assets");
  const policy = ["default-src 'none'", "base-uri 'none'", "form-action 'none'", "connect-src 'none'",
    "worker-src 'none'", "img-src data:", "style-src " + hash(style), "script-src " + hash(js)].join("; ");
  const html = page.replace('<meta charset="utf-8">', match => match +
    '<meta http-equiv="Content-Security-Policy" content="' + policy + '">')
    .replace('<link rel="stylesheet" href="/platform/groups/style.css">', () => "<style>" + style + "</style>")
    .replace('<script type="module" src="/platform/groups/app.js"></script>', () => '<script type="module">' + js + '</script>');
  if (html.includes("/platform/groups/")) throw new Error("Offline page retained host dependencies");
  await mkdir(out, { recursive: true });
  const path = join(out, "cyanrex-work-identity.html");
  await writeFile(path, html);
  return path;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(await buildWorkIdentity(fileURLToPath(new URL("../out", import.meta.url))));
}
