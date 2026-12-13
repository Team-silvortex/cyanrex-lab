//! Independent peer fixture. Only the local side uses the production proof codec.
use super::Node;
use cyanrex_engine::services::{
    federation_discovery::NodeFingerprint, federation_identity::proof::ProofChallenge,
};
use data_encoding::HEXLOWER;
use ring::{
    digest::{digest, SHA256},
    signature::{Ed25519KeyPair, KeyPair, UnparsedPublicKey, ED25519},
};

const DOMAIN: &[u8] = b"cyanrex.federation.node-proof.v1\0ed25519\0";
const COMPARISON: &[u8] = b"cyanrex.federation.node-comparison.v1\0";
const PEER_PIN: &str = "0a97ac01acc884bcd8eda07a8af3f3831b5ac576fb731bed06e71ce8b9a573c7";

fn peer() -> Ed25519KeyPair {
    // Published RFC 8032 §7.1 test 1. This fixture stays in memory.
    let seed = HEXLOWER
        .decode(b"9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60")
        .unwrap();
    let public = HEXLOWER
        .decode(b"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")
        .unwrap();
    Ed25519KeyPair::from_seed_and_public_key(&seed, &public).unwrap()
}

fn peer_frame(node: &Node, peer: &Ed25519KeyPair) -> Vec<u8> {
    let mut frame = b"CXNP\x01\x12\x34".to_vec();
    frame.extend_from_slice(peer.public_key().as_ref());
    frame.extend(
        HEXLOWER
            .decode(node.identity.fingerprint().as_str().as_bytes())
            .unwrap(),
    );
    frame.extend(1u8..=32);
    frame
}

#[test]
fn independent_peer_verifies_both_directions_and_same_round_comparison() {
    let node = Node::new();
    let peer = peer();
    let pin: NodeFingerprint = PEER_PIN.parse().unwrap();
    let challenge = ProofChallenge::begin(&node.identity, &pin, 0x1234).unwrap();
    let local = *challenge.as_bytes();
    assert_eq!(local.len(), 103);
    assert_eq!(&local[..7], b"CXNP\x01\x12\x34");
    assert_eq!(&local[7..39], node.identity.public_key());
    assert_eq!(HEXLOWER.encode(&local[39..71]), PEER_PIN);
    assert!(local[71..].iter().any(|&byte| byte != 0));

    let remote = peer_frame(&node, &peer);
    let (pending, signature) = challenge.respond(&node.dir, &remote).unwrap();
    let local_key = UnparsedPublicKey::new(&ED25519, node.identity.public_key());
    let outbound = [DOMAIN, &local, &remote].concat();
    let inbound = [DOMAIN, &remote, &local].concat();
    local_key.verify(&outbound, &signature).unwrap();
    assert!(local_key.verify(&inbound, &signature).is_err());

    let report = pending.verify(peer.sign(&inbound).as_ref()).unwrap();
    assert_eq!(
        report.peer().public_key().as_slice(),
        peer.public_key().as_ref()
    );
    assert_eq!(report.peer().fingerprint(), &pin);
    assert_eq!(report.protocol(), 0x1234);
    let mut frames = [local.as_slice(), remote.as_slice()];
    frames.sort_unstable();
    let comparison = digest(&SHA256, &[COMPARISON, frames[0], frames[1]].concat());
    assert_eq!(
        report.comparison_code(),
        HEXLOWER.encode(comparison.as_ref())
    );
}

#[test]
fn genuine_peer_signatures_over_other_transcripts_are_rejected() {
    let node = Node::new();
    let peer = peer();
    let pin = PEER_PIN.parse().unwrap();
    let remote = peer_frame(&node, &peer);
    // Alter the domain or one signed field of either frame, before signing with the correct key.
    let fields = [4, 5, 7, 39, 71, 102];
    for offset in std::iter::once(0).chain(
        [0, 103]
            .into_iter()
            .flat_map(|base| fields.map(|i| DOMAIN.len() + base + i)),
    ) {
        let challenge = ProofChallenge::begin(&node.identity, &pin, 0x1234).unwrap();
        let mut transcript = [DOMAIN, &remote, challenge.as_bytes()].concat();
        let (pending, _) = challenge.respond(&node.dir, &remote).unwrap();
        transcript[offset] ^= 1;
        assert!(
            pending.verify(peer.sign(&transcript).as_ref()).is_err(),
            "offset {offset}"
        );
    }
}

#[path = "interop/bound.rs"]
mod bound;
