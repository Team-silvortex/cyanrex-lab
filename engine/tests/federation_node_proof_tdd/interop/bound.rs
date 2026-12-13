//! Independent TLS peer. Keep the actual TLS end points fixed when changing a signed field.
use super::super::tls_fixture::pair;
use super::*;
use cyanrex_engine::services::federation_identity::proof::{
    tls::{Progress, TlsPeerProof, TlsProof, ALPN},
    ProofError,
};
use rustls::{version::TLS13, Connection};
use std::io::{Read, Write};
use zeroize::Zeroizing;

const BOUND_DOMAIN: &[u8] = b"cyanrex.federation.node-proof.v2\0ed25519\0";
const BOUND_COMPARISON: &[u8] = b"cyanrex.federation.node-comparison.v2\0";
const APPROVAL_DOMAIN: &[u8] = b"cyanrex.federation.pairing-approval.v1\0ed25519\0";

fn binding(connection: &Connection) -> Zeroizing<[u8; 32]> {
    connection
        .export_keying_material(
            Zeroizing::new([0; 32]),
            b"EXPORTER-Channel-Binding",
            Some(b""),
        )
        .unwrap()
}

fn decrypt<const N: usize>(server: &mut Connection, mut wire: &[u8], closed: bool) -> [u8; N] {
    while !wire.is_empty() {
        assert!(server.read_tls(&mut wire).unwrap() > 0);
        server.process_new_packets().unwrap();
    }
    let state = server.process_new_packets().unwrap();
    assert_eq!(state.peer_has_closed(), closed);
    assert_eq!(state.plaintext_bytes_to_read(), N);
    let mut plaintext = [0; N];
    server.reader().read_exact(&mut plaintext).unwrap();
    plaintext
}

fn encrypt(server: &mut Connection, plaintext: &[u8], close: bool) -> Vec<u8> {
    server.writer().write_all(plaintext).unwrap();
    if close {
        server.send_close_notify();
    }
    let mut records = Vec::new();
    while server.wants_write() {
        assert!(server.write_tls(&mut records).unwrap() > 0);
    }
    records
}

fn open(node: &Node) -> (TlsProof<'_>, Connection, [u8; 103]) {
    let (client, mut server) = pair(&TLS13, Some(ALPN));
    let pin = PEER_PIN.parse().unwrap();
    let (round, outbound) =
        TlsProof::begin(client, &node.dir, &node.identity, &pin, 0x1234).unwrap();
    let local = decrypt::<103>(&mut server, &outbound, false);
    assert_eq!(&local[..7], b"CXNP\x02\x12\x34");
    assert_eq!(&local[7..39], node.identity.public_key());
    assert_eq!(HEXLOWER.encode(&local[39..71]), PEER_PIN);
    assert!(local[71..].iter().any(|&byte| byte != 0));
    (round, server, local)
}

fn completed_round(node: &Node) -> (TlsPeerProof, String) {
    let (round, mut server, client_frame) = open(node);
    let exporter = binding(&server);
    let peer = peer();
    let mut server_frame = peer_frame(node, &peer);
    server_frame[4] = 2;

    let challenge = encrypt(&mut server, &server_frame, false);
    let (progress, outbound) = round.receive(&challenge).unwrap();
    let Progress::More(pending) = progress else {
        panic!("challenge alone must not finish the proof");
    };
    let inbound = Zeroizing::new(
        [
            BOUND_DOMAIN,
            b"S",
            &exporter[..],
            &server_frame,
            &client_frame,
        ]
        .concat(),
    );
    let response = encrypt(&mut server, peer.sign(&inbound).as_ref(), true);
    let signature = decrypt::<64>(&mut server, &outbound, true);
    let signed = Zeroizing::new(
        [
            BOUND_DOMAIN,
            b"C",
            &exporter[..],
            &client_frame,
            &server_frame,
        ]
        .concat(),
    );
    UnparsedPublicKey::new(&ED25519, node.identity.public_key())
        .verify(&signed, &signature)
        .unwrap();

    let (progress, remaining) = pending.receive(&response).unwrap();
    let Progress::Complete(report) = progress else {
        panic!("valid signature and close must finish the proof");
    };
    assert!(remaining.is_empty());
    assert_eq!(report.peer().fingerprint().as_str(), PEER_PIN);
    assert_eq!(report.protocol(), 0x1234);
    let comparison = Zeroizing::new(
        [
            BOUND_COMPARISON,
            &exporter[..],
            &client_frame,
            &server_frame,
        ]
        .concat(),
    );
    let code = HEXLOWER.encode(digest(&SHA256, &comparison).as_ref());
    assert!(report.comparison_code() == code);
    (report, code)
}

