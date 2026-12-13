#![cfg(target_os = "linux")]
//! Real processes, disposable node identities and a private loopback-only TLS fixture.
#[allow(dead_code)]
#[path = "platform_config_input/kernel.rs"]
mod kernel;
#[allow(dead_code)]
#[path = "../src/bin/cyanrex-platform/serve_loopback/tls/tests/material.rs"]
mod material;

use cyanrex_engine::services::federation_identity::{create_node_identity, pairing::Pairings};
use serde_json::Value;
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::mpsc::{self, Receiver},
    thread,
    time::{Duration, Instant},
};

const PRIVATE: &str = "test-pair-private-never-echo";
const LIMIT: Duration = Duration::from_secs(10);

struct Node {
    dir: PathBuf,
    pin: String,
}

impl Node {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("{PRIVATE}-{}", uuid::Uuid::new_v4()));
        fs::DirBuilder::new().mode(0o700).create(&dir).unwrap();
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();
        let pin = create_node_identity(&dir)
            .unwrap()
            .fingerprint()
            .as_str()
            .to_owned();
        Self { dir, pin }
    }

    fn command(&self, mode: &str) -> Command {
        let user = kernel::Identity::current();
        assert!(user.safe_ids(), "ordinary non-root process required");
        let groups = if user.groups.is_empty() {
            "none".to_owned()
        } else {
            user.groups
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(",")
        };
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_cyanrex-pair"));
        cmd.args([
            mode,
            "--uid",
            &user.uid[0].to_string(),
            "--gid",
            &user.gid[0].to_string(),
            "--groups",
            &groups,
            "--directory",
        ])
        .arg(&self.dir)
        .args(["--local-node", &self.pin]);
        kernel::clear_child_capabilities(&mut cmd);
        cmd
    }

    fn registry(&self, mode: &str, revision: u64) -> Value {
        let proc = Process::spawn(&mut self.command(mode));
        let report = proc.row("registry");
        proc.finish(true);
        assert_eq!(report["revision"], revision);
        assert_eq!(report["local_node"], self.pin);
        assert!(report["peers"].is_array());
        report
    }
}

impl Drop for Node {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

struct Process {
    child: Child,
    lines: Receiver<Vec<u8>>,
}

impl Process {
    fn spawn(cmd: &mut Command) -> Self {
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut output = BufReader::new(child.stdout.take().unwrap().take(65537));
        let (send, lines) = mpsc::sync_channel(8);
        thread::spawn(move || loop {
            let mut line = Vec::new();
            if !matches!(output.read_until(b'\n', &mut line), Ok(n) if n > 0)
                || send.send(line).is_err()
            {
                break;
            }
        });
        Self { child, lines }
    }

    fn row(&self, kind: &str) -> Value {
        let line = self.lines.recv_timeout(LIMIT).expect("missing pair output");
        assert!(line.len() <= 65536 && line.ends_with(b"\n"));
        let text = std::str::from_utf8(&line).unwrap();
        for forbidden in [
            PRIVATE,
            "PRIVATE KEY",
            "private_key",
            "node-identity-v1.pk8",
        ] {
            assert!(!text.contains(forbidden));
        }
        let row: Value = serde_json::from_slice(&line).unwrap();
        assert_eq!(row["kind"], kind);
        row
    }

    fn send(&mut self, line: &str) {
        writeln!(self.child.stdin.as_mut().unwrap(), "{line}").unwrap();
    }

    fn review(&self, local: &Node, peer: &Node, replace: Option<&str>) -> String {
        let row = self.row("review");
        assert_eq!(row["local_node"], local.pin);
        assert_eq!(row["peer_node"], peer.pin);
        assert_eq!(row["protocol"], 3);
        assert_eq!(row.get("replace"), Some(&serde_json::json!(replace)));
        assert!(row.get("signature").is_none());
        hex(&row, "comparison_code", 64)
    }

    fn approve(&mut self, other_code: &str) -> String {
        self.send(&format!("approve {other_code}"));
        hex(&self.row("approval"), "signature", 128)
    }

