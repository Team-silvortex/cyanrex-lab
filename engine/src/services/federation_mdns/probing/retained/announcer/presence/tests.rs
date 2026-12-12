use super::*;
use crate::services::federation_discovery::PeerAdvertisement;
use serde_json::json;
use std::net::Ipv4Addr;

const PEER: Ipv4Addr = Ipv4Addr::new(10, 23, 0, 2);
const OTHER: Ipv4Addr = Ipv4Addr::new(10, 23, 0, 3);

fn ad(
    name: &str,
    fingerprint: &str,
    min: u16,
    offered: &[&str],
    required: &[&str],
) -> MdnsAnnouncement {
    let raw = json!({
        "schema_version":1, "node_fingerprint": fingerprint.repeat(64),
        "authority_id":"8b075b0b-8118-4c37-9224-337ba22f40c6",
        "protocol": {"min":min, "max":min+1},
        "offered_capabilities":offered, "required_capabilities":required,
        "issued_at":1000, "expires_at":1200,
        "hints":[{"kind":"direct","address":"10.23.0.2:4433"}]
    });
    let declaration = PeerAdvertisement::parse(&serde_json::to_vec(&raw).unwrap()).unwrap();
    MdnsAnnouncement::new(
        name,
        "node-host",
        "10.23.0.2:4433".parse().unwrap(),
        &declaration,
        1000,
        7,
    )
    .unwrap()
}

fn listening() -> Presence {
    let local = ad(
        "our-node",
        "a",
        2,
        &["task.read", "task.write"],
        &["task.read"],
    );
    Presence::new(&local).unwrap()
}

fn at(offset: u32) -> Sample {
    Sample {
        elapsed: offset * SECOND,
        wall: (1000 + offset) * SECOND,
        effective: (1000 + offset) * SECOND,
    }
}

fn feed(presence: &mut Presence, bytes: Vec<u8>, channel: Channel, source: Ipv4Addr, now: &Sample) {
    presence
        .receive(channel, &ReceivedMdns { source, bytes }, now)
        .unwrap();
}

#[test]
fn discovery_uses_the_local_declarations_protocol_identity_and_bidirectional_capabilities() {
    let mut presence = listening();
    for remote in [
        ad("self-label", "a", 2, &["task.read"], &[]),
        ad("wrong-protocol", "b", 4, &["task.read"], &[]),
        ad("missing", "c", 2, &["task.write"], &[]),
        ad(
            "requires-more",
            "d",
            2,
            &["task.read", "task.review"],
            &["task.review"],
        ),
        ad(
            "match",
            "e",
            1,
            &["task.read", "task.review"],
            &["task.read"],
        ),
    ] {
        feed(
            &mut presence,
            remote.encode_at(1001).unwrap(),
            Channel::Multicast,
            PEER,
            &at(1),
        );
    }
    let peers = presence.snapshot(&at(2)).unwrap();
    assert_eq!(peers.len(), 1);
    assert_eq!(peers[0].source().instance(), "match");
    assert_eq!(peers[0].candidate().protocol(), 2);
    assert_eq!(peers[0].candidate().capabilities().len(), 1);
}

#[test]
fn unicast_defenses_cannot_add_or_remove_candidates_and_withdrawal_is_source_bound() {
    let mut presence = listening();
    let peer = ad("other", "e", 1, &["task.read"], &[]);
    let bytes = peer.encode_at(1001).unwrap();
    let goodbye = peer.encode_goodbye().unwrap();
    feed(&mut presence, bytes.clone(), Channel::Unicast, PEER, &at(1));
    feed(
        &mut presence,
        bytes.clone(),
        Channel::Multicast,
        OTHER,
        &at(1),
    );
    assert!(presence.snapshot(&at(1)).unwrap().is_empty());
    feed(&mut presence, bytes, Channel::Multicast, PEER, &at(2));
    feed(
        &mut presence,
        goodbye.clone(),
        Channel::Unicast,
        PEER,
        &at(3),
    );
    feed(
        &mut presence,
        goodbye.clone(),
        Channel::Multicast,
        OTHER,
        &at(3),
    );
    assert_eq!(presence.snapshot(&at(4)).unwrap().len(), 1);
    feed(&mut presence, goodbye, Channel::Multicast, PEER, &at(4));
    assert!(presence.snapshot(&at(4)).unwrap().is_empty());
}

#[test]
fn a_duplicate_cannot_renew_the_cache_or_prevent_discovery_after_expiry() {
    let mut presence = listening();
    let peer = ad("other", "e", 1, &["task.read"], &[]);
    let bytes = peer.encode_at(1001).unwrap();
    presence.schedule.start(SECOND, Duration::from_millis(40));
    feed(
        &mut presence,
        bytes.clone(),
        Channel::Multicast,
        PEER,
        &at(1),
    );
    feed(&mut presence, bytes, Channel::Multicast, PEER, &at(6));
    assert!(!presence.wait(&at(7), 20 * SECOND).unwrap().is_zero());
    let mut stalled = at(7);
    stalled.effective = 1008 * SECOND;
    assert!(presence.wait(&stalled, 20 * SECOND).unwrap().is_zero());
    assert!(presence.snapshot(&stalled).unwrap().is_empty());
}

#[test]
fn late_query_completion_doubles_the_actual_interval_without_a_catch_up_burst() {
    let mut schedule = Schedule::default();
    let end = 120 * SECOND;
    schedule.start(SECOND, Duration::from_millis(20));
    assert_eq!(schedule.wait(2 * SECOND, end), Duration::from_millis(20));
    schedule.sent(3 * SECOND);
    assert_eq!(schedule.wait(3 * SECOND, end), SECOND);
    schedule.sent(6 * SECOND);
    assert_eq!(schedule.wait(6 * SECOND, end), 6 * SECOND);
    assert_eq!(schedule.wait(11 * SECOND, end), SECOND);
    assert!(schedule.wait(12 * SECOND, end).is_zero());
    assert_eq!(schedule.wait(119 * SECOND, end), SECOND);
    assert_eq!(schedule.queries, 2);
}

#[test]
fn even_the_longest_run_has_at_most_seven_queries_and_the_last_second_is_quiet() {
    let mut schedule = Schedule::default();
    let end = 120 * SECOND;
    schedule.start(SECOND, Duration::from_millis(20));
    let mut now = SECOND;
    while now < end {
        let wait = schedule.wait(now, end);
        if wait.is_zero() {
            assert!(schedule.queries < 7 && now < end - SECOND);
            schedule.sent(now);
        } else {
            now += wait;
        }
    }
    assert_eq!(schedule.queries, 7);
    assert_eq!(now, end);
}