#[test]
fn independent_tls_peer_checks_roles_both_signatures_and_client_first_comparison() {
    let node = Node::new();
    let (report, _) = completed_round(&node);
    assert!(report.local() == &node.identity);
}

fn approval(signer: &[u8], recipient: &[u8], code: &str) -> Vec<u8> {
    assert_eq!((signer.len(), recipient.len(), code.len()), (32, 32, 64));
    [
        APPROVAL_DOMAIN,
        b"\x12\x34",
        signer,
        recipient,
        code.as_bytes(),
    ]
    .concat()
}

#[test]
fn independent_peer_verifies_both_approvals_after_tls_shutdown() {
    let node = Node::new();
    let peer = peer();
    let pin = PEER_PIN.parse().unwrap();
    let (report, code) = completed_round(&node);
    let (pending, signature) = report.approve(&node.dir, &pin, 0x1234, &code).unwrap();
    assert_eq!(signature.len(), 64);

    let local = node.identity.public_key();
    let remote = peer.public_key().as_ref();
    let outbound = approval(local, remote, &code);
    let inbound = approval(remote, local, &code);
    let verifier = UnparsedPublicKey::new(&ED25519, local);
    verifier.verify(&outbound, &signature).unwrap();
    assert!(verifier.verify(&inbound, &signature).is_err());

    let mutual = pending.verify(peer.sign(&inbound).as_ref()).unwrap();
    assert!(mutual.local() == &node.identity);
    assert!(mutual.peer().public_key().as_slice() == remote);
    assert_eq!(mutual.protocol(), 0x1234);
    assert!(mutual.comparison_code() == code);
}

#[test]
fn genuine_peer_approval_requires_the_exact_domain_direction_protocol_and_round() {
    let node = Node::new();
    let peer = peer();
    let pin = PEER_PIN.parse().unwrap();
    let local = node.identity.public_key();
    let remote = peer.public_key().as_ref();
    for field in ["domain", "direction", "protocol", "comparison"] {
        let (report, code) = completed_round(&node);
        let (pending, _) = report.approve(&node.dir, &pin, 0x1234, &code).unwrap();
        let mut message = approval(remote, local, &code);
        match field {
            "domain" => message[0] ^= 1,
            "direction" => message = approval(local, remote, &code),
            "protocol" => message[APPROVAL_DOMAIN.len()] ^= 1,
            "comparison" => {
                let last = message.last_mut().unwrap();
                *last = if *last == b'0' { b'1' } else { b'0' };
            }
            _ => unreachable!(),
        }
        assert!(
            matches!(
                pending.verify(peer.sign(&message).as_ref()),
                Err(ProofError::InvalidApproval)
            ),
            "{field}"
        );
    }
}

#[test]
fn same_challenges_signed_with_another_tls_exporter_are_rejected_on_the_original_connection() {
    let node = Node::new();
    let (round, mut server, client_frame) = open(&node);
    let (_, other_server) = pair(&TLS13, Some(ALPN));
    let other = binding(&other_server);
    assert!(other[..] != binding(&server)[..]);
    let peer = peer();
    let mut server_frame = peer_frame(&node, &peer);
    server_frame[4] = 2;
    let signed =
        Zeroizing::new([BOUND_DOMAIN, b"S", &other[..], &server_frame, &client_frame].concat());
    // The original TLS connection protects both messages. Only the signed binding differs.
    let mut response = encrypt(&mut server, &server_frame, false);
    response.extend(encrypt(&mut server, peer.sign(&signed).as_ref(), true));
    assert!(matches!(
        round.receive(&response),
        Err(ProofError::InvalidProof)
    ));
}

#[test]
fn a_genuine_response_for_the_opposite_tls_role_is_rejected() {
    let node = Node::new();
    let (round, mut server, client_frame) = open(&node);
    let exporter = binding(&server);
    let peer = peer();
    let mut server_frame = peer_frame(&node, &peer);
    server_frame[4] = 2;
    let signed = Zeroizing::new(
        [
            BOUND_DOMAIN,
            b"C",
            &exporter[..],
            &server_frame,
            &client_frame,
        ]
        .concat(),
    );
    let mut response = encrypt(&mut server, &server_frame, false);
    response.extend(encrypt(&mut server, peer.sign(&signed).as_ref(), true));
    assert!(matches!(
        round.receive(&response),
        Err(ProofError::InvalidProof)
    ));
}
