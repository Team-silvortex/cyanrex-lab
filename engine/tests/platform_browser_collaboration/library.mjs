// Optional combined gate. Keep the offline library in separate fresh profiles.
// The browser's real downloads are the only bridge across these two origins.
import assert from "node:assert/strict";
import {join} from "node:path";
import {exportSelection, offlineProfile, openDelivery} from "../../../frontend/tests/helpers/localHandoff.mjs";

async function visit(phone, run) {
  const cleanup=[];
  try {
    const profile=await offlineProfile({after:fn=>cleanup.push(fn)},phone);
    return await run(profile);
  } finally {
    const results=await Promise.allSettled(cleanup.reverse().map(fn=>fn()));
    assert.ok(results.every(item=>item.status==="fulfilled"));
  }
}

export async function exportLibrary(directory) {
  const path=join(directory,"local-library.cyanrex");
  await visit(false,profile=>exportSelection(profile,path));
  return path;
}

export async function importLibrary(directory) {
  await visit(true,profile=>openDelivery(profile,
    join(directory,"received.cyanrex"),join(directory,"received.bin")));
}
