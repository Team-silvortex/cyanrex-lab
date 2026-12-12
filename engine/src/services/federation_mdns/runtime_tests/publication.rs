//! Pass prepared bytes through the production parser and intake, with synthetic sources and clocks.
use super::*;
use crate::services::federation_discovery::ProtocolRange;
use std::{net::SocketAddrV4, time::Duration};

const START: Duration = Duration::from_secs(1000);
const PEER: Ipv4Addr = Ipv4Addr::new(10, 23, 0, 2);
const OTHER: Ipv4Addr = Ipv4Addr::new(10, 23, 0, 3);

fn declaration(address: Ipv4Addr) -> MdnsAnnouncement {
    let ad = PeerAdvertisement::parse(&raw_advertisement(&address.to_string())).unwrap();
    MdnsAnnouncement::new(
        "peer",
        "host",
        SocketAddrV4::new(address, 4433),
        &ad,
        1000,
        7,
    )
    .unwrap()
}

fn begin(ad: &MdnsAnnouncement) -> (MdnsPublicationPlan<'_>, Vec<u8>) {
    let mut plan = ad.publication_plan(START, Duration::from_secs(3)).unwrap();
    let PublicationStep::Announcement { ordinal: 1, bytes } =
        plan.poll(Duration::ZERO, START, false).unwrap()
    else {
        panic!("expected the initial announcement");
    };
    plan.record_completion(Duration::ZERO, START, false)
        .unwrap();
    (plan, bytes)
}

fn reply(plan: &mut MdnsPublicationPlan<'_>, query: &[u8]) -> Vec<u8> {
    let elapsed = Duration::from_millis(250);
    let Some(MdnsQueryResponse::Packet(bytes)) = plan
        .prepare_query(query, MDNS_PORT, true, elapsed, START + elapsed, false)
        .unwrap()
    else {
        panic!("expected a prepared multicast answer");
    };
    bytes
}

fn receive(state: &mut Intake, bytes: &[u8], source: Ipv4Addr, wall: u64, elapsed: u64) {
    let events = parse_response(bytes).unwrap();
    assert_eq!(events.len(), 1);
    for event in events {
        state
            .apply(event, source, time(wall, elapsed), wall)
            .unwrap();
    }
}

#[test]
fn initial_announcement_and_browse_reply_independently_produce_the_same_candidate() {
    let ad = declaration(PEER);
    let (mut plan, first) = begin(&ad);
    let answer = reply(&mut plan, &browse_query());
    assert_ne!(first, answer, "the PTR reply uses Additional records");
    for packet in [first, answer] {
        let mut state = intake();
        receive(&mut state, &packet, OTHER, 1000, 2);
        assert!(state.cache.snapshot(time(1000, 2)).unwrap().is_empty());
        receive(&mut state, &packet, PEER, 1000, 2);
        let peers = state.cache.snapshot(time(1000, 2)).unwrap();
        assert_eq!(peers.len(), 1);
        let peer = &peers[0];
        assert_eq!(peer.source().interface_epoch(), 7);
        assert_eq!(peer.source().instance(), "peer");
        assert_eq!(peer.candidate().claimed_node().as_str(), "b".repeat(64));
        assert_eq!(peer.candidate().protocol(), 3);
        assert_eq!(peer.candidate().expires_at(), 1100);
        assert_eq!(peer.deadline_monotonic(), 9);
        assert_eq!(
            peer.candidate().hints(),
            &[ConnectionHint::Direct(SocketAddrV4::new(PEER, 4433).into())]
        );
    }
}

#[test]
fn a_complete_answer_still_obeys_self_protocol_and_capability_filters() {
    let ad = declaration(PEER);
    let (mut plan, _) = begin(&ad);
    let answer = reply(&mut plan, &browse_query());
    for (local, minimum, required) in [("b", 1, false), ("a", 4, false), ("a", 1, true)] {
        let capabilities = if required {
            vec!["peer.identity".parse().unwrap()]
        } else {
            vec![]
        };
        let policy = DiscoveryPolicy::new(
            local.repeat(64).parse().unwrap(),
            ProtocolRange::new(minimum, 4).unwrap(),
            capabilities.clone(),
            capabilities,
        )
        .unwrap();
        let mut state = Intake::new(policy, 7).unwrap();
        receive(&mut state, &answer, PEER, 1000, 2);
        assert!(state.cache.snapshot(time(1000, 2)).unwrap().is_empty());
        assert!(state.origins.is_empty());
    }
}

