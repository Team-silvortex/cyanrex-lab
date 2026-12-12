//! Combined discovery and publication only inside the existing disconnected fixture.
use super::*;
use cyanrex_engine::services::{
    federation_discovery::{lan::LanDiscoveredCandidate, ConnectionHint, PeerAdvertisement},
    federation_mdns::{presence_once, PresenceOutcome},
};

pub(super) fn peer(instance: &str, fingerprint: &str, ttl: u32, now: u64) -> MdnsAnnouncement {
    let raw = serde_json::json!({
        "schema_version":1,"node_fingerprint":fingerprint.repeat(64),
        "authority_id":"8b075b0b-8118-4c37-9224-337ba22f40c6",
        "protocol":{"min":1,"max":2},"offered_capabilities":[],
        "required_capabilities":[],"issued_at":now-1,"expires_at":now+60,
        "hints":[{"kind":"direct","address":"10.23.0.2:4433"}]
    });
    let ad = PeerAdvertisement::parse(&serde_json::to_vec(&raw).unwrap()).unwrap();
    MdnsAnnouncement::new(
        instance,
        "peer-host",
        "10.23.0.2:4433".parse().unwrap(),
        &ad,
        now,
        ttl,
    )
    .unwrap()
}

fn run_presence(
    local: &MdnsAnnouncement,
    seconds: u64,
    cancelled: &AtomicBool,
) -> Result<PresenceOutcome, MdnsError> {
    let started = Instant::now();
    let duration = Duration::from_secs(seconds);
    let result = presence_once(&config(), local, duration, cancelled);
    assert!(started.elapsed() < duration + Duration::from_millis(2500));
    result
}

pub(super) fn withdrawn(
    outcome: Result<PresenceOutcome, MdnsError>,
    queries: u16,
    replies: u16,
) -> Vec<LanDiscoveredCandidate> {
    let PresenceOutcome::Withdrawn {
        queries: sent_queries,
        replies: sent_replies,
        candidates,
    } = outcome.unwrap()
    else {
        panic!("expected a normal presence withdrawal")
    };
    assert_eq!(sent_queries, queries);
    assert_eq!(sent_replies, replies);
    candidates
}

