//! In-memory TLS records with the platform tests' disposable CA and loopback SAN.
use rustls::{
    client::Resumption, server::NoServerSessionStorage, ClientConfig, ClientConnection, Connection,
    HandshakeKind, ServerConfig, ServerConnection, SupportedProtocolVersion,
};
use std::{net::IpAddr, sync::Arc};

#[allow(dead_code)]
#[path = "../../src/bin/cyanrex-platform/serve_loopback/tls/tests/material.rs"]
mod material;

pub(super) fn configs(
    version: &'static SupportedProtocolVersion,
    alpn: Option<&[u8]>,
) -> (Arc<ClientConfig>, Arc<ServerConfig>) {
    let material = material::Material::new();
    let protocols: Vec<_> = alpn.into_iter().map(<[u8]>::to_vec).collect();
    let client = material.client_versions(true, protocols.clone(), &[version]);
    let mut server = material.raw_server_config();
    Arc::make_mut(&mut server).alpn_protocols = protocols;
    (client, server)
}

fn connections(client: Arc<ClientConfig>, server: Arc<ServerConfig>) -> (Connection, Connection) {
    let name = IpAddr::from([127, 0, 0, 1]).into();
    (
        Connection::Client(ClientConnection::new(client, name).unwrap()),
        Connection::Server(ServerConnection::new(server).unwrap()),
    )
}

pub(super) fn unconnected(
    version: &'static SupportedProtocolVersion,
    alpn: Option<&[u8]>,
) -> (Connection, Connection) {
    let (mut client, mut server) = configs(version, alpn);
    Arc::make_mut(&mut client).resumption = Resumption::disabled();
    let config = Arc::make_mut(&mut server);
    config.session_storage = Arc::new(NoServerSessionStorage {});
    config.send_tls13_tickets = 0;
    connections(client, server)
}

/// Drain one direction only. Leave all application data for the test to read.
pub(super) fn transfer(from: &mut Connection, to: &mut Connection) {
    let mut records = Vec::new();
    while from.wants_write() {
        assert!(from.write_tls(&mut records).unwrap() > 0);
    }
    let mut input = records.as_slice();
    while !input.is_empty() {
        assert!(to.read_tls(&mut input).unwrap() > 0);
        to.process_new_packets().unwrap();
    }
}

fn handshake(
    (mut client, mut server): (Connection, Connection),
    version: &'static SupportedProtocolVersion,
    alpn: Option<&[u8]>,
    kind: HandshakeKind,
) -> (Connection, Connection) {
    for _ in 0..8 {
        transfer(&mut client, &mut server);
        transfer(&mut server, &mut client);
        if !client.wants_write() && !server.wants_write() {
            break;
        }
    }
    for endpoint in [&client, &server] {
        assert!(!endpoint.is_handshaking() && !endpoint.wants_write());
        assert_eq!(endpoint.handshake_kind(), Some(kind));
        assert_eq!(endpoint.protocol_version(), Some(version.version));
        assert_eq!(endpoint.alpn_protocol(), alpn);
    }
    (client, server)
}

pub(super) fn pair(
    version: &'static SupportedProtocolVersion,
    alpn: Option<&[u8]>,
) -> (Connection, Connection) {
    handshake(
        unconnected(version, alpn),
        version,
        alpn,
        HandshakeKind::Full,
    )
}

/// Only this negative-test fixture retains rustls' per-test in-memory resumption caches.
pub(super) fn resumed_pair(alpn: &[u8]) -> (Connection, Connection) {
    let version = &rustls::version::TLS13;
    let (client, server) = configs(version, Some(alpn));
    let initial = connections(client.clone(), server.clone());
    drop(handshake(initial, version, Some(alpn), HandshakeKind::Full));
    handshake(
        connections(client, server),
        version,
        Some(alpn),
        HandshakeKind::Resumed,
    )
}
