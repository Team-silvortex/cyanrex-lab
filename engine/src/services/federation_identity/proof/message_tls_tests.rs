//! Only disposable identities, an in-memory duplex stream and the test CA.
use super::*;
use crate::services::federation_identity::{
    create_node_identity,
    proof::tls::{self, Progress, TlsPeerProof, TlsProof},
    tests::Fixture,
};
use rustls::{
    version::{TLS12, TLS13},
    Connection, SupportedProtocolVersion,
};
use std::{net::IpAddr, sync::Arc, time::Duration};
use tokio::io::{duplex, DuplexStream};
use tokio_rustls::{TlsAcceptor, TlsConnector};

#[allow(dead_code)]
#[path = "../../../bin/cyanrex-platform/serve_loopback/tls/tests/material.rs"]
mod material;
use material::Material;

type Stream = TlsStream<DuplexStream>;
const PROTOCOL: u16 = 3;

async fn connect(initiator: &TlsConnector, responder: &TlsAcceptor) -> (Stream, Stream) {
    let (left, right) = duplex(8192);
    let name = IpAddr::from([127, 0, 0, 1]).into();
    let (client, server) =
        tokio::try_join!(initiator.connect(name, left), responder.accept(right)).unwrap();
    (client.into(), server.into())
}

async fn streams(
    material: &Material,
    version: &'static SupportedProtocolVersion,
    protocol: &[u8],
) -> (Stream, Stream) {
    let client = material.client_versions(true, vec![protocol.to_vec()], &[version]);
    let mut server = material.raw_server_config();
    let config = Arc::make_mut(&mut server);
    config.alpn_protocols = vec![protocol.to_vec()];
    config.send_tls13_tickets = 0;
    connect(&client.into(), &server.into()).await
}

struct Node(Fixture, NodePublicIdentity);

impl Node {
    fn new() -> Self {
        let dir = Fixture::new();
        let local = create_node_identity(&dir.0).unwrap();
        Pairings::initialize(&dir.0, local.fingerprint()).unwrap();
        Self(dir, local)
    }

    fn pin(&self) -> &NodeFingerprint {
        self.1.fingerprint()
    }

    fn dir(&self) -> &Path {
        &self.0 .0
    }

    fn link(&self, other: &Node) -> Result<Link, ()> {
        Link::open(self.dir(), self.pin(), other.pin(), PROTOCOL)
    }
}

fn advance<'a>(round: TlsProof<'a>, challenge: &[u8]) -> (TlsProof<'a>, Vec<u8>) {
    let (Progress::More(next), output) = round.receive(challenge).unwrap() else {
        panic!()
    };
    (next, output)
}

fn finish(round: TlsProof<'_>, response: &[u8]) -> TlsPeerProof {
    let (Progress::Complete(report), _) = round.receive(response).unwrap() else {
        panic!()
    };
    report
}

// Pair on a separate F2c connection, just as for an existing desktop pairing.
async fn pair(a: &Node, b: &Node, material: &Material) {
    let (TlsStream::Client(client), TlsStream::Server(server)) =
        streams(material, &TLS13, tls::ALPN).await
    else {
        panic!()
    };
    let (left, first) = TlsProof::begin(
        Connection::Client(client.into_inner().1),
        a.dir(),
        &a.1,
        b.pin(),
        PROTOCOL,
    )
    .unwrap();
    let (right, second) = TlsProof::begin(
        Connection::Server(server.into_inner().1),
        b.dir(),
        &b.1,
        a.pin(),
        PROTOCOL,
    )
    .unwrap();
    let (left, answer_a) = advance(left, &second);
    let (right, answer_b) = advance(right, &first);
    let a_proof = finish(left, &answer_b);
    let b_proof = finish(right, &answer_a);
    let code = a_proof.comparison_code().to_owned();
    let (left, signed_a) = a_proof
        .approve(a.dir(), b.pin(), PROTOCOL, b_proof.comparison_code())
        .unwrap();
    let (right, signed_b) = b_proof.approve(b.dir(), a.pin(), PROTOCOL, &code).unwrap();
    Pairings::read(a.dir())
        .unwrap()
        .pair(a.dir(), left.verify(&signed_b).unwrap())
        .unwrap();
    Pairings::read(b.dir())
        .unwrap()
        .pair(b.dir(), right.verify(&signed_a).unwrap())
        .unwrap();
}

#[tokio::test]
async fn pin_protocol_and_the_entire_registry_are_bound_until_completion() {
    let material = Material::new();
    let (a, b, c) = (Node::new(), Node::new(), Node::new());
    assert!(a.link(&b).is_err());
    pair(&a, &b, &material).await;
    let first = a.link(&b).unwrap();
    first.check().unwrap();
    assert!(Link::open(a.dir(), b.pin(), b.pin(), PROTOCOL).is_err());
    assert!(Link::open(a.dir(), c.pin(), b.pin(), PROTOCOL).is_err());
    assert!(Link::open(a.dir(), a.pin(), b.pin(), PROTOCOL + 1).is_err());
    pair(&a, &c, &material).await;
    assert!(first.check().is_err());
    let fresh = a.link(&b).unwrap();
    Pairings::read(a.dir())
        .unwrap()
        .revoke(a.dir(), b.pin())
        .unwrap();
    assert!(fresh.check().is_err());
    assert!(a.link(&b).is_err());
    let before = b.link(&a).unwrap();
    let rotated = Pairings::read(b.dir())
        .unwrap()
        .rotate_local_key(b.dir())
        .unwrap();
    assert!(before.check().is_err());
    assert!(Link::open(b.dir(), rotated.local().fingerprint(), a.pin(), PROTOCOL).is_err());
}

