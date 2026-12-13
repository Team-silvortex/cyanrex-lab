//! Exercise persisted decisions against actual TLS proofs, separately at each endpoint.
use super::{advance, approvals, finish, pair, reports, Node, TlsPeerProof, ALPN, TLS13};
use cyanrex_engine::services::federation_identity::{
    pairing::{Pairings, PeerState},
    proof::{
        tls::{approval::MutualApproval, TlsProof},
        ProofChallenge, ProofError,
    },
    read_node_identity, NodeIdentityError, NodePublicIdentity,
};

fn initialize(node: &Node) -> Pairings {
    Pairings::initialize(&node.dir, node.pin()).unwrap()
}

fn consent(a: &Node, b: &Node) -> (MutualApproval, MutualApproval) {
    let ((left, sig_a), (right, sig_b)) = approvals(a, b);
    (left.verify(&sig_b).unwrap(), right.verify(&sig_a).unwrap())
}

fn reports_at(a: &Node, b: &Node, protocol: u16) -> (TlsPeerProof, TlsPeerProof) {
    let (client, server) = pair(&TLS13, Some(ALPN));
    let (left, offer_a) = TlsProof::begin(client, &a.dir, &a.identity, b.pin(), protocol).unwrap();
    let (right, offer_b) = TlsProof::begin(server, &b.dir, &b.identity, a.pin(), protocol).unwrap();
    let (left, response_a) = advance(left, &offer_b);
    let (right, response_b) = advance(right, &offer_a);
    (finish(left, &response_b), finish(right, &response_a))
}

fn approval_at(a: &Node, b: &Node, protocol: u16) -> MutualApproval {
    let (left, right) = reports_at(a, b, protocol);
    let code = left.comparison_code().to_owned();
    let (waiting, _) = left
        .approve(&a.dir, b.pin(), protocol, right.comparison_code())
        .unwrap();
    let (_, sig_b) = right.approve(&b.dir, a.pin(), protocol, &code).unwrap();
    waiting.verify(&sig_b).unwrap()
}

#[test]
fn a_persisted_decision_survives_reopening_but_does_not_register_the_other_end() {
    let (a, b) = (Node::new(), Node::new());
    assert!(Pairings::read(&a.dir).is_err());
    assert!(Pairings::initialize(&a.dir, b.pin()).is_err());
    let (initial_a, initial_b) = (initialize(&a), initialize(&b));
    assert_eq!(initial_a.local(), &a.identity);
    assert_eq!(initial_a.revision(), 0);
    assert!(initial_a.peers().is_empty());
    assert!(Pairings::verify_peer(&a.dir, reports(&a, &b).0).is_err());

    let (left, right) = consent(&a, &b);
    let paired = initial_a.pair(&a.dir, left).unwrap();
    assert_eq!(Pairings::read(&a.dir).unwrap(), paired);
    assert_eq!(paired.revision(), 1);
    assert_eq!(paired.peers().len(), 1);
    let peer = paired.find(b.pin()).unwrap();
    assert_eq!(peer.identity(), &b.identity);
    assert_eq!(peer.protocol(), 3);
    assert_eq!(peer.state(), PeerState::Active);
    Pairings::verify_peer(&a.dir, reports(&a, &b).0).unwrap();
    assert_eq!(Pairings::read(&b.dir).unwrap(), initial_b);
    assert!(Pairings::verify_peer(&b.dir, reports(&a, &b).1).is_err());
    initial_b.pair(&b.dir, right).unwrap();
    Pairings::verify_peer(&b.dir, reports(&a, &b).1).unwrap();
    assert!(Pairings::initialize(&a.dir, a.pin()).is_err());
    assert_eq!(Pairings::read(&a.dir).unwrap(), paired);
}

#[test]
fn local_identity_and_exact_protocol_must_match_even_when_the_peer_is_known() {
    let (a, b, c) = (Node::new(), Node::new(), Node::new());
    let book_a = initialize(&a);
    let book_c = initialize(&c);
    assert!(book_a.pair(&c.dir, consent(&c, &b).0).is_err());
    assert!(book_a.pair(&a.dir, consent(&c, &b).0).is_err());
    assert!(book_a.rotate_local_key(&c.dir).is_err());
    assert_eq!(Pairings::read(&c.dir).unwrap(), book_c);
    assert_eq!(Pairings::read(&a.dir).unwrap(), book_a);
    let paired = book_a.pair(&a.dir, consent(&a, &b).0).unwrap();
    for protocol in [2, 4] {
        assert!(Pairings::verify_peer(&a.dir, reports_at(&a, &b, protocol).0).is_err());
    }
    assert!(Pairings::verify_peer(&a.dir, reports(&c, &b).0).is_err());
    assert!(Pairings::verify_peer(&a.dir, reports(&a, &c).0).is_err());
    assert_eq!(Pairings::read(&a.dir).unwrap(), paired);
}

