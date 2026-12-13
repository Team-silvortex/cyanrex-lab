use super::*;
use rustls::{HandshakeKind, ProtocolVersion};

#[allow(dead_code)]
#[path = "../cyanrex-platform/serve_loopback/tls/tests/material.rs"]
mod material;
use material::Material;

fn transfer(source: &mut Connection, target: &mut Connection) -> Result<(), ()> {
    let mut output = Vec::new();
    let mut sent = HANDSHAKE_BYTES;
    drain(source, &mut sent, |bytes| {
        output.extend_from_slice(bytes);
        Ok(())
    })?;
    let mut input = output.as_slice();
    let mut received = HANDSHAKE_BYTES;
    while !input.is_empty() {
        let record = read_record(&mut received, |buffer| input.read(buffer).map_err(|_| ()))?;
        feed(target, &record)?;
    }
    assert_eq!(sent, received);
    Ok(())
}

fn exchange(mut left: Connection, mut right: Connection) -> Result<(), ()> {
    for _ in 0..8 {
        transfer(&mut left, &mut right)?;
        transfer(&mut right, &mut left)?;
        if !left.is_handshaking() && !right.is_handshaking() {
            for endpoint in [&left, &right] {
                assert!(!endpoint.wants_write());
                assert_eq!(endpoint.alpn_protocol(), Some(ALPN));
                assert_eq!(endpoint.protocol_version(), Some(ProtocolVersion::TLSv1_3));
                assert_eq!(endpoint.handshake_kind(), Some(HandshakeKind::Full));
            }
            return Ok(());
        }
    }
    Err(())
}

#[test]
fn server_requires_matching_key_and_ip_and_client_uses_only_explicit_roots_and_ip() {
    let fixture = Material::new();
    let other = Material::new();
    let local = Ipv4Addr::LOCALHOST;
    let wrong = Ipv4Addr::new(127, 0, 0, 2);
    let ca = fixture.root.join("ca.pem");
    let accepting = || server(&fixture.cert, &fixture.key, local).unwrap();

    assert!(server(&fixture.cert, &fixture.key, wrong).is_err());
    assert!(server(&fixture.cert, &other.key, local).is_err());
    assert!(client(&fixture.write("invalid.pem", b"invalid"), local).is_err());
    assert!(exchange(
        client(&other.root.join("ca.pem"), local).unwrap(),
        accepting()
    )
    .is_err());
    assert!(exchange(client(&ca, wrong).unwrap(), accepting()).is_err());
    exchange(client(&ca, local).unwrap(), accepting()).unwrap();
}

#[test]
fn server_rejects_dns_sni_missing_or_unrelated_application_protocol_and_older_tls() {
    let fixture = Material::new();
    for (name, protocols, version) in [
        (
            "wrong.fixture.test",
            vec![ALPN.to_vec()],
            &rustls::version::TLS13,
        ),
        ("127.0.0.1", vec![], &rustls::version::TLS13),
        (
            "127.0.0.1",
            vec![b"http/1.1".to_vec()],
            &rustls::version::TLS13,
        ),
        ("127.0.0.1", vec![ALPN.to_vec()], &rustls::version::TLS12),
    ] {
        let client = ClientConnection::new(
            fixture.client_versions(true, protocols, &[version]),
            ServerName::try_from(name).unwrap(),
        )
        .unwrap();
        let server = server(&fixture.cert, &fixture.key, Ipv4Addr::LOCALHOST).unwrap();
        assert!(exchange(Connection::Client(client), server).is_err());
    }
}

#[test]
fn one_record_at_a_time_even_on_short_reads_or_a_coalesced_proof() {
    let first = [22, 3, 3, 0, 2, 1, 2];
    let second = [23, 3, 3, 0, 1, 3];
    let wire = [&first[..], &second[..]].concat();
    for stride in [1, 2, 5, wire.len()] {
        let mut input = wire.as_slice();
        let mut budget = first.len();
        let actual = read_record(&mut budget, |bytes| {
            let count = bytes.len().min(stride);
            input.read(&mut bytes[..count]).map_err(|_| ())
        })
        .unwrap();
        assert_eq!(actual, first);
        assert_eq!(budget, 0);
        assert_eq!(input, second);
        assert!(read_record(&mut budget, |_| panic!("no bytes left in the budget")).is_err());
    }
}

#[test]
fn oversized_or_incomplete_records_cannot_consume_a_following_phase_budget() {
    for bytes in [&[22, 3, 3, 0][..], &[22, 3, 3, 0, 1], &[22, 3, 3, 0, 0]] {
        let mut input = bytes;
        let mut budget = HANDSHAKE_BYTES;
        assert!(read_record(&mut budget, |buf| input.read(buf).map_err(|_| ())).is_err());
    }
    for (len, mut budget) in [(MAX_FRAGMENT + 1, HANDSHAKE_BYTES), (100, 104)] {
        let [hi, lo] = (len as u16).to_be_bytes();
        let wire = [22, 3, 3, hi, lo, 42];
        let mut input = wire.as_slice();
        assert!(read_record(&mut budget, |buf| input.read(buf).map_err(|_| ())).is_err());
        assert_eq!(input, [42]);
    }
}

#[test]
fn outbound_budget_is_checked_before_forwarding_bytes() {
    let fixture = Material::new();
    let mut conn = client(&fixture.root.join("ca.pem"), Ipv4Addr::LOCALHOST).unwrap();
    let mut budget = 1;
    let mut count = 0;
    assert!(drain(&mut conn, &mut budget, |bytes| {
        count += bytes.len();
        Ok(())
    })
    .is_err());
    assert!(count <= 1);
}

#[test]
fn progress_cannot_extend_deadline_or_hide_clock_rollback() {
    let start = Duration::from_secs(100);
    let mut deadline = Deadline::new(start);
    let last = start + TIMEOUT - Duration::from_nanos(1);
    assert_eq!(deadline.observe(last), Ok(Duration::from_nanos(1)));
    assert!(deadline.observe(start).is_err());
    assert!(deadline.observe(start + TIMEOUT).is_err());
}
