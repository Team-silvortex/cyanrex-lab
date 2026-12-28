import assert from "node:assert/strict";
import { click, create, fixture, invite, joinRoom, post } from "./groupPages.mjs";
import { announce, groupPeer } from "./groupLink.mjs";

// The only records selected here are posts made through the real group page.
// Observe their committed operation IDs, never consult a host directory to send.
async function committed(p, type, act) {
  const match = response => {
    const r = response.request();
    if (r.method() !== "POST" || !r.url().endsWith("/groups/request")) return false;
    const command = JSON.parse(r.postDataJSON().payload);
    return command.action?.type === type && response.status() === 200;
  };
  const [response] = await Promise.all([p.waitForResponse(match), act()]);
  const result = await response.json();
  assert.equal(result.result, "committed");
  return result.operation;
}

export async function team(t, alias, name, options) {
  const { host, page, people } = await fixture(t, undefined, options);
  const owner = await page(0), member = await page(1);
  const group = await committed(owner, "create", () => create(owner, name));
  await invite(owner, people[1]);
  await joinRoom(member, name, alias);
  await click(owner, "#refresh");
  const peer = await groupPeer(t, host, people[0], group);
  const scope = await peer.scope();
  assert.equal(scope.size, 2);
  const write = text => committed(owner, "post", () => post(owner, text));
  return { host, page, people, group, owner, member, peer, scope, write };
}

export async function messages(page) {
  await click(page, "#refresh");
  await page.click("#tab-chat");
  return page.locator("#messages .body").allTextContents();
}

export const quote = (sender, text) => "【跨组转述 · " + sender.group.slice(-8) + "】\n" + text;
export async function offer(a, b, id) {
  const round = await a.peer.select(a.scope, b.scope, id);
  assert.equal(await announce(a.peer, b.peer, a.scope, b.scope), round);
  return round;
}