#[test]
fn stale_snapshots_cannot_change_even_an_unrelated_record_or_rotate_the_local_key() {
    let (a, b, c, d) = (Node::new(), Node::new(), Node::new(), Node::new());
    let stale = initialize(&a).pair(&a.dir, consent(&a, &b).0).unwrap();
    let latest = stale.pair(&a.dir, consent(&a, &c).0).unwrap();
    assert!(stale.pair(&a.dir, consent(&a, &d).0).is_err());
    assert!(stale.revoke(&a.dir, b.pin()).is_err());
    assert!(stale.rotate_local_key(&a.dir).is_err());
    assert!(stale
        .rotate_peer_key(&a.dir, b.pin(), consent(&a, &d).0)
        .is_err());
    assert_eq!(read_node_identity(&a.dir).unwrap(), a.identity);
    assert_eq!(Pairings::read(&a.dir).unwrap(), latest);
}

#[test]
fn offline_revocation_blocks_held_evidence_and_future_replacement_or_reenrollment() {
    let (a, b, c) = (Node::new(), Node::new(), Node::new());
    let paired = initialize(&a).pair(&a.dir, consent(&a, &b).0).unwrap();
    let held = consent(&a, &b).0;
    let proof = reports(&a, &b).0;
    let revoked = paired.revoke(&a.dir, b.pin()).unwrap();
    assert_eq!(revoked.revision(), paired.revision() + 1);
    assert_eq!(revoked.find(b.pin()).unwrap().state(), PeerState::Revoked);
    assert!(Pairings::verify_peer(&a.dir, proof).is_err());
    assert!(Pairings::verify_peer(&a.dir, reports(&a, &b).0).is_err());
    assert!(revoked.pair(&a.dir, held).is_err());
    assert!(revoked.pair(&a.dir, consent(&a, &b).0).is_err());
    assert!(revoked.revoke(&a.dir, b.pin()).is_err());
    assert!(revoked.revoke(&a.dir, c.pin()).is_err());
    assert!(revoked
        .rotate_peer_key(&a.dir, b.pin(), consent(&a, &c).0)
        .is_err());
    assert_eq!(Pairings::read(&a.dir).unwrap(), revoked);
    let latest = revoked.pair(&a.dir, consent(&a, &c).0).unwrap();
    assert!(latest
        .rotate_peer_key(&a.dir, c.pin(), consent(&a, &b).0)
        .is_err());
    assert_eq!(Pairings::read(&a.dir).unwrap(), latest);
}

#[test]
fn peer_rotation_requires_a_distinct_unused_key_and_does_not_downgrade_protocol() {
    let (a, b, c, d) = (Node::new(), Node::new(), Node::new(), Node::new());
    let first = initialize(&a).pair(&a.dir, consent(&a, &b).0).unwrap();
    let paired = first.pair(&a.dir, consent(&a, &c).0).unwrap();
    assert!(paired.pair(&a.dir, consent(&a, &b).0).is_err());
    for pin in [b.pin(), c.pin(), d.pin()] {
        assert!(paired
            .rotate_peer_key(&a.dir, pin, consent(&a, &b).0)
            .is_err());
    }
    assert!(paired
        .rotate_peer_key(&a.dir, d.pin(), consent(&a, &d).0)
        .is_err());
    assert!(paired
        .rotate_peer_key(&a.dir, b.pin(), approval_at(&a, &d, 2))
        .is_err());
    assert!(paired
        .rotate_peer_key(&a.dir, b.pin(), consent(&c, &d).0)
        .is_err());
    assert_eq!(Pairings::read(&a.dir).unwrap(), paired);
    Pairings::verify_peer(&a.dir, reports(&a, &b).0).unwrap();

    let held = reports(&a, &b).0;
    let changed = paired
        .rotate_peer_key(&a.dir, b.pin(), consent(&a, &d).0)
        .unwrap();
    assert_eq!(changed.revision(), paired.revision() + 1);
    assert_eq!(changed.find(b.pin()).unwrap().state(), PeerState::Rotated);
    assert_eq!(changed.find(b.pin()).unwrap().successor(), Some(d.pin()));
    assert_eq!(changed.find(d.pin()).unwrap().state(), PeerState::Active);
    assert_eq!(changed.find(d.pin()).unwrap().successor(), None);
    assert_eq!(
        changed.find(c.pin()).unwrap(),
        paired.find(c.pin()).unwrap()
    );
    assert!(Pairings::verify_peer(&a.dir, held).is_err());
    assert!(Pairings::verify_peer(&a.dir, reports(&a, &b).0).is_err());
    Pairings::verify_peer(&a.dir, reports(&a, &d).0).unwrap();
    assert!(changed.pair(&a.dir, consent(&a, &b).0).is_err());
    assert!(changed
        .rotate_peer_key(&a.dir, d.pin(), consent(&a, &b).0)
        .is_err());
    assert_eq!(Pairings::read(&a.dir).unwrap(), changed);
}

