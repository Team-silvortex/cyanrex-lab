import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {original, personal, source, card, file} from "../../../scripts/tests/helpers/fileHandoff.mjs";
import {bookmarkServer, collectionProfile} from "./personalBrowser.mjs";

const by = (page, id) => page.getByTestId("files-" + id);
const click = (page, id) => by(page, id).click();
const phrase = "temporary synthetic offline handoff";

export async function offlineProfile(cleanup, phone) {
  const path = "/personal/files.html", worker = "/personal/files-offline.js";
  const {site, stop} = await bookmarkServer(cleanup, path, worker);
  const profile = await collectionProfile(cleanup, phone, site + path + (phone ? "#zh-CN" : "#en"));
  await profile.restart();
  await stop();
  return profile;
}

export async function exportSelection(profile, path) {
  const author = await profile.restart(true);
  await by(author, "original-input").setInputFiles([
    file(source.entries[0].name, personal), file(source.entries[1].name, original),
  ]);
  await by(author, "title").fill(source.title);
  for (const [index, item] of source.entries.entries()) {
    await by(author, "row").nth(index).click();
    await click(author, "edit");
    await by(author, "note").fill(item.note);
    await click(author, "confirm");
  }
  await click(author, "export");
  await click(author, "confirm");
  const [copy] = await Promise.all([author.waitForEvent("download"), click(author, "download-snapshot")]);
  const next = by(author, "handoff-hint");
  assert.ok(await next.isVisible(), "show the handoff step only after a snapshot export");
  assert.match(await next.innerText(), /Discuss → Files/);
  assert.match(await next.innerText(), /\.cyanrex/);
  await by(author, "row").first().click();
  assert.ok(await next.isHidden());
  if (path) await copy.saveAs(path);
  const bytes = await readFile(path ?? await copy.path());
  assert.equal(bytes.toString(), JSON.stringify(source));
  return new File([bytes], copy.suggestedFilename());
}

export async function openDelivery(profile, snapshotInput, originalInput) {
  const page = await profile.restart(true);
  await by(page, "snapshot-input").setInputFiles(snapshotInput);
  await by(page, "row").locator('[data-state="missing"]').waitFor();
  assert.equal(await by(page, "row").count(), 1);
  assert.match(await by(page, "row").innerText(), /Meeting\.bin/);
  assert.doesNotMatch(await page.locator("body").innerText(), /Private\.bin|Never share/);
  // A recipient can retain their own organization while the original is missing.
  await by(page, "title").fill("My offline copy");
  await click(page, "persist");
  await by(page, "key").fill(phrase);
  await by(page, "repeat").fill(phrase);
  await click(page, "confirm");
  await page.locator('[data-testid="files-saved"][data-revision="1"]').waitFor();
  const reader = await profile.restart(true);
  await by(reader, "key").fill(phrase);
  await click(reader, "unlock");
  await by(reader, "row").locator('[data-state="missing"]').waitFor();
  assert.equal(await by(reader, "title").inputValue(), "My offline copy");
  assert.equal(await by(reader, "save-copy").count(), 0);
  const name = card.entries[0].name;
  const changed = Buffer.from(original);
  changed[changed.length - 1]++;
  await by(reader, "link-input").setInputFiles(file(name, changed));
  await click(reader, "confirm");
  await reader.locator('[data-testid="files-error"][data-code="mismatch"]').waitFor();
  assert.equal(await by(reader, "save-copy").count(), 0);
  await by(reader, "link-input").setInputFiles(originalInput);
  await click(reader, "confirm");
  await by(reader, "save-copy").waitFor();
  assert.equal(await reader.evaluate(() => navigator.onLine), false);
  await click(reader, "save-copy");
  await click(reader, "confirm");
  const [copy] = await Promise.all([reader.waitForEvent("download"), click(reader, "download-original")]);
  assert.ok((await readFile(await copy.path())).equals(original));
  assert.ok(await by(reader, "handoff-hint").isHidden(), "never offer to send a downloaded original");
}
