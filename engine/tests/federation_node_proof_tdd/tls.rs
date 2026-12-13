use super::{
    tls_fixture::{pair, resumed_pair, transfer, unconnected},
    Node, ProofError,
};
use cyanrex_engine::services::federation_identity::proof::tls::{
    Progress, TlsPeerProof, TlsProof, ALPN, MAX_TLS_BYTES,
};
use rustls::{
    version::{TLS12, TLS13},
    Connection,
};
use std::io::{Read, Write};

#[path = "approval.rs"]
mod approval;

fn start<'a>(conn: Connection, a: &'a Node, b: &Node) -> (TlsProof<'a>, Vec<u8>) {
    TlsProof::begin(conn, &a.dir, &a.identity, b.pin(), 3).unwrap()
}

fn advance<'a>(state: TlsProof<'a>, input: &[u8]) -> (TlsProof<'a>, Vec<u8>) {
    let (Progress::More(next), output) = state.receive(input).unwrap() else {
        panic!("unexpected early success");
    };
    (next, output)
}

fn finish(state: TlsProof<'_>, input: &[u8]) -> TlsPeerProof {
    let (Progress::Complete(report), output) = state.receive(input).unwrap() else {
        panic!("incomplete exchange");
    };
    assert!(output.is_empty());
    report
}

fn drain(conn: &mut Connection) -> Vec<u8> {
    let mut bytes = Vec::new();
    while conn.wants_write() {
        assert!(conn.write_tls(&mut bytes).unwrap() > 0);
    }
    bytes
}

fn challenge(conn: &mut Connection, mut encrypted: &[u8]) -> [u8; 103] {
    while !encrypted.is_empty() {
        assert!(conn.read_tls(&mut encrypted).unwrap() > 0);
        conn.process_new_packets().unwrap();
    }
    let mut frame = [0; 103];
    conn.reader().read_exact(&mut frame).unwrap();
    frame
}

#[test]
fn dedicated_channel_completes_once_even_for_one_byte_inputs() {
    let (a, b) = (Node::new(), Node::new());
    let (client, server) = pair(&TLS13, Some(ALPN));
    let (mut left, offer_a) = start(client, &a, &b);
    let (right, offer_b) = start(server, &b, &a);
    let (right, response_b) = advance(right, &offer_a);
    let mut encrypted_side_b = offer_b;
    encrypted_side_b.extend(response_b);
    let (last, prefix) = encrypted_side_b.split_last().unwrap();
    let mut response_a = Vec::new();
    for byte in prefix {
        let (next, output) = advance(left, std::slice::from_ref(byte));
        left = next;
        response_a.extend(output);
    }
    assert!(!response_a.is_empty());
    let report_a = finish(left, std::slice::from_ref(last));
    let report_b = finish(right, &response_a);
    assert_eq!(report_a.local(), &a.identity);
    assert_eq!(report_a.peer(), &b.identity);
    assert_eq!(report_b.peer(), &a.identity);
    assert_eq!(report_a.protocol(), 3);
    assert_eq!(report_a.comparison_code(), report_b.comparison_code());
}

#[test]
fn coalesced_challenge_and_reply_still_produce_the_last_outbound_records() {
    let (a, b) = (Node::new(), Node::new());
    let (client, server) = pair(&TLS13, Some(ALPN));
    let (left, offer_a) = start(client, &a, &b);
    let (right, mut bytes) = start(server, &b, &a);
    let (right, reply) = advance(right, &offer_a);
    bytes.extend(reply);
    let (Progress::Complete(report_a), last) = left.receive(&bytes).unwrap() else {
        panic!("expected full peer exchange");
    };
    let report_b = finish(right, &last);
    assert_eq!(report_a.comparison_code(), report_b.comparison_code());
}

#[test]
fn unfinished_wrong_protocol_missing_alpn_and_resumption_are_rejected() {
    let (a, b) = (Node::new(), Node::new());
    for (client, server) in [
        unconnected(&TLS13, Some(ALPN)),
        pair(&TLS12, Some(ALPN)),
        pair(&TLS13, None),
        pair(&TLS13, Some(b"http/1.1")),
        resumed_pair(ALPN),
    ] {
        for conn in [client, server] {
            assert!(matches!(
                TlsProof::begin(conn, &a.dir, &a.identity, b.pin(), 3),
                Err(ProofError::ChannelRejected)
            ));
        }
    }
}

