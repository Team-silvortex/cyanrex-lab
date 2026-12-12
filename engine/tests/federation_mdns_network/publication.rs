//! Only the isolated peer fixture sends the bytes prepared by the local plan.
use super::*;
use cyanrex_engine::services::{
    federation_discovery::{lan::LanDiscoveredCandidate, ConnectionHint},
    federation_mdns::{
        parse_response, MdnsAnnouncement, MdnsEvent, MdnsQueryResponse, PublicationStep,
    },
};

fn wall_time() -> Duration {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap()
}

fn declaration(instance: &str, now: u64) -> MdnsAnnouncement {
    let raw = serde_json::to_vec(&serde_json::json!({
        "schema_version": 1, "node_fingerprint": "c".repeat(64),
        "authority_id": "8b075b0b-8118-4c37-9224-337ba22f40c6",
        "protocol": {"min": 1, "max": 2},
        "offered_capabilities": [], "required_capabilities": [],
        "issued_at": now - 1, "expires_at": now + 60,
        "hints": [{"kind": "direct", "address": "10.23.0.2:4433"}]
    }))
    .unwrap();
    MdnsAnnouncement::new(
        instance,
        "planned-host",
        "10.23.0.2:4433".parse().unwrap(),
        &PeerAdvertisement::parse(&raw).unwrap(),
        now,
        30,
    )
    .unwrap()
}

fn prepare(instance: &str) -> (Vec<u8>, Vec<u8>) {
    let now = wall_time().as_secs();
    let ad = declaration(instance, now);
    let wall = Duration::from_secs(now);
    let mut plan = ad.publication_plan(wall, Duration::from_secs(3)).unwrap();
    let PublicationStep::Announcement { ordinal: 1, bytes } =
        plan.poll(Duration::ZERO, wall, false).unwrap()
    else {
        panic!("expected the first prepared announcement");
    };
    plan.record_completion(Duration::ZERO, wall, false).unwrap();
    let elapsed = Duration::from_millis(100);
    let Some(MdnsQueryResponse::Packet(response)) = plan
        .prepare_query(
            &browse_query(),
            MDNS_PORT,
            true,
            elapsed,
            wall + elapsed,
            false,
        )
        .unwrap()
    else {
        panic!("expected a prepared PTR query response");
    };
    // The first packet has four direct answers. Only the distinct PTR response
    // with three additional records will be returned to the real browser.
    assert_eq!(&bytes[6..12], &[0, 4, 0, 0, 0, 0]);
    assert_eq!(&response[6..12], &[0, 1, 0, 0, 0, 3]);
    assert_eq!(
        parse_response(&response).unwrap(),
        parse_response(&bytes).unwrap()
    );
    let elapsed = Duration::from_millis(200);
    let withdrawal = plan
        .withdraw(elapsed, wall + elapsed, false)
        .unwrap()
        .unwrap();
    assert_eq!(
        parse_response(&withdrawal).unwrap(),
        vec![MdnsEvent::Removed {
            instance: instance.into()
        }]
    );
    (response, withdrawal)
}

fn exchange(replies: &[&[u8]]) -> Vec<LanDiscoveredCandidate> {
    let baseline = fs::read_dir("/proc/self/fd").unwrap().count();
    rpc(serde_json::json!({"op": "arm", "replies": replies}));
    let worker = FixtureWorker;
    let peers = discover_once(
        &config("crx0", "10.23.0.1", 350),
        policy(),
        &AtomicBool::new(false),
    )
    .unwrap();
    worker.join().unwrap();
    assert_eq!(fs::read_dir("/proc/self/fd").unwrap().count(), baseline);
    peers
}

fn assert_admitted(peers: &[LanDiscoveredCandidate]) {
    assert_eq!(peers.len(), 1);
    assert_eq!(peers[0].source().instance(), "planned-peer");
    let candidate = peers[0].candidate();
    assert_eq!(candidate.claimed_node().as_str(), "c".repeat(64));
    assert_eq!(candidate.protocol(), 2);
    assert_eq!(
        candidate.hints(),
        &[ConnectionHint::Direct("10.23.0.2:4433".parse().unwrap())]
    );
}

