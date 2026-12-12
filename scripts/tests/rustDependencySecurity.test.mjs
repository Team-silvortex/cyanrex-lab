import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Keep known security, withdrawal and paired-compatibility floors covered offline.
// The live cargo audit remains responsible for all other/new advisories.
const floors = [
  { name: "rustls", floor: [0, 23, 46], advisories: [
    "RUSTSEC-2026-0285", "RUSTSEC-2026-0346", "RUSTSEC-2026-0347",
    "RUSTSEC-2026-0348", "RUSTSEC-2026-0349",
  ] },
  { name: "quinn-proto", floor: [0, 11, 19], advisories: [
    "RUSTSEC-2026-0338", "RUSTSEC-2026-0339", "RUSTSEC-2026-0340",
    "RUSTSEC-2026-0341", "RUSTSEC-2026-0342", "RUSTSEC-2026-0523", "RUSTSEC-2026-0524",
  ] },
  // RUSTSEC-2026-0538: >=0.5.16,<0.6.0 OR >=0.6.3, not a single minimum.
  { name: "quinn-udp", patchedRanges: [[[0, 5, 16], [0, 6, 0]], [[0, 6, 3]]],
    advisories: ["RUSTSEC-2026-0538"] },
  { name: "rustls-webpki", floor: [0, 103, 16], advisories: ["RUSTSEC-2026-0382"] },
  { name: "webpki-roots", floor: [1, 0, 10], advisories: ["RUSTSEC-2026-0381"] },
  { name: "url", floor: [2, 5, 9], advisories: ["RUSTSEC-2026-0592"] },
  // 1.0.156 fixes 0659 only. Both remaining advisories require 1.0.157.
  { name: "serde_json", floor: [1, 0, 157], advisories: [
    "RUSTSEC-2026-0649", "RUSTSEC-2026-0650", "RUSTSEC-2026-0659",
  ] },
  { name: "tokio", patchedRanges: [
    [[0, 0, 0], [0, 3, 2]], [[1, 51, 6], [1, 52, 0]], [[1, 53, 3]],
  ], advisories: ["RUSTSEC-2026-0386"] },
  { name: "rustix", patchedRanges: [[[0, 0, 0], [1, 0, 0]], [[1, 1, 6]]],
    advisories: ["RUSTSEC-2026-0486"] },
  // xattr 1.7.0 uses the size-query API required by rustix 1.1.6's safety fix.
  { name: "xattr", floor: [1, 7, 0], reason: "rustix xattr size-query compatibility" },
  // Withdrawn releases are registry state, not new/assumed RustSec advisories.
  ...["serde", "serde_core", "serde_derive"].map(name => ({
    name, floor: [1, 0, 230], reason: "replace withdrawn 1.0.229",
  })),
  { name: "chacha20", floor: [0, 10, 2], reason: "replace withdrawn 0.10.0 and 0.10.1" },
  { name: "pin-project-lite", floor: [0, 2, 19], reason: "replace withdrawn 0.2.17 and 0.2.18" },
];

function compareVersions(left, right) {
  return left.map((part, index) => part - right[index]).find((part) => part !== 0) ?? 0;
}

function isPatched(version, ranges) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) return false;
  const parts = version.split(".").map(Number);
  return ranges.some(([minimum, maximum]) => compareVersions(parts, minimum) >= 0
    && (maximum === undefined || compareVersions(parts, maximum) < 0));
}

test("quinn-udp security ranges reject the unpatched 0.6 branch and unstable versions", () => {
  const { patchedRanges } = floors.find(({ name }) => name === "quinn-udp");
  for (const [version, expected] of [
    ["0.5.15", false], ["0.5.16", true], ["0.5.17", true],
    ["0.6.0", false], ["0.6.1", false], ["0.6.2", false], ["0.6.3", true],
    ["0.6.4", true], ["0.7.0", true], ["1.0.0", true],
    ["0.5.16-rc.1", false], ["0.6.3+local", false], ["0.6", false], ["", false],
  ]) assert.equal(isPatched(version, patchedRanges), expected, version);
});