#[test]
fn buffered_application_data_closed_channels_and_pending_output_are_not_fresh() {
    let (a, b) = (Node::new(), Node::new());
    for case in 0..4 {
        let (mut client, mut server) = pair(&TLS13, Some(ALPN));
        match case {
            0 => {
                server.writer().write_all(b"before proof").unwrap();
                transfer(&mut server, &mut client);
            }
            1 => {
                server.send_close_notify();
                transfer(&mut server, &mut client);
            }
            2 => client.writer().write_all(b"pending").unwrap(),
            _ => {
                assert_eq!(client.read_tls(&mut std::io::empty()).unwrap(), 0);
            }
        }
        assert!(matches!(
            TlsProof::begin(client, &a.dir, &a.identity, b.pin(), 3),
            Err(ProofError::ChannelRejected)
        ));
    }
}

#[test]
fn old_and_channel_bound_formats_never_mix_in_either_direction() {
    let (a, b) = (Node::new(), Node::new());
    let (client, mut peer) = pair(&TLS13, Some(ALPN));
    let (round, offer) = start(client, &a, &b);
    let frame = challenge(&mut peer, &offer);
    assert_eq!(&frame[..5], b"CXNP\x02");
    let offline = b.begin(&a);
    peer.writer().write_all(offline.as_bytes()).unwrap();
    assert!(matches!(
        offline.respond(&b.dir, &frame),
        Err(ProofError::InvalidChallenge)
    ));
    assert!(matches!(
        round.receive(&drain(&mut peer)),
        Err(ProofError::InvalidChallenge)
    ));
}

#[test]
fn corrupt_incomplete_excessive_and_trailing_records_do_not_produce_a_receipt() {
    let (a, b) = (Node::new(), Node::new());
    for case in 0..7 {
        let (client, server) = pair(&TLS13, Some(ALPN));
        let (left, offer) = start(client, &a, &b);
        let (right, mut bytes) = start(server, &b, &a);
        let (_, response) = advance(right, &offer);
        bytes.extend(response);
        match case {
            0 => bytes.clear(),
            1 => bytes.resize(MAX_TLS_BYTES + 1, 0),
            2 => bytes[11] ^= 1,
            3 => bytes.push(1),
            4 => {
                let (partial, _) = advance(left, &bytes[..bytes.len() - 1]);
                assert!(partial.receive(&[]).is_err());
                continue;
            }
            5 => bytes = vec![23, 3, 3, 255, 255],
            _ => {
                let (partial, _) = advance(left, &bytes[..2]);
                assert!(partial.receive(&vec![0; MAX_TLS_BYTES - 1]).is_err());
                continue;
            }
        }
        assert!(matches!(
            left.receive(&bytes),
            Err(ProofError::InvalidRecord)
        ));
    }
}

#[test]
fn premature_close_and_extra_plaintext_are_terminal() {
    let (a, b) = (Node::new(), Node::new());
    for size in [0, 102, 103, 166, 168] {
        let (client, mut peer) = pair(&TLS13, Some(ALPN));
        let (round, _) = start(client, &a, &b);
        let mut bytes = b.begin(&a).as_bytes().to_vec();
        bytes[4] = 2;
        bytes.resize(size, 0);
        peer.writer().write_all(&bytes).unwrap();
        peer.send_close_notify();
        assert!(matches!(
            round.receive(&drain(&mut peer)),
            Err(ProofError::InvalidRecord)
        ));
    }
}

#[test]
fn an_already_sent_local_close_cannot_yield_a_second_successful_exchange() {
    let (a, b) = (Node::new(), Node::new());
    let (mut client, server) = pair(&TLS13, Some(ALPN));
    // The output queue is empty but rustls cannot generate a second close alert.
    client.send_close_notify();
    assert!(!drain(&mut client).is_empty());
    let (_, offer) = start(server, &b, &a);
    let result = TlsProof::begin(client, &a.dir, &a.identity, b.pin(), 3)
        .and_then(|(left, _)| left.receive(&offer));
    assert!(matches!(result, Err(ProofError::ChannelRejected)));
}

#[test]
fn a_tls_handshake_cannot_replace_the_pinned_local_identity_or_protocol() {
    let (a, b) = (Node::new(), Node::new());
    let (client, server) = pair(&TLS13, Some(ALPN));
    let (left, _) = TlsProof::begin(client, &b.dir, &a.identity, b.pin(), 3).unwrap();
    let (_, offer) = start(server, &b, &a);
    assert!(matches!(
        left.receive(&offer),
        Err(ProofError::Identity(super::NodeIdentityError::InvalidKey))
    ));
    let (client, server) = pair(&TLS13, Some(ALPN));
    let (left, _) = TlsProof::begin(client, &a.dir, &a.identity, b.pin(), 4).unwrap();
    let (_, offer) = start(server, &b, &a);
    assert!(matches!(
        left.receive(&offer),
        Err(ProofError::InvalidChallenge)
    ));
}