fn check_delivery(peer: &FixtureSender, bytes: &[u8]) {
    let mut receiver = browser("crx0", "10.23.0.1");
    peer.send_to(bytes, (MDNS_GROUP, MDNS_PORT)).unwrap();
    let packet = receiver.receive().unwrap().unwrap();
    assert_eq!(packet.source, "10.23.0.2".parse::<Ipv4Addr>().unwrap());
    assert_eq!(packet.bytes, bytes);
}

#[test]
#[ignore = "requires explicit anonymous netns runner, never host LAN"]
fn prepared_query_response_reaches_the_discovery_cache() {
    isolated(false);
    let (response, _) = prepare("planned-peer");
    assert_admitted(&exchange(&[&response]));
}

#[test]
#[ignore = "requires explicit anonymous netns runner, never host LAN"]
fn captured_browser_query_drives_a_fresh_response_before_the_browser_returns() {
    isolated(false);
    let baseline = fs::read_dir("/proc/self/fd").unwrap().count();
    let peer = sender("10.23.0.2", MDNS_PORT, 255);
    let ad = declaration("planned-peer", wall_time().as_secs());
    let origin = Instant::now();
    let mut plan = ad
        .publication_plan(wall_time(), Duration::from_secs(3))
        .unwrap();
    let PublicationStep::Announcement { ordinal: 1, bytes } =
        plan.poll(origin.elapsed(), wall_time(), false).unwrap()
    else {
        panic!("expected first announcement")
    };
    // Drain the announcement on a separate socket before starting the browser.
    // A late arrival must not make a missing query response look successful.
    check_delivery(&peer, &bytes);
    plan.record_completion(origin.elapsed(), wall_time(), false)
        .unwrap();
    rpc(serde_json::json!({"op": "arm", "replies": []}));
    let peers = thread::scope(|scope| {
        let browser = scope.spawn(|| {
            discover_once(
                &config("crx0", "10.23.0.1", 1000),
                policy(),
                &AtomicBool::new(false),
            )
            .unwrap()
        });
        // The fixture checks the source port and receives on the group only.
        let capture = rpc(serde_json::json!({"op": "wait"}));
        let queries = capture["queries"].as_array().unwrap();
        assert_eq!(queries.len(), 1);
        assert_eq!(queries[0]["source"], "10.23.0.1");
        let query: Vec<u8> = serde_json::from_value(queries[0]["data"].clone()).unwrap();
        assert_eq!(query, browse_query());
        let Some(MdnsQueryResponse::Packet(answer)) = plan
            .prepare_query(
                &query,
                MDNS_PORT,
                true,
                origin.elapsed(),
                wall_time(),
                false,
            )
            .unwrap()
        else {
            panic!("expected a reply to the captured query")
        };
        assert_eq!(&answer[6..12], &[0, 1, 0, 0, 0, 3]);
        peer.send_to(&answer, (MDNS_GROUP, MDNS_PORT)).unwrap();
        browser.join().unwrap()
    });
    assert_admitted(&peers);
    let goodbye = plan
        .withdraw(origin.elapsed(), wall_time(), false)
        .unwrap()
        .unwrap();
    check_delivery(&peer, &goodbye);
    assert_eq!(fs::read_dir("/proc/self/fd").unwrap().count(), baseline);
}

#[test]
#[ignore = "requires explicit anonymous netns runner, never host LAN"]
fn planned_withdrawal_removes_an_independently_admissible_response() {
    isolated(false);
    let (response, withdrawal) = prepare("planned-peer");
    let (_, unrelated) = prepare("other-peer");
    // Reuse the exact positive bytes. From the same sender, only the matching
    // instance's withdrawal may remove this candidate.
    assert_admitted(&exchange(&[&response, &unrelated]));
    assert!(exchange(&[&response, &withdrawal]).is_empty());
}