    fn save(mut self, signature: &str, peer: &Node, revision: u64) {
        self.send(&format!("peer {signature}"));
        let row = self.row("saved");
        assert_eq!(row["peer_node"], peer.pin);
        assert_eq!(row["revision"], revision);
        assert!(row.get("remote_saved").is_some_and(Value::is_null));
        self.finish(true);
    }

    fn finish(mut self, success: bool) {
        let deadline = Instant::now() + LIMIT;
        let status = loop {
            if let Some(status) = self.child.try_wait().unwrap() {
                break status;
            }
            assert!(Instant::now() < deadline, "pair command did not terminate");
            thread::sleep(Duration::from_millis(5));
        };
        assert!(
            matches!(
                self.lines.recv_timeout(LIMIT),
                Err(mpsc::RecvTimeoutError::Disconnected)
            ),
            "unexpected output"
        );
        let mut diagnostic = String::new();
        self.child
            .stderr
            .take()
            .unwrap()
            .take(513)
            .read_to_string(&mut diagnostic)
            .unwrap();
        assert!(
            diagnostic.len() <= 512
                && !diagnostic.contains(PRIVATE)
                && !diagnostic.contains("panicked")
        );
        assert_eq!(status.success(), success);
        assert_eq!(diagnostic.is_empty(), success);
    }
}

fn hex(row: &Value, field: &str, len: usize) -> String {
    let value = row[field].as_str().unwrap();
    assert_eq!(value.len(), len);
    assert!(value
        .bytes()
        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
    value.to_owned()
}

impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[test]
fn registry_needs_explicit_initialization_and_reopens_in_a_new_process() {
    let node = Node::new();
    Process::spawn(&mut node.command("show")).finish(false);
    assert_eq!(fs::read_dir(&node.dir).unwrap().count(), 1);
    let initial = node.registry("init", 0);
    assert!(initial["peers"].as_array().unwrap().is_empty());
    Process::spawn(&mut node.command("init")).finish(false);
    assert_eq!(node.registry("show", 0), initial);
}

struct Pair {
    server: Node,
    client: Node,
    tls: material::Material,
}

impl Pair {
    fn new() -> Self {
        let server = Node::new();
        let client = Node::new();
        server.registry("init", 0);
        client.registry("init", 0);
        Self {
            server,
            client,
            tls: material::Material::new(),
        }
    }

    fn connect(
        &self,
        ca: &Path,
        expected_server: &str,
        replace: Option<&str>,
    ) -> (Process, Process) {
        let server = Process::spawn(
            self.server
                .command("accept-local")
                .args([
                    "--peer-node",
                    &self.client.pin,
                    "--protocol",
                    "3",
                    "--port",
                    "0",
                    "--cert",
                ])
                .arg(&self.tls.cert)
                .arg("--key")
                .arg(&self.tls.key),
        );
        let port = server.row("ready")["port"].as_u64().unwrap();
        assert!((1024..=65535).contains(&port));
        let mut cmd = self.client.command("connect-local");
        cmd.args([
            "--peer-node",
            expected_server,
            "--protocol",
            "3",
            "--port",
            &port.to_string(),
            "--ca",
        ])
        .arg(ca);
        if let Some(old) = replace {
            cmd.args(["--replace", old]);
        }
        (server, Process::spawn(&mut cmd))
    }

    fn review(&self) -> (Process, Process, String, String) {
        let (server, client) = self.connect(&self.tls.root.join("ca.pem"), &self.server.pin, None);
        let server_code = server.review(&self.server, &self.client, None);
        let client_code = client.review(&self.client, &self.server, None);
        assert!(server_code == client_code);
        (server, client, server_code, client_code)
    }

    fn approved(&self) -> (Process, Process, String, String) {
        let (mut server, mut client, server_code, client_code) = self.review();
        let server_sig = server.approve(&client_code);
        let client_sig = client.approve(&server_code);
        assert!(server_sig != client_sig);
        (server, client, server_sig, client_sig)
    }

    fn saved() -> Self {
        let pair = Self::new();
        let (server, client, server_sig, client_sig) = pair.approved();
        server.save(&client_sig, &pair.client, 1);
        client.save(&server_sig, &pair.server, 1);
        pair
    }

    fn revoke_on_server(&self) -> Process {
        let revoke = Process::spawn(self.server.command("revoke").args([
            "--revision",
            "1",
            "--peer-node",
            &self.client.pin,
        ]));
        let notice = revoke.row("confirm_revoke");
        assert_eq!(notice["peer_node"], self.client.pin);
        assert_eq!(notice["revision"], 1);
        revoke
    }

    fn rotate(node: &Node) -> Process {
        let rotate = Process::spawn(node.command("rotate-local").args(["--revision", "1"]));
        let notice = rotate.row("confirm_rotation");
        assert_eq!(notice["local_node"], node.pin);
        assert_eq!(notice["revision"], 1);
        rotate
    }

    fn both_empty(&self) {
        for node in [&self.server, &self.client] {
            assert!(node.registry("show", 0)["peers"]
                .as_array()
                .unwrap()
                .is_empty());
        }
    }
}

fn paired(node: &Node, other: &Node) {
    let saved = node.registry("show", 1);
    let entries = saved["peers"].as_array().unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0]["node_fingerprint"], other.pin);
    assert_eq!(entries[0]["protocol"], 3);
    assert_eq!(entries[0]["state"], "active");
}