test("tokio security ranges retain the repaired support branch without admitting 1.52", () => {
  const { patchedRanges } = floors.find(({ name }) => name === "tokio");
  for (const [version, expected] of [
    ["0.3.1", true], ["0.3.2", false], ["1.51.5", false], ["1.51.6", true],
    ["1.51.7", true], ["1.52.0", false], ["1.52.99", false], ["1.53.1", false],
    ["1.53.2", false], ["1.53.3", true], ["1.54.0", true],
    ["1.53.3-rc.1", false], ["1.53.3+local", false], ["1.53", false], ["", false],
  ]) assert.equal(isPatched(version, patchedRanges), expected, version);
});

test("rustix security ranges preserve the unaffected API branch and reject unsound 1.x", () => {
  const { patchedRanges } = floors.find(({ name }) => name === "rustix");
  for (const [version, expected] of [
    ["0.38.44", true], ["0.99.0", true], ["1.0.0", false], ["1.1.4", false],
    ["1.1.5", false], ["1.1.6", true], ["1.1.7", true], ["1.2.0", true],
    ["1.1.6-rc.1", false], ["1.1.6+local", false], ["1.1", false], ["", false],
  ]) assert.equal(isPatched(version, patchedRanges), expected, version);
});

test("paired compatibility and withdrawal floors reject the known incompatible releases", () => {
  for (const [name, versions] of [
    ["serde_json", [["1.0.151", false], ["1.0.156", false], ["1.0.157", true]]],
    ...["serde", "serde_core", "serde_derive"].map(name =>
      [name, [["1.0.229", false], ["1.0.230", true]]]),
    ["xattr", [["1.6.1", false], ["1.7.0", true], ["1.7.1", true]]],
    ["chacha20", [["0.10.0", false], ["0.10.1", false], ["0.10.2", true], ["0.10.3", true]]],
    ["pin-project-lite", [["0.2.17", false], ["0.2.18", false], ["0.2.19", true], ["0.2.20", true]]],
  ]) {
    const { floor } = floors.find((entry) => entry.name === name);
    for (const [version, expected] of versions)
      assert.equal(isPatched(version, [[floor]]), expected, `${name} ${version}`);
    for (const version of ["", floor.join(".") + "-rc.1", floor.join(".") + "+local"])
      assert.equal(isPatched(version, [[floor]]), false, `${name} ${version}`);
  }
});

async function lockedVersions(name) {
  const lock = await readFile(new URL("../../engine/Cargo.lock", import.meta.url), "utf8");
  const packages = lock.split(/^\[\[package\]\]\s*$/m)
    .filter((block) => block.includes(`name = "${name}"\n`));
  assert.ok(packages.length > 0, `expected ${name} in Cargo.lock`);
  return packages.map((block) => block.match(/^version = "([^"]+)"$/m)?.[1]);
}

test("locked rustix with corrected empty-buffer behavior has the matching xattr query API", async () => {
  const rustix = await lockedVersions("rustix");
  if (rustix.some((version) => isPatched(version, [[[1, 1, 6]]]))) {
    for (const version of await lockedVersions("xattr"))
      assert.ok(isPatched(version, [[[1, 7, 0]]]),
        `xattr ${version} must use explicit size queries with rustix >=1.1.6`);
  }
});

for (const { name, floor, patchedRanges, advisories, reason } of floors) {
  const requirement = advisories ? "known security fixes" : "compatibility or withdrawal baseline";
  test(`every locked ${name} release includes the ${requirement}`, async () => {
    for (const version of await lockedVersions(name)) {
      assert.match(version ?? "", /^\d+\.\d+\.\d+$/, `require a stable ${name} release`);
      assert.ok(isPatched(version, patchedRanges ?? [[floor]]),
        `${name} ${version} lacks ${requirement} (${advisories?.join(", ") ?? reason})`);
    }
  });

  if (!advisories) continue;
  test(`known ${name} advisories are fixed, not accepted as exceptions`, async () => {
    const registry = JSON.parse(await readFile(
      new URL("../security-audit-exceptions.json", import.meta.url), "utf8"));
    assert.ok(Array.isArray(registry.ignore));
    for (const id of advisories)
      assert.equal(registry.ignore.some((entry) => entry.id === id), false, id);
  });
}
