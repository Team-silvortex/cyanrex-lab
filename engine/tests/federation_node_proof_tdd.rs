#![cfg(target_os = "linux")]
//! Two fresh, independent local identities. No network, account, host or application database.
use cyanrex_engine::services::{
    federation_discovery::{DiscoveryPolicy, NodeFingerprint, PeerAdvertisement, ProtocolRange},
    federation_identity::{
        create_node_identity,
        proof::{ProofChallenge, ProofError},
        NodeIdentityError, NodePublicIdentity,
    },
};
use std::{fs, os::unix::fs::PermissionsExt, path::PathBuf};

#[path = "federation_node_proof_tdd/interop.rs"]
mod interop;
#[path = "federation_node_proof_tdd/tls.rs"]
mod tls;
#[path = "federation_node_proof_tdd/tls_fixture.rs"]
mod tls_fixture;

struct Node {
    dir: PathBuf,
    identity: NodePublicIdentity,
}

impl Node {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("cyanrex-proof-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();
        let identity = create_node_identity(&dir).unwrap();
        Self { dir, identity }
    }

    fn pin(&self) -> &NodeFingerprint {
        self.identity.fingerprint()
    }

    fn begin(&self, other: &Self) -> ProofChallenge {
        ProofChallenge::begin(&self.identity, other.pin(), 3).unwrap()
    }
}

impl Drop for Node {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.dir).unwrap();
    }
}

#[test]
fn both_sides_verify_the_same_round_without_promoting_a_discovery_claim() {
    let (a, b) = (Node::new(), Node::new());
    let advert = serde_json::json!({
        "schema_version": 1,
        "node_fingerprint": b.pin().as_str(),
        "authority_id": "8b075b0b-8118-4c37-9224-337ba22f40c6",
        "protocol": {"min": 2, "max": 4},
        "offered_capabilities": [], "required_capabilities": [],
        "issued_at": 1000, "expires_at": 1100,
        "hints": [{"kind": "direct", "address": "192.168.1.7:4433"}]
    });
    let policy = DiscoveryPolicy::new(
        a.pin().clone(),
        ProtocolRange::new(1, 3).unwrap(),
        vec![],
        vec![],
    )
    .unwrap();
    let candidate = PeerAdvertisement::parse(&serde_json::to_vec(&advert).unwrap())
        .unwrap()
        .select(&policy, 1010)
        .unwrap();
    let before = candidate.clone();
    assert_eq!(candidate.claimed_node(), b.pin());
    let left =
        ProofChallenge::begin(&a.identity, candidate.claimed_node(), candidate.protocol()).unwrap();
    let right = b.begin(&a);
    let challenge = *left.as_bytes();
    let (pending_a, signature_a) = left.respond(&a.dir, right.as_bytes()).unwrap();
    let (pending_b, signature_b) = right.respond(&b.dir, &challenge).unwrap();
    let seen_by_a = pending_a.verify(&signature_b).unwrap();
    let seen_by_b = pending_b.verify(&signature_a).unwrap();
    assert_eq!(seen_by_a.local(), &a.identity);
    assert_eq!(seen_by_a.peer(), &b.identity);
    assert_eq!(seen_by_b.local(), &b.identity);
    assert_eq!(seen_by_b.peer(), &a.identity);
    assert_eq!((seen_by_a.protocol(), seen_by_b.protocol()), (3, 3));
    assert_eq!(seen_by_a.comparison_code(), seen_by_b.comparison_code());
    assert_eq!(seen_by_a.comparison_code().len(), 64);
    assert_eq!(candidate, before);
    for node in [a, b] {
        assert_eq!(fs::read_dir(&node.dir).unwrap().count(), 1);
    }
}

#[test]
fn reject_self_zero_protocol_wrong_pin_target_or_negotiation_before_opening_any_key() {
    let (a, b, c) = (Node::new(), Node::new(), Node::new());
    assert!(matches!(
        ProofChallenge::begin(&a.identity, a.pin(), 1),
        Err(ProofError::InvalidIntent)
    ));
    assert!(matches!(
        ProofChallenge::begin(&a.identity, b.pin(), 0),
        Err(ProofError::InvalidIntent)
    ));
    for bad in [
        a.begin(&b),
        c.begin(&a),
        b.begin(&c),
        ProofChallenge::begin(&b.identity, a.pin(), 2).unwrap(),
    ] {
        assert!(matches!(
            a.begin(&b).respond(&a.dir.join("missing"), bad.as_bytes()),
            Err(ProofError::InvalidChallenge)
        ));
    }
}

#[test]
fn a_replayed_pair_of_peer_messages_cannot_complete_a_new_round() {
    let (a, b) = (Node::new(), Node::new());
    let old = a.begin(&b);
    let remote = b.begin(&a);
    let recorded = *remote.as_bytes();
    let (_, signature) = remote.respond(&b.dir, old.as_bytes()).unwrap();
    let fresh = a.begin(&b);
    assert_ne!(fresh.as_bytes(), old.as_bytes());
    let (pending, _) = fresh.respond(&a.dir, &recorded).unwrap();
    assert!(matches!(
        pending.verify(&signature),
        Err(ProofError::InvalidProof)
    ));
}

#[test]
fn reflected_or_corrupted_signatures_and_partial_or_extra_bytes_are_rejected() {
    let (a, b) = (Node::new(), Node::new());
    for case in 0..4 {
        let left = a.begin(&b);
        let right = b.begin(&a);
        let challenge = *left.as_bytes();
        let (pending, own) = left.respond(&a.dir, right.as_bytes()).unwrap();
        let (_, other) = right.respond(&b.dir, &challenge).unwrap();
        let mut bytes = other.to_vec();
        match case {
            0 => bytes.copy_from_slice(&own),
            1 => bytes[17] ^= 1,
            2 => bytes.truncate(63),
            _ => bytes.push(0),
        }
        assert!(matches!(
            pending.verify(&bytes),
            Err(ProofError::InvalidProof)
        ));
    }
}

#[test]
fn local_signer_must_still_match_the_selected_identity_and_private_storage_policy() {
    let (a, b) = (Node::new(), Node::new());
    let remote = b.begin(&a);
    assert!(matches!(
        a.begin(&b).respond(&b.dir, remote.as_bytes()),
        Err(ProofError::Identity(NodeIdentityError::InvalidKey))
    ));
    let key = a.dir.join("node-identity-v1.pk8");
    fs::set_permissions(&key, fs::Permissions::from_mode(0o600)).unwrap();
    assert!(matches!(
        a.begin(&b).respond(&a.dir, remote.as_bytes()),
        Err(ProofError::Identity(NodeIdentityError::StorageRejected))
    ));
    fs::set_permissions(&key, fs::Permissions::from_mode(0o400)).unwrap();
    fs::write(a.dir.join("node-identity-v1.pending"), []).unwrap();
    assert!(matches!(
        a.begin(&b).respond(&a.dir, remote.as_bytes()),
        Err(ProofError::Identity(NodeIdentityError::StorageRejected))
    ));
}
