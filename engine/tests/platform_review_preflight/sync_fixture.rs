//! Independent, disposable Linux node directories. Each sync uses a fresh
//! authenticated TLS connection over memory, never the pairing channel.
use cyanrex_engine::services::{
    federation_discovery::NodeFingerprint,
    federation_identity::{
        create_node_identity,
        pairing::{Pairings, PeerState},
        proof::tls::{Progress, TlsPeerProof, TlsProof, ALPN},
        NodePublicIdentity,
    },
};
use rustls::{client::Resumption, server::NoServerSessionStorage, version::TLS13, HandshakeKind};
use std::{fs, net::IpAddr, os::unix::fs::DirBuilderExt, path::PathBuf, sync::Arc, time::Duration};
use tokio::io::DuplexStream;
use tokio_rustls::{TlsAcceptor, TlsConnector, TlsStream};

#[allow(dead_code)]
#[path = "../federation_node_proof_tdd/tls_fixture.rs"]
mod tls;

pub(super) const PROTOCOL: u16 = 3;

pub(super) struct Pair {
    pub source: Node,
    pub replica: Node,
}

struct PrivateDir(PathBuf);

impl Drop for PrivateDir {
    fn drop(&mut self) {
        if fs::remove_dir_all(&self.0).is_err() {
            eprintln!("disposable sync identity cleanup failed");
        }
    }
}

pub(super) struct Node {
    pub dir: PathBuf,
    pub identity: NodePublicIdentity,
    _owned: PrivateDir,
}

impl Node {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("cyanrex-sync-{}", uuid::Uuid::new_v4()));
        fs::DirBuilder::new().mode(0o700).create(&dir).unwrap();
        let owned = PrivateDir(dir.clone());
        let identity = create_node_identity(&dir).unwrap();
        Self {
            dir,
            identity,
            _owned: owned,
        }
    }

    pub(super) fn pin(&self) -> &NodeFingerprint {
        self.identity.fingerprint()
    }
}

fn respond<'a>(proof: TlsProof<'a>, offer: &[u8]) -> (TlsProof<'a>, Vec<u8>) {
    let (Progress::More(next), reply) = proof.receive(offer).unwrap() else {
        panic!("premature node proof");
    };
    (next, reply)
}

fn finish(proof: TlsProof<'_>, reply: &[u8]) -> TlsPeerProof {
    let (Progress::Complete(report), output) = proof.receive(reply).unwrap() else {
        panic!("incomplete node proof");
    };
    assert!(output.is_empty());
    report
}

pub(super) fn paired() -> Pair {
    let (a, b) = (Node::new(), Node::new());
    let book_a = Pairings::initialize(&a.dir, a.pin()).unwrap();
    let book_b = Pairings::initialize(&b.dir, b.pin()).unwrap();
    let (client, server) = tls::pair(&TLS13, Some(ALPN));
    let (left, x) = TlsProof::begin(server, &a.dir, &a.identity, b.pin(), PROTOCOL).unwrap();
    let (right, y) = TlsProof::begin(client, &b.dir, &b.identity, a.pin(), PROTOCOL).unwrap();
    let (left, from_a) = respond(left, &y);
    let (right, from_b) = respond(right, &x);
    let left = finish(left, &from_b);
    let right = finish(right, &from_a);
    let code_a = left.comparison_code().to_owned();
    let (left, sig_a) = left
        .approve(&a.dir, b.pin(), PROTOCOL, right.comparison_code())
        .unwrap();
    let (right, sig_b) = right.approve(&b.dir, a.pin(), PROTOCOL, &code_a).unwrap();
    book_a.pair(&a.dir, left.verify(&sig_b).unwrap()).unwrap();
    book_b.pair(&b.dir, right.verify(&sig_a).unwrap()).unwrap();
    for (local, remote) in [(&a, &b), (&b, &a)] {
        let book = Pairings::read(&local.dir).unwrap();
        let peer = book.find(remote.pin()).unwrap();
        assert_eq!(peer.state(), PeerState::Active);
        assert_eq!(peer.protocol(), PROTOCOL);
    }
    Pair {
        source: a,
        replica: b,
    }
}

pub(super) async fn pipes(alpn: &[u8]) -> (TlsStream<DuplexStream>, TlsStream<DuplexStream>) {
    let (mut client, mut server) = tls::configs(&TLS13, Some(alpn));
    Arc::make_mut(&mut client).resumption = Resumption::disabled();
    Arc::make_mut(&mut server).session_storage = Arc::new(NoServerSessionStorage {});
    Arc::make_mut(&mut server).send_tls13_tickets = 0;
    let listener = TlsAcceptor::from(server);
    let dialer = TlsConnector::from(client);
    let (a, b) = tokio::io::duplex(4096);
    let name = IpAddr::from([127, 0, 0, 1]).into();
    let (server, client) = tokio::time::timeout(Duration::from_secs(5), async {
        tokio::try_join!(listener.accept(a), dialer.connect(name, b))
    })
    .await
    .expect("in-memory TLS handshake deadline")
    .expect("in-memory TLS handshake");
    let streams = (TlsStream::Server(server), TlsStream::Client(client));
    for endpoint in [&streams.0, &streams.1] {
        let (_, state) = endpoint.get_ref();
        assert_eq!(state.handshake_kind(), Some(HandshakeKind::Full));
        assert_eq!(state.protocol_version(), Some(TLS13.version));
        assert_eq!(state.alpn_protocol(), Some(alpn));
    }
    streams
}