#[test]
fn two_real_processes_confirm_over_a_separate_channel_and_save_independently() {
    let pair = Pair::new();
    let (server, client, server_sig, client_sig) = pair.approved();
    pair.both_empty();
    server.save(&client_sig, &pair.client, 1);
    paired(&pair.server, &pair.client);
    assert!(pair.client.registry("show", 0)["peers"]
        .as_array()
        .unwrap()
        .is_empty());
    client.save(&server_sig, &pair.server, 1);
    paired(&pair.client, &pair.server);
}

#[test]
fn decline_and_mismatched_code_emit_no_approval_and_leave_no_pairing() {
    let pair = Pair::new();
    let (mut server, mut client, server_code, _) = pair.review();
    server.send("decline");
    server.row("declined");
    server.finish(true);
    let mut incorrect = server_code.into_bytes();
    incorrect[0] = if incorrect[0] == b'0' { b'1' } else { b'0' };
    client.send(&format!(
        "approve {}",
        std::str::from_utf8(&incorrect).unwrap()
    ));
    client.finish(false);
    pair.both_empty();
}

#[test]
fn local_signature_reflection_and_malformed_operator_input_cannot_be_saved_or_echoed() {
    let pair = Pair::new();
    let (mut server, mut client, server_sig, _) = pair.approved();
    server.send(&format!("peer {server_sig}"));
    client.send(&format!("peer {PRIVATE}"));
    server.finish(false);
    client.finish(false);
    pair.both_empty();
}

#[test]
fn a_new_local_key_between_approval_and_persistence_invalidates_that_side_only() {
    let pair = Pair::new();
    let (mut server, client, server_sig, client_sig) = pair.approved();
    let local = &pair.server.dir;
    let changed = Pairings::read(local)
        .unwrap()
        .rotate_local_key(local)
        .unwrap();
    server.send(&format!("peer {client_sig}"));
    server.finish(false);
    assert_eq!(Pairings::read(local).unwrap(), changed);
    assert!(changed.peers().is_empty());
    // The detached signature has already left the old key's owner.
    client.save(&server_sig, &pair.server, 1);
    paired(&pair.client, &pair.server);
}

#[test]
fn unrelated_ca_and_incorrect_peer_selection_each_fail_before_review() {
    let pair = Pair::new();
    let other = material::Material::new();
    let (server, client) = pair.connect(&other.root.join("ca.pem"), &pair.server.pin, None);
    client.finish(false);
    server.finish(false);
    let unexpected = Node::new();
    let (server, client) = pair.connect(&pair.tls.root.join("ca.pem"), &unexpected.pin, None);
    client.finish(false);
    server.finish(false);
    pair.both_empty();
}

