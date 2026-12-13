//! A fresh bilateral proof can reconcile a missing save without writing the active end again.
use super::*;
use std::os::unix::fs::MetadataExt;

fn accept(pair: &Pair, revision: &str) -> Command {
    let mut cmd = pair.server.command("accept-local");
    cmd.args([
        "--peer-node",
        &pair.client.pin,
        "--protocol",
        "3",
        "--port",
        "0",
        "--cert",
    ])
    .arg(&pair.tls.cert)
    .arg("--key")
    .arg(&pair.tls.key)
    .args(["--confirm-existing", revision]);
    cmd
}

fn stamps(node: &Node) -> [(u64, u64, i64, i64); 2] {
    ["node-pairings-v1.bin", "node-pairings-v1.head"].map(|name| {
        let meta = fs::symlink_metadata(node.dir.join(name)).unwrap();
        (meta.ino(), meta.len(), meta.ctime(), meta.ctime_nsec())
    })
}

#[test]
fn fresh_confirmation_fills_only_the_missing_side_and_refuses_stale_or_revoked_records_before_ready(
) {
    let pair = Pair::new();
    let (server, mut client, original_sig, client_sig) = pair.approved();
    server.save(&client_sig, &pair.client, 1);
    drop(client.child.stdin.take());
    client.finish(false);
    paired(&pair.server, &pair.client);
    assert!(pair.client.registry("show", 0)["peers"]
        .as_array()
        .unwrap()
        .is_empty());
    let original = stamps(&pair.server);
    Process::spawn(&mut accept(&pair, "0")).finish(false);
    Process::spawn(accept(&pair, "1").args(["--replace", &"c".repeat(64)])).finish(false);

    let mut server = Process::spawn(&mut accept(&pair, "1"));
    let port = server.row("ready")["port"].as_u64().unwrap();
    assert!((1024..=65535).contains(&port));
    let mut client = Process::spawn(
        pair.client
            .command("connect-local")
            .args([
                "--peer-node",
                &pair.server.pin,
                "--protocol",
                "3",
                "--port",
                &port.to_string(),
                "--ca",
            ])
            .arg(pair.tls.root.join("ca.pem")),
    );
    let review = server.row("review");
    assert_eq!(review["local_node"], pair.server.pin);
    assert_eq!(review["peer_node"], pair.client.pin);
    assert_eq!(review["protocol"], 3);
    assert_eq!(review["confirm_existing"], true);
    assert!(review.get("replace").is_some_and(Value::is_null));
    assert!(review.get("signature").is_none());
    let server_code = hex(&review, "comparison_code", 64);
    let client_code = client.review(&pair.client, &pair.server, None);
    assert!(server_code == client_code);
    server.send(&format!("confirm-existing {client_code}"));
    let server_sig = hex(&server.row("approval"), "signature", 128);
    assert!(original_sig != server_sig);
    let fresh_sig = client.approve(&server_code);
    assert!(fresh_sig != client_sig);
    server.send(&format!("peer {fresh_sig}"));
    let confirmed = server.row("confirmed_existing");
    assert_eq!(confirmed["peer_node"], pair.client.pin);
    assert_eq!(confirmed["revision"], 1);
    assert!(confirmed.get("remote_saved").is_some_and(Value::is_null));
    server.finish(true);
    assert_eq!(stamps(&pair.server), original);
    paired(&pair.server, &pair.client);
    assert!(pair.client.registry("show", 0)["peers"]
        .as_array()
        .unwrap()
        .is_empty());
    client.save(&server_sig, &pair.server, 1);
    paired(&pair.client, &pair.server);

    let mut revoke = pair.revoke_on_server();
    revoke.send(&format!("revoke {}", pair.client.pin));
    let revoked = revoke.row("registry");
    revoke.finish(true);
    assert_eq!(revoked["peers"][0]["state"], "revoked");
    Process::spawn(&mut accept(&pair, "1")).finish(false);
    Process::spawn(&mut accept(&pair, "2")).finish(false);
    assert_eq!(pair.server.registry("show", 2), revoked);
}
