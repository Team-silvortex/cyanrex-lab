import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = file => readFile(new URL(file, root), "utf8");
const mdns = "engine/src/services/federation_mdns";
const cli = "engine/src/bin/cyanrex-discovery";

test("F1r is an explicit command, never a startup, browsing, probing or retry side effect", async () => {
  for (const name of [
    "engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs",
    "engine/src/platform_host/mod.rs", "engine/src/bin/cyanrex-platform/main.rs",
    `${mdns}/runtime.rs`, `${mdns}/controller.rs`, `${cli}/probe.rs`,
  ]) {
    assert.doesNotMatch(await read(name), /\bannounce_once\b|\bannounce-lan\b|\bsend_publication\b/, name);
  }
  const command = await read(`${cli}/announce.rs`);
  assert.match(command, /prepare_platform_process\(&options.identity\)[\s\S]+verify_before_runtime\(\)[\s\S]+prepare_at\(now\)[\s\S]+announce_once\([\s\S]+verify_current_thread\(\)/);
  assert.equal(command.match(/\bannounce_once\(/g)?.length, 1);
  assert.doesNotMatch(command, /std::(?:env|fs|process|thread)|\blibc\b|send_to\(|encode_at\(/);
});

test("F1r uses one private probe and the same pinned transport through withdrawal", async () => {
  const driver = await read(`${mdns}/probing/retained/announcer.rs`);
  assert.equal(driver.match(/\bprobe_retained_guarded\(/g)?.length, 1);
  assert.match(driver, /retained\.review\(cancellation\)[\s\S]+retained\.live\.take\(\)[\s\S]+send_publication\(/);
  assert.match(driver, /live\.bounds\.limits\.admit\(/);
  assert.doesNotMatch(driver, /ProbeIo::open|VerifiedInterface::inspect|Limits::new|\blibc\b|\b(?:TcpStream|UdpSocket|SessionToken|WorkspaceGrant|AuthService|PgPool)\b/);
  assert.match(driver, /struct PreparedPublication\(Vec<u8>\)/);
  const io = await read(`${mdns}/socket/probing.rs`);
  assert.equal(io.match(/libc::sendmsg\(/g)?.length, 1);
  assert.match(io, /fn send_publication\(\s*&self,\s*packet: PreparedPublication/);
  assert.doesNotMatch(io, /pub[^\n]*fn send_packet\(/);
});

test("every live F1r case requires the isolated runner and explicit publication opt-in", async () => {
  const runner = await read("scripts/test-federation-mdns-netns.sh");
  assert.match(runner, /task_mdns_with_publication=0/);
  assert.match(runner, /--with-publication\)/);
  assert.match(runner, /if \[\[ "\$task_mdns_with_publication" == 1 \]\]; then\s*task_mdns_targets\+=\(--test federation_mdns_publication_network_tdd\)/);
  const network = await read("engine/tests/federation_mdns_publication_network_tdd.rs");
  const cases = network.split("#[test]").slice(1);
  assert.ok(cases.length >= 8);
  for (const item of cases) {
    assert.match(item, /^\s*#\[ignore[^\]]*\]\s*fn \w+\(\)\s*\{\s*(?:publication_case|active_conflict)\(/);
  }
  for (const locale of ["en", "zh-CN"]) {
    const doc = await read(`docs/${locale}/federation-discovery.md`);
    for (const name of ["F1r", "announce_once", "announce-lan", "--duration-seconds", "--with-publication"])
      assert.ok(doc.includes(name), `${locale}: ${name}`);
  }
});

test("F1s uses the local declaration and keeps discovery on the original two channels", async () => {
  const command = await read(`${cli}/announce.rs`);
  assert.match(command, /prepare_platform_process\(&options.identity\)[\s\S]+verify_before_runtime\(\)[\s\S]+prepare_at\(now\)[\s\S]+presence_once\([\s\S]+verify_current_thread\(\)/);
  assert.equal(command.match(/\bpresence_once\(/g)?.length, 1);
  const presence = await read(`${mdns}/probing/retained/announcer/presence.rs`);
  assert.match(presence, /Intake::fresh\(declaration\.discovery_policy\(\)\?\)/);
  assert.match(presence, /channel != Channel::Multicast/);
  assert.match(presence, /live\.io\.send_browse_if/);
  assert.doesNotMatch(presence, /\b(?:discover_once|announce_once|VerifiedInterface|ProbeIo|UdpSocket|MdnsSocket|SessionToken|WorkspaceGrant)\b|std::(?:fs|thread|env|process)|with_public_direct|with_relays/);
  const io = await read(`${mdns}/socket/probing.rs`);
  assert.match(io, /fn send_browse_if\([^{}]+\{\s*self\.send_packet\(&super::super::browse_query\(\), still_due\)/);
  for (const name of [
    "engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs",
    "engine/src/platform_host/mod.rs", "engine/src/bin/cyanrex-platform/main.rs",
    `${mdns}/runtime.rs`, `${mdns}/controller.rs`, `${cli}/probe.rs`,
  ]) {
    assert.doesNotMatch(await read(name), /\bpresence_once\b|\bpresence-lan\b|\bsend_browse_if\b/, name);
  }
});

test("F1s live discovery is confined to the isolated publication target and documented", async () => {
  const suite = await read("engine/tests/federation_mdns_publication_network_tdd.rs");
  assert.match(suite, /federation_mdns_publication_network\/presence\.rs/);
  const network = await read("engine/tests/federation_mdns_publication_network/presence.rs");
  const cases = network.split("#[test]").slice(1);
  assert.ok(cases.length >= 5);
  for (const item of cases) {
    assert.match(item, /^\s*#\[ignore[^\]]*\]\s*fn \w+\(\)\s*\{\s*publication_case\(/);
  }
  for (const locale of ["en", "zh-CN"]) {
    const doc = await read(`docs/${locale}/federation-discovery.md`);
    for (const name of ["F1s", "presence_once", "presence-lan", "unverified_lan_presence", "--with-publication"])
      assert.ok(doc.includes(name), `${locale}: ${name}`);
  }
});

test("F1t rechecks cancellation and the run guard at the final probe send gate", async () => {
  const io = await read(`${mdns}/socket/probing.rs`);
  const runtime = await read(`${mdns}/probing.rs`);
  assert.match(io, /encode_probe_at\(now\)\?;\s*self\.send_packet\(&bytes, \|\| before_send\(\)\.map\(\|\(\)\| true\)\)/);
  assert.match(runtime, /io\.send_probe\(announcement, sample\.wall, \|\| run\.check\(\)\.map\(\|_\| \(\)\)\)/);
  assert.match(io, /if !before_send\(\)\? \{\s*return Ok\(false\);\s*\}[\s\S]+libc::sendmsg\(/);
});

test("F1t is opt-in, checks the worker and joins before confirming an outcome", async () => {
  const command = await read(`${cli}/watch.rs`);
  assert.match(command, /prepare_platform_process\(&options.identity\)[\s\S]+verify_before_runtime\(\)[\s\S]+prepare_at\(now\)[\s\S]+PresenceWatch::start_checked\([\s\S]+worker\.verify_current_thread\(\)/);
  assert.match(command, /watch_output::updates\([\s\S]+watch\.join\(\)[\s\S]+emit\(&terminal, Some\(&outcome\)\)/);
  const worker = await read(`${mdns}/probing/retained/announcer/watch.rs`);
  assert.match(worker, /if !approve\(\)[\s\S]+publish\([\s\S]+Mode::Watch\(&task\)/);
  assert.match(worker, /impl Drop for PresenceWatch[\s\S]+self\.cancel\(\);[\s\S]+worker\.join\(\)/);
  assert.doesNotMatch(worker, /\b(?:UdpSocket|ProbeIo|MdnsSocket|TcpStream|WorkspaceGrant|SessionToken|mpsc|tokio)\b|std::(?:fs|process|env)/);
  for (const name of [
    "engine/src/main.rs", "engine/src/state.rs", "engine/src/application.rs",
    "engine/src/platform_host/mod.rs", "engine/src/bin/cyanrex-platform/main.rs",
    `${mdns}/runtime.rs`, `${mdns}/controller.rs`, `${cli}/probe.rs`,
  ]) {
    assert.doesNotMatch(await read(name), /\bPresenceWatch\b|\bwatch-lan\b/, name);
  }
});

test("F1t live lifecycle tests require the explicit isolated publication suite", async () => {
  const suite = await read("engine/tests/federation_mdns_publication_network_tdd.rs");
  assert.match(suite, /federation_mdns_publication_network\/watch\.rs/);
  const network = await read("engine/tests/federation_mdns_publication_network/watch.rs");
  const cases = network.split("#[test]").slice(1);
  assert.ok(cases.length >= 9);
  for (const item of cases) {
    assert.match(item, /^\s*#\[ignore[^\]]*\]\s*fn \w+\(\)\s*\{\s*publication_case\(/);
  }
  for (const locale of ["en", "zh-CN"]) {
    const doc = await read(`docs/${locale}/federation-discovery.md`);
    for (const name of ["F1t", "PresenceWatch", "watch-lan", "unverified_lan_watch", "request_stop", "--with-publication"])
      assert.ok(doc.includes(name), `${locale}: ${name}`);
  }
});