#[test]
fn offline_revocation_and_rotation_require_the_exact_reviewed_target_and_are_local_only() {
    let mut pair = Pair::saved();
    let mut revoke = pair.revoke_on_server();
    revoke.send(&format!("revoke {}", pair.server.pin));
    revoke.finish(false);
    let mut rotate = Pair::rotate(&pair.client);
    rotate.send(&format!("rotate {}", pair.server.pin));
    rotate.finish(false);
    paired(&pair.server, &pair.client);
    paired(&pair.client, &pair.server);

    let mut revoke = pair.revoke_on_server();
    revoke.send(&format!("revoke {}", pair.client.pin));
    let revoked = revoke.row("registry");
    revoke.finish(true);
    assert_eq!(revoked["peers"][0]["state"], "revoked");
    assert_eq!(revoked["peers"][0]["node_fingerprint"], pair.client.pin);
    assert_eq!(pair.server.registry("show", 2), revoked);
    paired(&pair.client, &pair.server);

    let mut rotate = Pair::rotate(&pair.client);
    rotate.send(&format!("rotate {}", pair.client.pin));
    let fresh = rotate.row("registry");
    rotate.finish(true);
    let new_pin = hex(&fresh, "local_node", 64);
    assert_ne!(new_pin, pair.client.pin);
    assert_eq!(fresh["peers"][0]["state"], "needs_approval");
    assert_eq!(fresh["peers"][0]["node_fingerprint"], pair.server.pin);
    Process::spawn(&mut pair.client.command("show")).finish(false);
    pair.client.pin = new_pin;
    assert_eq!(pair.client.registry("show", 2), fresh);
    assert_eq!(pair.server.registry("show", 2), revoked);
}

#[test]
fn eof_or_a_registry_change_while_reviewing_cannot_apply_an_offline_decision() {
    let pair = Pair::saved();
    let mut abandoned = Pair::rotate(&pair.client);
    drop(abandoned.child.stdin.take());
    abandoned.finish(false);
    paired(&pair.client, &pair.server);
    let mut stale = pair.revoke_on_server();
    let dir = &pair.server.dir;
    let rotated = Pairings::read(dir).unwrap().rotate_local_key(dir).unwrap();
    stale.send(&format!("revoke {}", pair.client.pin));
    stale.finish(false);
    assert_eq!(Pairings::read(dir).unwrap(), rotated);
}

#[test]
fn confirming_a_new_key_requires_a_fresh_proof_and_explicit_selection_of_the_retired_pin() {
    let mut pair = Pair::saved();
    let old = pair.server.pin.clone();
    let mut rotate = Pair::rotate(&pair.server);
    rotate.send(&format!("rotate {old}"));
    pair.server.pin = hex(&rotate.row("registry"), "local_node", 64);
    rotate.finish(true);
    assert_ne!(pair.server.pin, old);
    let ca = pair.tls.root.join("ca.pem");

    // An ordinary approval must not also apply a replacement.
    let (mut server, mut client) = pair.connect(&ca, &pair.server.pin, Some(&old));
    let code = server.review(&pair.server, &pair.client, None);
    assert!(code == client.review(&pair.client, &pair.server, Some(&old)));
    client.send(&format!("approve {code}"));
    client.finish(false);
    server.send("decline");
    server.row("declined");
    server.finish(true);
    assert_eq!(
        pair.client.registry("show", 1)["peers"][0]["node_fingerprint"],
        old
    );

    let (mut server, mut client) = pair.connect(&ca, &pair.server.pin, Some(&old));
    let server_code = server.review(&pair.server, &pair.client, None);
    let client_code = client.review(&pair.client, &pair.server, Some(&old));
    assert!(server_code == client_code && server_code != code);
    let server_sig = server.approve(&client_code);
    client.send(&format!("replace {old} {server_code}"));
    let client_sig = hex(&client.row("approval"), "signature", 128);
    server.save(&client_sig, &pair.client, 3);
    client.save(&server_sig, &pair.server, 2);
    let saved = pair.client.registry("show", 2);
    let entries = saved["peers"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    let previous = entries
        .iter()
        .find(|p| p["node_fingerprint"] == old)
        .unwrap();
    assert_eq!(previous["state"], "rotated");
    assert_eq!(previous["successor"], pair.server.pin);
    assert!(entries
        .iter()
        .any(|p| p["node_fingerprint"] == pair.server.pin && p["state"] == "active"));
    assert_eq!(
        pair.server.registry("show", 3)["peers"][0]["state"],
        "active"
    );
}

#[path = "federation_pair_cli_tdd/reconcile.rs"]
mod reconcile;