#[test]
fn neither_direction_can_reuse_a_proof_on_another_channel_or_for_another_device() {
    let (a, b, other) = (Node::new(), Node::new(), Node::new());
    let mut round = Round {
        domain: DOMAIN,
        exporter: Zeroizing::new([1; 32]),
        scope: &[2; 32],
        client_key: a.1.public_key(),
        server_key: b.1.public_key(),
        client_nonce: [3; 32],
        server_nonce: [4; 32],
        protocol: PROTOCOL,
    };
    let proof = storage::sign_proof(a.dir(), &a.1, &round.transcript(false)).unwrap();
    round.verify(false, &proof).unwrap();
    let original = round.transcript(false);
    round.domain = GROUP_DOMAIN;
    assert!(round.verify(false, &proof).is_err());
    round.domain = DOMAIN;
    assert!(round.transcript(true).as_bytes() != original.as_bytes());
    round.server_key = other.1.public_key();
    assert!(round.verify(false, &proof).is_err());
    round.server_key = b.1.public_key();
    round.protocol += 1;
    assert!(round.verify(false, &proof).is_err());
    round.protocol = PROTOCOL;
    round.client_nonce[0] ^= 1;
    assert!(round.verify(false, &proof).is_err());
    round.client_nonce[0] ^= 1;
    round.server_nonce[0] ^= 1;
    assert!(round.verify(false, &proof).is_err());
    round.server_nonce[0] ^= 1;
    round.exporter[0] ^= 1;
    assert!(round.verify(false, &proof).is_err());
}

#[tokio::test]
async fn group_text_needs_its_own_paired_channel_and_exact_groups() {
    let material = Material::new();
    let (a, b) = (Node::new(), Node::new());
    pair(&a, &b, &material).await;
    let (left, right) = (a.link(&b).unwrap(), b.link(&a).unwrap());
    for (alpn, remote, success) in [
        (GROUP_ALPN, 5, true),
        (GROUP_ALPN, 6, false),
        (ALPN, 5, false),
    ] {
        let (mut client, mut server) = streams(&material, &TLS13, alpn).await;
        let scope = [remote; 32];
        let (l, r) = tokio::time::timeout(Duration::from_secs(5), async {
            tokio::join!(
                async {
                    let result = left.prove_group(&mut client, &[5; 32], false).await;
                    drop(client);
                    result
                },
                async {
                    let result = right.prove_group(&mut server, &scope, true).await;
                    drop(server);
                    result
                }
            )
        })
        .await
        .unwrap();
        assert_eq!((l.is_ok(), r.is_ok()), (success, success));
    }
    let (mut client, mut server) = streams(&material, &TLS13, GROUP_ALPN).await;
    assert!(left.prove(&mut client, &[5; 32], false).await.is_err());
    assert!(right.prove(&mut server, &[5; 32], true).await.is_err());
}

#[tokio::test]
async fn mutual_proof_consumes_only_its_frames_and_requires_the_exact_scope() {
    let material = Material::new();
    let (a, b) = (Node::new(), Node::new());
    pair(&a, &b, &material).await;
    let (left, right) = (a.link(&b).unwrap(), b.link(&a).unwrap());
    for remote in [1, 2] {
        let (mut client, mut server) = streams(&material, &TLS13, ALPN).await;
        let both = async {
            tokio::join!(
                async {
                    left.prove(&mut client, &[1; 32], false).await?;
                    assert_eq!(client.read_u8().await.unwrap(), 7);
                    Ok::<(), ()>(())
                },
                async {
                    let scope = [remote; 32];
                    let result = right.prove(&mut server, &scope, true).await;
                    if result.is_ok() {
                        server.write_u8(7).await.unwrap();
                        server.flush().await.unwrap();
                    }
                    drop(server);
                    result
                }
            )
        };
        let (l, r) = tokio::time::timeout(Duration::from_secs(5), both)
            .await
            .unwrap();
        assert_eq!((l.is_ok(), r.is_ok()), (remote == 1, remote == 1));
    }
}

#[tokio::test]
async fn exporter_rejects_wrong_channel_role_version_protocol_and_resumption() {
    let material = Material::new();
    for (version, alpn) in [(&TLS12, ALPN), (&TLS13, tls::ALPN)] {
        let (mut client, mut server) = streams(&material, version, alpn).await;
        assert!(binding(&mut client, false, ALPN).is_err());
        assert!(binding(&mut server, true, ALPN).is_err());
    }
    let initiator = TlsConnector::from(material.client_config(true, vec![ALPN.to_vec()]));
    let mut config = material.raw_server_config();
    Arc::make_mut(&mut config).alpn_protocols = vec![ALPN.to_vec()];
    let responder = TlsAcceptor::from(config);
    let (mut client, mut server) = connect(&initiator, &responder).await;
    assert!(binding(&mut client, true, ALPN).is_err());
    assert!(binding(&mut server, false, ALPN).is_err());
    server.write_all(&[1, 2]).await.unwrap();
    server.flush().await.unwrap();
    // Process the session tickets, leaving pending plaintext on the first connection.
    assert_eq!(client.read_u8().await.unwrap(), 1);
    assert!(binding(&mut client, false, ALPN).is_err());
    let (mut client, mut server) = connect(&initiator, &responder).await;
    assert_eq!(
        client.get_ref().1.handshake_kind(),
        Some(HandshakeKind::Resumed)
    );
    assert!(binding(&mut client, false, ALPN).is_err());
    assert!(binding(&mut server, true, ALPN).is_err());
}