#[test]
fn a_duplicate_browse_reply_does_not_renew_either_receiver_deadline() {
    let ad = declaration(PEER);
    let (mut plan, first) = begin(&ad);
    let answer = reply(&mut plan, &browse_query());
    for deadline in [time(1007, 8), time(1006, 9)] {
        let mut state = intake();
        receive(&mut state, &first, PEER, 1000, 2);
        receive(&mut state, &answer, PEER, 1004, 6);
        let peers = state.cache.snapshot(time(1006, 8)).unwrap();
        assert_eq!(peers.len(), 1);
        assert_eq!(peers[0].deadline_monotonic(), 9);
        assert!(state.cache.snapshot(deadline).unwrap().is_empty());
    }
}

#[test]
fn a_delayed_browse_reply_cannot_outlive_the_original_declaration() {
    let ad = declaration(PEER);
    let (mut plan, _) = begin(&ad);
    let answer = reply(&mut plan, &browse_query());
    let mut state = intake();
    receive(&mut state, &answer, PEER, 1099, 2);
    let peers = state.cache.snapshot(time(1099, 2)).unwrap();
    assert_eq!(peers.len(), 1);
    assert_eq!(peers[0].deadline_monotonic(), 3);
    assert!(state.cache.snapshot(time(1100, 3)).unwrap().is_empty());
    receive(&mut state, &answer, PEER, 1100, 3);
    assert!(state.cache.snapshot(time(1100, 3)).unwrap().is_empty());
}

#[test]
fn only_the_admitted_sender_can_remove_a_browse_candidate_with_the_prepared_goodbye() {
    let ad = declaration(PEER);
    let (mut plan, _) = begin(&ad);
    let answer = reply(&mut plan, &browse_query());
    let elapsed = Duration::from_millis(500);
    let goodbye = plan
        .withdraw(elapsed, START + elapsed, false)
        .unwrap()
        .unwrap();
    let mut state = intake();
    receive(&mut state, &answer, PEER, 1000, 2);
    receive(&mut state, &goodbye, OTHER, 1001, 3);
    assert_eq!(state.cache.snapshot(time(1001, 3)).unwrap().len(), 1);
    receive(&mut state, &goodbye, PEER, 1001, 3);
    assert!(state.cache.snapshot(time(1001, 3)).unwrap().is_empty());
    assert!(state.origins.is_empty());
}

#[test]
fn suppressed_additional_address_does_not_reassemble_a_candidate_from_prior_packets() {
    let ad = declaration(PEER);
    let (mut plan, first) = begin(&ad);
    let mut query = browse_query();
    query[6..8].copy_from_slice(&1_u16.to_be_bytes());
    // One known host.local. A/IN, TTL 4 reaches the half-life threshold for TTL 7.
    query.extend_from_slice(b"\x04host\x05local\0\0\x01\0\x01\0\0\0\x04\0\x04");
    query.extend_from_slice(&PEER.octets());
    let answer = reply(&mut plan, &query);
    assert_eq!(&answer[6..12], &[0, 1, 0, 0, 0, 2]);
    let mut state = intake();
    receive(&mut state, &first, PEER, 1000, 2);
    assert_eq!(state.cache.snapshot(time(1000, 2)).unwrap().len(), 1);
    assert!(state.cache.snapshot(time(1007, 9)).unwrap().is_empty());
    assert!(parse_response(&answer).unwrap().is_empty());
}

#[test]
fn a_conflicting_publication_stops_replies_without_replacing_the_cached_source() {
    let ad = declaration(PEER);
    let (mut plan, first) = begin(&ad);
    let rival = declaration(OTHER);
    let (_, conflicting) = begin(&rival);
    let mut state = intake();
    receive(&mut state, &first, PEER, 1000, 2);
    receive(&mut state, &conflicting, OTHER, 1000, 2);
    assert_eq!(state.origins.get("peer"), Some(&PEER));
    let elapsed = Duration::from_millis(500);
    assert_eq!(
        plan.observe_response(&conflicting, elapsed, START + elapsed, false),
        Ok(ResponseConflictObservation::ConflictingRecord)
    );
    assert_eq!(
        plan.prepare_query(
            &browse_query(),
            MDNS_PORT,
            true,
            elapsed,
            START + elapsed,
            false
        ),
        Err(MdnsError::Closed)
    );
    assert_eq!(state.cache.snapshot(time(1006, 8)).unwrap().len(), 1);
    assert!(state.cache.snapshot(time(1007, 9)).unwrap().is_empty());
}