#[test]
fn local_rotation_switches_signers_and_each_side_has_to_confirm_the_new_pair() {
    let (mut a, b, c) = (Node::new(), Node::new(), Node::new());
    let (book_a, book_b) = (initialize(&a), initialize(&b));
    let (left, right) = consent(&a, &b);
    let paired_a = book_a.pair(&a.dir, left).unwrap();
    let paired_b = book_b.pair(&b.dir, right).unwrap();
    let old_pin = a.pin().clone();
    let stale_consent = consent(&a, &c).0;
    let old_proof = reports(&a, &b).0;
    let ((waiting, _), (_, signature)) = approvals(&a, &b);

    let changed = paired_a.rotate_local_key(&a.dir).unwrap();
    assert_eq!(changed.revision(), paired_a.revision() + 1);
    assert_ne!(changed.local(), &a.identity);
    assert_eq!(
        changed.find(b.pin()).unwrap().state(),
        PeerState::NeedsApproval
    );
    assert_eq!(Pairings::read(&a.dir).unwrap(), changed);
    assert!(waiting.verify(&signature).is_err());
    assert!(a.begin(&b).respond(&a.dir, b.begin(&a).as_bytes()).is_err());
    assert!(Pairings::verify_peer(&a.dir, old_proof).is_err());
    assert!(changed.pair(&a.dir, stale_consent).is_err());
    a.identity = read_node_identity(&a.dir).unwrap();
    assert_eq!(changed.local(), &a.identity);
    assert!(Pairings::verify_peer(&a.dir, reports(&a, &b).0).is_err());
    assert!(Pairings::verify_peer(&b.dir, reports(&a, &b).1).is_err());
    assert!(changed.pair(&a.dir, approval_at(&a, &b, 2)).is_err());
    assert_eq!(Pairings::read(&b.dir).unwrap(), paired_b);

    let (new_left, new_right) = consent(&a, &b);
    let repaired = changed.pair(&a.dir, new_left).unwrap();
    assert_eq!(repaired.peers().len(), 1);
    assert_eq!(repaired.find(b.pin()).unwrap().state(), PeerState::Active);
    Pairings::verify_peer(&a.dir, reports(&a, &b).0).unwrap();
    assert!(Pairings::verify_peer(&b.dir, reports(&a, &b).1).is_err());
    let replaced = paired_b
        .rotate_peer_key(&b.dir, &old_pin, new_right)
        .unwrap();
    assert_eq!(replaced.find(&old_pin).unwrap().state(), PeerState::Rotated);
    assert_eq!(replaced.find(&old_pin).unwrap().successor(), Some(a.pin()));
    assert_eq!(replaced.find(a.pin()).unwrap().state(), PeerState::Active);
    assert_eq!(Pairings::read(&b.dir).unwrap(), replaced);
    Pairings::verify_peer(&b.dir, reports(&a, &b).1).unwrap();
}

#[test]
fn successive_local_rotations_keep_tombstones_and_allow_revocation_before_reapproval() {
    let (mut a, b, c, d) = (Node::new(), Node::new(), Node::new(), Node::new());
    let first = initialize(&a).pair(&a.dir, consent(&a, &b).0).unwrap();
    let swapped = first
        .rotate_peer_key(&a.dir, b.pin(), consent(&a, &c).0)
        .unwrap();
    let active = swapped.pair(&a.dir, consent(&a, &d).0).unwrap();
    let revoked = active.revoke(&a.dir, d.pin()).unwrap();
    let changed = revoked.rotate_local_key(&a.dir).unwrap();
    let again = changed.rotate_local_key(&a.dir).unwrap();
    a.identity = read_node_identity(&a.dir).unwrap();
    assert_eq!(again.local(), &a.identity);
    assert_ne!(again.local(), changed.local());
    assert_ne!(again.local(), active.local());
    assert_eq!(again.find(b.pin()).unwrap().state(), PeerState::Rotated);
    assert_eq!(again.find(d.pin()).unwrap().state(), PeerState::Revoked);
    assert_eq!(
        again.find(c.pin()).unwrap().state(),
        PeerState::NeedsApproval
    );
    assert!(again.pair(&a.dir, consent(&a, &b).0).is_err());
    assert!(again.pair(&a.dir, consent(&a, &d).0).is_err());
    let final_book = again.revoke(&a.dir, c.pin()).unwrap();
    assert_eq!(
        final_book.find(c.pin()).unwrap().state(),
        PeerState::Revoked
    );
    assert_eq!(Pairings::read(&a.dir).unwrap(), final_book);
}

