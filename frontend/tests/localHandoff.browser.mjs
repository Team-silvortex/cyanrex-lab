// Compare both offline browsers to the exact test vectors used by the real
// native host. No server, grant, file handle or credential goes into the card.
import assert from "node:assert/strict";
import { test } from "node:test";
import { exportSelection, offlineProfile, openDelivery } from "./helpers/localHandoff.mjs";
import { original, card, file } from "../../scripts/tests/helpers/fileHandoff.mjs";
import { oneSnapshot, readSnapshot } from "../../engine/src/platform_http/review/ui/file-reference.js";

test("an offline library export and a received conversation card agree across two cold profiles",
  { timeout: 45000 }, async t => {
    const author = await offlineProfile(t, false);
    const reader = await offlineProfile(t, true);
    const exported = await exportSelection(author);
    const selection = await readSnapshot(exported, new AbortController().signal);
    const received = oneSnapshot(selection, 1);
    assert.equal(received, JSON.stringify(card));
    await openDelivery(reader, file("snapshot.cyanrex", Buffer.from(received)), file(card.entries[0].name, original));
  });