pub(super) fn assert_live(peers: &[LanDiscoveredCandidate]) {
    assert_eq!(peers.len(), 1);
    assert_eq!(peers[0].source().instance(), "live-peer");
    let candidate = peers[0].candidate();
    assert_eq!(candidate.claimed_node().as_str(), "c".repeat(64));
    assert_eq!(candidate.protocol(), 2);
    assert_eq!(
        candidate.hints(),
        &[ConnectionHint::Direct("10.23.0.2:4433".parse().unwrap())]
    );
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn a_real_ptr_exchange_keeps_only_live_multicast_candidates_on_the_original_socket_pair() {
    publication_case(7, || {
        let now = wall();
        let local = stable_declaration(now);
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm();
        thread::scope(|scope| {
            let sender = scope.spawn(|| run_presence(&local, 4, &cancelled));
            let probe = local.encode_probe_at(now).unwrap();
            capture.expect(&probe);
            let channels = channel_identities();
            capture.expect(&probe);
            capture.expect(&probe);
            let positive = local.encode_at(now).unwrap();
            let first = capture.expect(&positive);
            // A correctly framed unicast answer cannot satisfy multicast discovery.
            send_unicast(&peer("direct-peer", "f", 30, now).encode_at(now).unwrap());
            let second = capture.expect(&positive);
            assert!(second - first >= 1_000_000_000);
            let query = browse_query();
            let query_at = capture.expect(&query);
            assert!(query_at - second >= 1_020_000_000);
            assert_eq!(channel_identities(), channels);
            // All positive records for live-peer are generated in response to this query.
            let remote = peer("live-peer", "c", 30, now);
            let MdnsQueryResponse::Packet(reply) = remote
                .prepare_query_response(&query, MDNS_PORT, true, wall())
                .unwrap()
            else {
                panic!("expected the complete PTR response")
            };
            assert_eq!(&reply[6..12], &[0, 1, 0, 0, 0, 3]);
            send_multicast(&reply);
            let gone = peer("gone-peer", "d", 30, now);
            send_multicast(&gone.encode_at(now).unwrap());
            send_multicast(&gone.encode_goodbye().unwrap());
            send_multicast(&peer("short-peer", "e", 1, now).encode_at(now).unwrap());
            send_multicast(&peer("self-peer", "b", 30, now).encode_at(now).unwrap());
            assert_eq!(channel_identities(), channels);
            let end = capture.expect(&local.encode_goodbye().unwrap());
            assert!(end - first >= 4_000_000_000);
            assert_live(&withdrawn(sender.join().unwrap(), 1, 0));
        });
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn an_empty_cache_browses_twice_with_spacing_and_a_silent_final_second() {
    publication_case(8, || {
        let now = wall();
        let local = stable_declaration(now);
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm_presence();
        thread::scope(|scope| {
            let sender = scope.spawn(|| run_presence(&local, 5, &cancelled));
            capture.expect_start(&local, now);
            let channels = channel_identities();
            let second = capture.expect(&local.encode_at(now).unwrap());
            let query = browse_query();
            let first_query = capture.expect(&query);
            let next_query = capture.expect(&query);
            assert!(first_query - second >= 1_020_000_000);
            assert!(next_query - first_query >= 1_000_000_000);
            assert_eq!(channel_identities(), channels);
            let end = capture.expect(&local.encode_goodbye().unwrap());
            assert!(end - next_query >= 1_000_000_000);
            assert!(withdrawn(sender.join().unwrap(), 2, 0).is_empty());
        });
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn passive_discovery_suppresses_browsing_but_still_answers_and_duplicates_cannot_extend_expiry() {
    publication_case(7, || {
        let now = wall();
        let local = stable_declaration(now);
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm();
        thread::scope(|scope| {
            let sender = scope.spawn(|| run_presence(&local, 4, &cancelled));
            capture.expect_start(&local, now);
            let channels = channel_identities();
            // These arrive before the second announcement, when replies are not due yet.
            send_multicast(&peer("live-peer", "c", 30, now).encode_at(now).unwrap());
            let short = peer("repeat-peer", "d", 2, now);
            let repeat = peer("repeat-peer", "d", 30, now);
            send_multicast(&short.encode_at(now).unwrap());
            send_multicast(&repeat.encode_at(now).unwrap());
            capture.expect(&local.encode_at(now).unwrap());
            thread::sleep(Duration::from_millis(1200));
            let query = browse_query();
            let MdnsQueryResponse::Packet(reply) = local
                .prepare_query_response(&query, MDNS_PORT, true, wall())
                .unwrap()
            else {
                panic!("expected a local PTR response")
            };
            let sent = monotonic_ns();
            send_multicast(&query);
            capture.expect(&reply);
            assert!(monotonic_ns() - sent >= 20_000_000);
            assert_eq!(channel_identities(), channels);
            capture.expect(&local.encode_goodbye().unwrap());
            assert_live(&withdrawn(sender.join().unwrap(), 0, 1));
        });
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn conflict_after_discovery_does_not_return_a_partial_snapshot_or_send_a_goodbye() {
    publication_case(5, || {
        let now = wall();
        let local = stable_declaration(now);
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm();
        thread::scope(|scope| {
            let sender = scope.spawn(|| run_presence(&local, 4, &cancelled));
            capture.expect_start(&local, now);
            send_multicast(&peer("live-peer", "c", 30, now).encode_at(now).unwrap());
            capture.expect(&local.encode_at(now).unwrap());
            let conflict = announcement("node-one", "host-one", "10.23.0.2", now);
            send_multicast(&conflict.encode_at(now).unwrap());
            assert!(matches!(
                sender.join().unwrap(),
                Ok(PresenceOutcome::Conflict)
            ));
        });
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn cancellation_after_discovery_closes_both_sockets_and_discards_the_snapshot() {
    publication_case(5, || {
        let now = wall();
        let local = stable_declaration(now);
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm();
        thread::scope(|scope| {
            let sender = scope.spawn(|| run_presence(&local, 4, &cancelled));
            capture.expect_start(&local, now);
            send_multicast(&peer("live-peer", "c", 30, now).encode_at(now).unwrap());
            capture.expect(&local.encode_at(now).unwrap());
            cancelled.store(true, Ordering::Release);
            assert!(matches!(sender.join().unwrap(), Err(MdnsError::Cancelled)));
        });
    });
}