#[test]
fn revocation_and_signer_rotation_survive_a_fresh_process() {
    use std::{env, process::Command};
    const TEST: &str =
        "tls::approval::pairing::revocation_and_signer_rotation_survive_a_fresh_process";
    const DIRECTORY: &str = "CYANREX_F2E_TEST_DIRECTORY";
    if let Some(path) = env::var_os(DIRECTORY) {
        let dir = std::path::Path::new(&path);
        let saved = Pairings::read(dir).unwrap();
        assert_eq!(saved.revision(), 3);
        let current = read_node_identity(dir).unwrap();
        assert_eq!(saved.local(), &current);
        assert_eq!(
            current.fingerprint().as_str(),
            env::var("F2E_CURRENT").unwrap()
        );
        let [old] = saved.retired_local_keys() else {
            panic!("expected one retired key")
        };
        assert_eq!(old.fingerprint().as_str(), env::var("F2E_OLD").unwrap());
        let [entry] = saved.peers() else {
            panic!("expected one peer")
        };
        assert_eq!(entry.state(), PeerState::Revoked);
        assert_eq!(entry.successor(), None);
        let peer = entry.identity();
        assert_eq!(peer.fingerprint().as_str(), env::var("F2E_PEER").unwrap());
        // Both challenges are well-formed. Only the current local key can respond.
        let respond = |local: &NodePublicIdentity| {
            let request = ProofChallenge::begin(local, peer.fingerprint(), 3).unwrap();
            let challenge = ProofChallenge::begin(peer, local.fingerprint(), 3).unwrap();
            request.respond(dir, challenge.as_bytes())
        };
        assert!(matches!(
            respond(old),
            Err(ProofError::Identity(NodeIdentityError::InvalidKey))
        ));
        assert!(respond(&current).is_ok());
        return;
    }

    let (a, b) = (Node::new(), Node::new());
    let active = initialize(&a).pair(&a.dir, consent(&a, &b).0).unwrap();
    let revoked = active.revoke(&a.dir, b.pin()).unwrap();
    let changed = revoked.rotate_local_key(&a.dir).unwrap();
    let result = Command::new(env::current_exe().unwrap())
        .args(["--exact", TEST, "--format", "pretty", "--color", "never"])
        .env_clear()
        .env(DIRECTORY, &a.dir)
        .env("F2E_CURRENT", changed.local().fingerprint().as_str())
        .env("F2E_OLD", a.pin().as_str())
        .env("F2E_PEER", b.pin().as_str())
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "fresh process did not confirm rotation"
    );
    let stdout = std::str::from_utf8(&result.stdout).unwrap();
    assert!(stdout.lines().any(|line| line == "running 1 test"));
    assert!(stdout.contains(&format!("test {TEST} ... ok")));
    assert_eq!(Pairings::read(&a.dir).unwrap(), changed);
}

#[test]
fn two_writers_with_the_same_revision_cannot_both_commit() {
    let (a, b, c) = (Node::new(), Node::new(), Node::new());
    let empty = initialize(&a);
    let (left, right) = (consent(&a, &b).0, consent(&a, &c).0);
    let start = std::sync::Barrier::new(2);
    let (result_b, result_c) = std::thread::scope(|scope| {
        let worker = scope.spawn(|| {
            start.wait();
            empty.pair(&a.dir, left)
        });
        start.wait();
        let other = empty.pair(&a.dir, right);
        (worker.join().unwrap(), other)
    });
    assert_ne!(result_b.is_ok(), result_c.is_ok());
    let winner = if result_b.is_ok() { b.pin() } else { c.pin() };
    let committed = result_b.or(result_c).unwrap();
    assert_eq!(committed.revision(), 1);
    assert_eq!(committed.peers().len(), 1);
    assert_eq!(committed.find(winner).unwrap().state(), PeerState::Active);
    assert_eq!(Pairings::read(&a.dir).unwrap(), committed);
}
