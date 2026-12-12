//! Opt-in publication only inside the disposable, disconnected Linux network fixture.
#![cfg(target_os = "linux")]

use cyanrex_engine::services::federation_mdns::{
    announce_once, browse_query, AnnouncementOutcome, MdnsAnnouncement, MdnsError,
    MdnsQueryContext, MdnsQueryResponse, ProbeRunObservation, MDNS_GROUP, MDNS_PORT,
};
use std::{
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};

#[path = "federation_mdns_publication_network/helpers.rs"]
mod helpers;
#[path = "federation_mdns_publication_network/presence.rs"]
mod presence;
#[path = "federation_mdns_publication_network/watch.rs"]
mod watch;
use helpers::*;

const LIVE: Duration = Duration::from_secs(4);

fn publish(
    declaration: &MdnsAnnouncement,
    cancelled: &AtomicBool,
) -> Result<AnnouncementOutcome, MdnsError> {
    let started = Instant::now();
    let result = announce_once(&config(), declaration, LIVE, cancelled);
    assert!(started.elapsed() < LIVE + Duration::from_millis(2500));
    result
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn quiet_probe_pair_query_and_single_goodbye_use_the_same_two_channels() {
    publication_case(7, || {
        let now = wall();
        let declaration = stable_declaration(now);
        let probe = declaration.encode_probe_at(now).unwrap();
        let positive = declaration.encode_at(now).unwrap();
        assert_eq!(&positive[6..12], &[0, 4, 0, 0, 0, 0]);
        let query = browse_query();
        let MdnsQueryResponse::Packet(reply) = declaration
            .prepare_query_response(&query, MDNS_PORT, true, now)
            .unwrap()
        else {
            panic!("expected a PTR response");
        };
        assert_eq!(&reply[6..12], &[0, 1, 0, 0, 0, 3]);
        let goodbye = declaration.encode_goodbye().unwrap();
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm();
        thread::scope(|scope| {
            let sender = scope.spawn(|| publish(&declaration, &cancelled));
            let first_probe = capture.expect(&probe);
            let channels = channel_identities();
            let second_probe = capture.expect(&probe);
            let third_probe = capture.expect(&probe);
            let first = capture.expect(&positive);
            for gap in [
                second_probe - first_probe,
                third_probe - second_probe,
                first - third_probe,
            ] {
                assert!(gap >= 240_000_000, "probe quiet interval was truncated");
            }
            assert_eq!(channel_identities(), channels);
            // A browse during the first announcement's one-second cooldown must stay silent.
            send_multicast(&query);
            let second = capture.expect(&positive);
            assert!(
                second - first >= 1_000_000_000,
                "initial pair sent too quickly"
            );
            thread::sleep(Duration::from_millis(1100));
            let sent = monotonic_ns();
            send_multicast(&query);
            capture.expect(&reply);
            assert!(monotonic_ns() - sent >= 20_000_000, "reply was not delayed");
            assert_eq!(channel_identities(), channels);
            // The previous reply is now over a second old but the final second is reserved
            // for withdrawal. An extra answer would displace the exact goodbye below.
            thread::sleep(Duration::from_millis(1100));
            send_multicast(&query);
            assert!(
                !sender.is_finished(),
                "the final query missed the live window"
            );
            let withdrawn = capture.expect(&goodbye);
            assert!(withdrawn - first >= 4_000_000_000, "withdrawn too early");
            assert_eq!(
                sender.join().unwrap(),
                Ok(AnnouncementOutcome::Withdrawn { replies: 1 })
            );
        });
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn active_conflict_stops_before_the_second_announcement_without_goodbye() {
    active_conflict(|peer, now| peer.encode_at(now).unwrap());
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn active_competing_authority_probe_stops_without_goodbye() {
    active_conflict(|peer, now| peer.encode_probe_at(now).unwrap());
}

fn active_conflict(encode: impl FnOnce(&MdnsAnnouncement, u64) -> Vec<u8>) {
    publication_case(4, || {
        let now = wall();
        let peer = announcement("node-one", "host-one", "10.23.0.2", now);
        let conflict = encode(&peer, now);
        let declaration = stable_declaration(now);
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm();
        thread::scope(|scope| {
            let sender = scope.spawn(|| publish(&declaration, &cancelled));
            capture.expect_start(&declaration, now);
            send_multicast(&conflict);
            assert_eq!(sender.join().unwrap(), Ok(AnnouncementOutcome::Conflict));
        });
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn equal_records_are_not_conflicts_and_qu_browse_does_not_trigger_a_reply() {
    publication_case(6, || {
        let now = wall();
        let declaration = stable_declaration(now);
        let positive = declaration.encode_at(now).unwrap();
        let mut qu_query = browse_query();
        let class = qu_query.len() - 2;
        qu_query[class..].copy_from_slice(&0x8001_u16.to_be_bytes());
        assert_eq!(
            declaration.prepare_query_response(&qu_query, MDNS_PORT, true, now),
            Ok(MdnsQueryResponse::RequiresContext(MdnsQueryContext {
                unicast_question: true,
                ..Default::default()
            }))
        );
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm();
        thread::scope(|scope| {
            let sender = scope.spawn(|| publish(&declaration, &cancelled));
            capture.expect_start(&declaration, now);
            // A different source repeats exactly our records after publication has begun.
            send_multicast(&positive);
            capture.expect(&positive);
            thread::sleep(Duration::from_millis(1100));
            // Deliberately outside the cooldown and before the final quiet second.
            send_multicast(&qu_query);
            let sent = Instant::now();
            capture.expect(&declaration.encode_goodbye().unwrap());
            assert!(
                sent.elapsed() > Duration::from_secs(1),
                "query missed the reply window"
            );
            assert_eq!(
                sender.join().unwrap(),
                Ok(AnnouncementOutcome::Withdrawn { replies: 0 })
            );
        });
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn cancellation_after_first_announcement_terminates_silently() {
    publication_case(4, || {
        let now = wall();
        let declaration = stable_declaration(now);
        let cancelled = AtomicBool::new(false);
        let capture = Capture::arm();
        thread::scope(|scope| {
            let sender = scope.spawn(|| publish(&declaration, &cancelled));
            capture.expect_start(&declaration, now);
            cancelled.store(true, Ordering::Release);
            assert_eq!(sender.join().unwrap(), Err(MdnsError::Cancelled));
        });
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn even_a_prior_quiet_probe_cannot_bypass_an_existing_unicast_defense() {
    publication_case(4, || {
        let now = wall();
        let declaration = local(now);
        let probe = declaration.encode_probe_at(now).unwrap();
        let cancelled = AtomicBool::new(false);
        arm(0, "none", &[]);
        assert_eq!(
            run(&declaration, &cancelled).0,
            Ok(ProbeRunObservation::NoConflictObserved)
        );
        finish(3, &probe);
        let peer = announcement("node-one", "host-one", "10.23.0.2", now);
        arm(1, "10.23.0.1", &peer.encode_at(wall()).unwrap());
        assert_eq!(
            publish(&declaration, &cancelled),
            Ok(AnnouncementOutcome::ExistingResponse)
        );
        finish(1, &probe);
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn competing_probe_stops_before_any_announcement() {
    publication_case(1, || {
        let now = wall();
        let declaration = local(now);
        let peer = announcement("node-one", "host-one", "10.23.0.2", now);
        arm(
            1,
            &MDNS_GROUP.to_string(),
            &peer.encode_probe_at(now).unwrap(),
        );
        assert_eq!(
            publish(&declaration, &AtomicBool::new(false)),
            Ok(AnnouncementOutcome::CompetingProbe)
        );
        finish(1, &declaration.encode_probe_at(now).unwrap());
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn pre_cancelled_oversized_and_occupied_port_cases_send_nothing() {
    publication_case(0, || {
        let now = wall();
        let declaration = local(now);
        let cancelled = AtomicBool::new(false);
        assert_eq!(
            publish(&declaration, &AtomicBool::new(true)),
            Err(MdnsError::Cancelled)
        );
        assert_eq!(
            publish(&oversized_for_fixture_mtu(now), &cancelled),
            Err(MdnsError::TooLarge)
        );
        let _occupant = occupy_local_port();
        assert_eq!(
            publish(&declaration, &cancelled),
            Err(MdnsError::SocketUnavailable)
        );
    });
}
